import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { createOsmosisServer } from '../server/app';
import {
  buildOpenRouterReasoningPayload,
  computeItemizedQuoteCredits,
  computeWholeBookQuoteCredits,
  getPipelineConfig,
  mapGeminiThinkingLevel,
  parseJsonlLines,
  type LlmCallResult,
} from '../server/llmProvider';
import {
  buildChapterSpansFromStarts,
  buildConfirmedChapterSpans,
  buildManualTocChapters,
  computePdfSheetFromBookPage,
  extractDraftTocEntries,
  inspectPdfBuffer,
  renderChapterPagesFromPdf,
  scanTocCandidatePages,
  verifyCitationRef,
  verifyOffsetFromContent,
  type PageWordIndex,
} from '../server/pdfEngine';
import {
  assembleShuffledMcqOptions,
  buildDeterministicConceptId,
  composeTocWithLlm,
  snapTopicToManifest,
  type PipelineLlmCaller,
} from '../server/ingestWorker';
import { PDFName, PDFNumber, PDFString, PDFArray, PDFDict } from 'pdf-lib';

describe('Textbook Ingestion Pipeline v2', () => {
  const tempDirs: string[] = [];

  after(() => {
    for (const d of tempDirs) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  });

  it('parses strict JSONL cleanly while tolerating fences, trailing commas, and bad tail lines', () => {
    const raw = [
      '```jsonl',
      '{"id":"q1","topic":"Membranes","q":"What is osmosis?"},',
      '{"id":"q2","topic":"Energy","q":"What does ATP do?"}',
      '{"id":"q3","truncated":',
      '```',
    ].join('\n');

    const res = parseJsonlLines<{ id: string }>(raw);
    assert.equal(res.items.length, 2);
    assert.equal(res.items[0].id, 'q1');
    assert.equal(res.items[1].id, 'q2');
    assert.equal(res.droppedLines, 1);
  });

  it('snaps LLM topics to the locked manifest and produces deterministic conceptIds', () => {
    const manifest = ['Cell Membranes', 'Energy Metabolism', 'DNA Replication'];
    assert.equal(snapTopicToManifest('cell membranes', manifest, 'Ch 1'), 'Cell Membranes');
    assert.equal(snapTopicToManifest('Membranes', manifest, 'Ch 1'), 'Cell Membranes');
    assert.equal(snapTopicToManifest('Random Micro Topic', manifest, 'Ch 1'), 'Cell Membranes');
    assert.equal(
      buildDeterministicConceptId('Chapter 1: Cell Biology', 'Cell Membranes'),
      'chapter-1-cell-biology:cell-membranes'
    );
  });

  it('assembles balanced MCQs, rejects giveaway distractors, and keeps answer index exact', () => {
    const res = assembleShuffledMcqOptions(
      'Hypotonic solution',
      ['All of the above', 'Hypertonic solution', 'Isotonic solution', 'Hypertonic solution', 'Neutral buffer'],
      () => 0
    );
    assert.ok(res, 'Expected valid 4-option MCQ');
    assert.equal(res.options.length, 4);
    assert.equal(res.options[res.answer], 'Hypotonic solution');
    assert.ok(!res.options.some((o) => /all of the above/i.test(o)));
  });

  it('verifies citation anchors via exact, hyphenated, fuzzy, and page_hint fallback', () => {
    const page1: PageWordIndex = {
      pageNum: 1,
      width: 612,
      height: 792,
      words: [
        ['Amphipathic', 0.1, 0.1, 0.2, 0.12],
        ['phospho-', 0.21, 0.1, 0.28, 0.12],
        ['lipids', 0.1, 0.13, 0.18, 0.15],
        ['form', 0.19, 0.13, 0.24, 0.15],
        ['a', 0.25, 0.13, 0.26, 0.15],
        ['bilayer', 0.27, 0.13, 0.34, 0.15],
        ['in', 0.35, 0.13, 0.37, 0.15],
        ['water.', 0.38, 0.13, 0.45, 0.15],
      ],
    };

    const exact = verifyCitationRef('form a bilayer in water', 1, [page1]);
    assert.equal(exact.verified, true);
    assert.equal(exact.pageNum, 1);
    assert.ok(exact.bbox && exact.bbox.length === 4);

    const fuzzy = verifyCitationRef('phospholipids form bilayer inside water', 1, [page1]);
    assert.equal(fuzzy.verified, true);
    assert.equal(fuzzy.pageNum, 1);

    const miss = verifyCitationRef('completely unrelated quantum mechanics sentence', 5, [page1]);
    assert.equal(miss.verified, false);
    assert.equal(miss.pageNum, 5);
  });

  it('renders real PDF pages to WebP + normalized word bounding boxes via MuPDF.js + sharp', async () => {
    const pdf = await PDFDocument.create();
    const p1 = pdf.addPage([612, 792]);
    p1.drawText('Chapter 1: Membranes', { x: 72, y: 700, size: 18 });
    p1.drawText('Osmosis moves water toward higher solute concentration.', { x: 72, y: 660, size: 12 });
    const bytes = Buffer.from(await pdf.save());

    const rendered = await renderChapterPagesFromPdf(bytes, 1, 1, { maxWidth: 800, quality: 75 });
    assert.equal(rendered.length, 1);
    assert.equal(rendered[0].pageNum, 1);
    assert.ok(rendered[0].webpBuffer.subarray(0, 4).toString('ascii') === 'RIFF', 'Expected WebP RIFF header');
    assert.ok(rendered[0].wordIndex.words.length >= 6);

    const cit = verifyCitationRef('water toward higher solute concentration', 1, [rendered[0].wordIndex]);
    assert.equal(cit.verified, true);
    assert.equal(cit.pageNum, 1);
    assert.ok(cit.bbox && cit.bbox[2] > 0.1 && cit.bbox[3] > 0.005);

    const spans = buildChapterSpansFromStarts(
      [
        { title: 'Chapter 1: One', pageStart: 1 },
        { title: 'Chapter 2: Two', pageStart: 15 },
      ],
      30
    );
    assert.equal(spans[0].pageEnd, 14);
    assert.equal(spans[1].pageStart, 15);
    assert.equal(spans[1].pageEnd, 30);
  });

  it('runs whole-book streaming upload, density pricing, split-on-length, text-only foils, idempotency, and chapter refunds', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'osmosis-v2-pipe-'));
    tempDirs.push(tmpDir);

    const calls: Array<{ stage: string; batchIdx?: string; imageCount: number; reasoningEffort?: string }> = [];
    let qaTruncatedOnce = false;

    const fakeLlmCaller: PipelineLlmCaller = async ({ request, telemetry }) => {
      const imageCount = request.parts.filter((p) => p.type === 'image').length;
      calls.push({
        stage: telemetry.stage,
        batchIdx: telemetry.batchIdx,
        imageCount,
        reasoningEffort: request.reasoningEffort,
      });

      const base: Omit<LlmCallResult, 'text' | 'finishReason'> = {
        promptTokens: 120,
        completionTokens: 80,
        reasoningTokens: 0,
        imageCount,
        estimatedCostUsd: 0.002,
        latencyMs: 25,
        httpStatus: 200,
        provider: 'openrouter',
        modelId: request.model,
      };

      if (telemetry.stage === 'topic_lock') {
        return {
          ...base,
          finishReason: 'stop',
          text: '{"topic":"Membrane Transport"}\n{"topic":"Cellular Energy"}',
        };
      }
      if (telemetry.stage === 'pass1_qa') {
        // Trigger recursive split-in-half once on the root batch!
        if (telemetry.batchIdx === 'qa-w0-b0' && !qaTruncatedOnce) {
          qaTruncatedOnce = true;
          return { ...base, finishReason: 'length', text: '{"id":"trunc","q":"partial"' };
        }
        if (telemetry.batchIdx === 'qa-w0-b0.0') {
          return {
            ...base,
            finishReason: 'stop',
            text: '{"id":"q1","topic":"Membrane Transport","q":"Where does water move in osmosis?","a":"Toward higher solute concentration","why":"Water follows solute gradients.","ref":"moves water toward higher solute concentration","page_hint":1}',
          };
        }
        return {
          ...base,
          finishReason: 'stop',
          text: '{"id":"q2","topic":"Off Manifest","q":"What drives active transport?","a":"ATP hydrolysis","why":"Active transport consumes ATP.","ref":"active transport uses cellular ATP","page_hint":1}',
        };
      }
      if (telemetry.stage === 'pass1_cards') {
        return {
          ...base,
          finishReason: 'stop',
          text: '{"topic":"Membrane Transport","point":"Phospholipids form a semipermeable bilayer guiding osmosis and active transport."}',
        };
      }
      if (telemetry.stage === 'pass1_frq') {
        return {
          ...base,
          finishReason: 'stop',
          text: '{"topic":"Membrane Transport","prompt":"Explain osmosis across a membrane.","sample_answer":"Water diffuses toward higher solute concentration.","rubric":[{"label":"Mentions water movement","weight":1},{"label":"Mentions solute concentration gradient","weight":1}],"ref":"moves water toward higher solute concentration","page_hint":1}',
        };
      }
      if (telemetry.stage === 'pass2_foils') {
        assert.equal(imageCount, 0, 'Pass 2 foil generation must NEVER send images');
        return {
          ...base,
          finishReason: 'stop',
          text: [
            '{"id":"q1","distractors":["Toward lower solute concentration","Only into nuclei","Only out of plants"]}',
            '{"id":"q2","distractors":["Passive diffusion","Pure gravity","Thermal decay"]}',
          ].join('\n'),
        };
      }
      return { ...base, finishReason: 'stop', text: '' };
    };

    const ctx = createOsmosisServer({
      dataDir: tmpDir,
      startWorker: false,
      geminiAdapters: { llmCaller: fakeLlmCaller },
    });

    const server = ctx.app.listen(0);
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      // Register user & grant credits
      const regRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'pipe@example.com', password: 'password123', displayName: 'Pipe' }),
      });
      const regJson = (await regRes.json()) as { token: string; user: { id: string } };
      const token = regJson.token;
      ctx.billing.grantCredits({
        userId: regJson.user.id,
        deltaMicros: 500 * 100,
        reason: 'admin_adjust',
        idempotencyKey: 'seed-credits-pipe',
      });

      const wsId = 'ws-pipe-1';
      await fetch(`${baseUrl}/api/v1/sync/workspace/${wsId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: wsId, name: 'Pipe WS', settings: {}, questions: [], cards: [], sessions: [], checkpoints: [] }),
      });

      // Build 2-page PDF
      const pdf = await PDFDocument.create();
      const page1 = pdf.addPage([612, 792]);
      page1.drawText('Osmosis moves water toward higher solute concentration and active transport uses cellular ATP.', {
        x: 50,
        y: 700,
        size: 11,
      });
      pdf.addPage([612, 792]);
      const pdfBytes = Buffer.from(await pdf.save());

      // Upload via raw streaming binary endpoint
      const quoteRes = await fetch(
        `${baseUrl}/api/v1/ingest/quote?workspaceId=${wsId}&title=Cell%20Text&density=50`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/pdf', Authorization: `Bearer ${token}` },
          body: pdfBytes,
        }
      );
      assert.equal(quoteRes.status, 201);
      const quote = (await quoteRes.json()) as {
        documentId: string;
        creditsRequired: number;
        densityQuotes: Record<string, number>;
      };
      assert.equal(quote.creditsRequired, computeWholeBookQuoteCredits(2, 50).creditsRequired);
      assert.ok(quote.densityQuotes['150'] >= quote.densityQuotes['100']);

      const prevBypass = process.env.INGEST_BYPASS_PHRASE;
      process.env.INGEST_BYPASS_PHRASE = 'alpha-test-phrase';
      try {
        // Missing phrase MUST fail even with 500 credit balance
        const noPhraseRes = await fetch(`${baseUrl}/api/v1/ingest/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ documentId: quote.documentId, mcqDensity: 50 }),
        });
        assert.equal(noPhraseRes.status, 403);

        // Wrong phrase MUST fail
        const badPhraseRes = await fetch(`${baseUrl}/api/v1/ingest/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ documentId: quote.documentId, mcqDensity: 50, bypassPhrase: 'wrong-phrase' }),
        });
        assert.equal(badPhraseRes.status, 403);

        // Valid phrase succeeds and skips credits completely
        const startRes = await fetch(`${baseUrl}/api/v1/ingest/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ documentId: quote.documentId, mcqDensity: 50, bypassPhrase: 'alpha-test-phrase' }),
        });
        assert.equal(startRes.status, 202);
        const startJson = (await startRes.json()) as { creditsReserved: number; creditsBypassed: boolean };
        assert.equal(startJson.creditsReserved, 0);
        assert.equal(startJson.creditsBypassed, true);
        assert.equal(ctx.billing.ensureBalanceRow(regJson.user.id).balanceMicros, (500 + 50) * 100);
      } finally {
        if (prevBypass === undefined) delete process.env.INGEST_BYPASS_PHRASE;
        else process.env.INGEST_BYPASS_PHRASE = prevBypass;
      }

      const jobRow = ctx.db
        .prepare('SELECT * FROM ingestion_jobs WHERE document_id = ? LIMIT 1')
        .get(quote.documentId) as Record<string, unknown>;
      await ctx.ingestWorker.runJob(jobRow);

      // Verify split-on-length executed child batches and Pass 2 had 0 images
      assert.ok(calls.some((c) => c.stage === 'pass1_qa' && c.batchIdx === 'qa-w0-b0.0'));
      assert.ok(calls.some((c) => c.stage === 'pass1_qa' && c.batchIdx === 'qa-w0-b0.1'));
      assert.ok(calls.some((c) => c.stage === 'pass2_foils' && c.imageCount === 0));
      assert.equal(calls.find((c) => c.stage === 'pass1_qa')?.reasoningEffort, 'medium');
      assert.equal(calls.find((c) => c.stage === 'pass1_cards')?.reasoningEffort, 'low');
      assert.equal(calls.find((c) => c.stage === 'pass1_frq')?.reasoningEffort, 'medium');
      assert.equal(calls.find((c) => c.stage === 'pass2_foils')?.reasoningEffort, 'minimal');

      // Verify artifacts hydrated cleanly
      const qs = ctx.db
        .prepare('SELECT topic, citation_json, variants_json FROM questions WHERE workspace_id = ?')
        .all(wsId) as Array<{ topic: string; citation_json: string; variants_json: string }>;
      assert.equal(qs.length, 2);
      assert.ok(qs.every((q) => q.topic === 'Membrane Transport'), 'Off-manifest topic must snap cleanly');
      assert.ok(qs.every((q) => q.variants_json === '[]'), 'V1 omits variants');
      const cit1 = JSON.parse(qs[0].citation_json) as { verified: boolean; bbox?: number[] };
      assert.equal(cit1.verified, true);
      assert.ok(Array.isArray(cit1.bbox) && cit1.bbox.length === 4);

      const cards = ctx.db
        .prepare('SELECT citation_json, card_kind FROM cards WHERE workspace_id = ?')
        .all(wsId) as Array<{ citation_json: string | null; card_kind: string }>;
      assert.equal(cards.length, 1);
      assert.equal(cards[0].card_kind, 'keypoint');
      assert.equal(cards[0].citation_json, null, 'Key Point Cards skip quote anchors');

      const frqs = ctx.db
        .prepare('SELECT concept_id, rubric_claims_json FROM frq_prompts WHERE workspace_id = ?')
        .all(wsId) as Array<{ concept_id: string; rubric_claims_json: string }>;
      assert.equal(frqs.length, 1);
      assert.ok(frqs[0].concept_id.includes(':membrane-transport'));

      // Verify WebP citation endpoint returns webpUrl
      const citRes = await fetch(`${baseUrl}/api/v1/ingest/documents/${quote.documentId}/citations/1`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const citJson = (await citRes.json()) as { webpUrl: string | null };
      assert.ok(citJson.webpUrl && citJson.webpUrl.startsWith('/api/v1/assets/'));

      // Verify idempotency: re-running same job makes ZERO new LLM calls!
      const prevCalls = calls.length;
      await ctx.ingestWorker.runJob(jobRow);
      assert.equal(calls.length, prevCalls, 'Idempotency cache must skip already-completed batches');

      // Verify sync_changelog contains ONLY study artifacts, never page_artifact/telemetry
      const syncTypes = ctx.db
        .prepare('SELECT DISTINCT entity_type FROM sync_changelog WHERE workspace_id = ?')
        .all(wsId) as Array<{ entity_type: string }>;
      const typeSet = new Set(syncTypes.map((r) => r.entity_type));
      assert.ok(typeSet.has('question'));
      assert.ok(typeSet.has('card'));
      assert.ok(typeSet.has('frq'));
      assert.ok(!typeSet.has('page_artifact'));
    } finally {
      server.close();
      ctx.close();
    }
  });

  it('refunds exact chapter credits on failure and recovers via retry-chapter', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'osmosis-pipe-refund-'));
    tempDirs.push(tmpDir);
    let shouldFail = true;

    const fakeLlmCaller: PipelineLlmCaller = async ({ request, telemetry }) => {
      if (shouldFail && telemetry.stage === 'topic_lock') {
        throw new Error('Simulated upstream OpenRouter outage');
      }
      const imageCount = request.parts.filter((p) => p.type === 'image').length;
      const base: Omit<LlmCallResult, 'text' | 'finishReason'> = {
        promptTokens: 50,
        completionTokens: 25,
        reasoningTokens: 0,
        imageCount,
        estimatedCostUsd: 0.0005,
        latencyMs: 5,
        httpStatus: 200,
        provider: 'openrouter',
        modelId: request.model,
      };
      if (telemetry.stage === 'topic_lock') {
        return { ...base, finishReason: 'stop', text: '{"topic":"Cellular Respiration"}' };
      }
      if (telemetry.stage === 'pass1_qa') {
        return {
          ...base,
          finishReason: 'stop',
          text: '{"id":"r1","topic":"Cellular Respiration","q":"Where does glycolysis occur?","a":"Cytosol","why":"Glycolysis runs outside mitochondria.","ref":"Glycolysis occurs in the cytosol","page_hint":1}',
        };
      }
      if (telemetry.stage === 'pass1_cards') {
        return { ...base, finishReason: 'stop', text: '{"topic":"Cellular Respiration","point":"Glycolysis converts glucose to pyruvate in the cytosol."}' };
      }
      if (telemetry.stage === 'pass1_frq') {
        return {
          ...base,
          finishReason: 'stop',
          text: '{"topic":"Cellular Respiration","prompt":"State where glycolysis occurs.","sample_answer":"In the cytosol.","rubric":[{"label":"Cytosol","weight":1}],"ref":"Glycolysis occurs in the cytosol","page_hint":1}',
        };
      }
      if (telemetry.stage === 'pass2_foils') {
        return { ...base, finishReason: 'stop', text: '{"id":"r1","distractors":["Mitochondrial matrix","Nucleus","Golgi apparatus"]}' };
      }
      return { ...base, finishReason: 'stop', text: '' };
    };

    const ctx = createOsmosisServer({
      dataDir: tmpDir,
      startWorker: false,
      geminiAdapters: { llmCaller: fakeLlmCaller },
    });
    const server = ctx.app.listen(0);
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const regRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'refund@example.com', password: 'password123', displayName: 'Refund' }),
      });
      const regJson = (await regRes.json()) as { token: string; user: { id: string } };
      const token = regJson.token;
      const seedMicros = 500 * 100;
      ctx.billing.grantCredits({
        userId: regJson.user.id,
        deltaMicros: seedMicros,
        reason: 'admin_adjust',
        idempotencyKey: 'seed-credits-refund',
      });
      const initialMicros = ctx.billing.ensureBalanceRow(regJson.user.id).balanceMicros;

      const wsId = 'ws-pipe-refund';
      await fetch(`${baseUrl}/api/v1/sync/workspace/${wsId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: wsId, name: 'Refund WS', settings: {}, questions: [], cards: [], sessions: [], checkpoints: [] }),
      });

      const pdf = await PDFDocument.create();
      const page1 = pdf.addPage([612, 792]);
      page1.drawText('Glycolysis occurs in the cytosol and produces pyruvate.', { x: 50, y: 700, size: 11 });
      const pdfBytes = Buffer.from(await pdf.save());

      const quoteRes = await fetch(
        `${baseUrl}/api/v1/ingest/quote?workspaceId=${wsId}&title=Resp%20Text&density=100`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/pdf', Authorization: `Bearer ${token}` },
          body: pdfBytes,
        }
      );
      const quote = (await quoteRes.json()) as { documentId: string; creditsRequired: number };

      const prevBypass = process.env.INGEST_BYPASS_PHRASE;
      process.env.INGEST_BYPASS_PHRASE = 'refund-test-phrase';
      let startRes: globalThis.Response;
      try {
        startRes = await fetch(`${baseUrl}/api/v1/ingest/start`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ documentId: quote.documentId, mcqDensity: 100, bypassPhrase: 'refund-test-phrase' }),
        });
      } finally {
        if (prevBypass === undefined) delete process.env.INGEST_BYPASS_PHRASE;
        else process.env.INGEST_BYPASS_PHRASE = prevBypass;
      }
      assert.equal(startRes.status, 202);

      const jobRow = ctx.db
        .prepare('SELECT * FROM ingestion_jobs WHERE document_id = ? LIMIT 1')
        .get(quote.documentId) as Record<string, unknown>;
      // Explicitly simulate a paid reservation on this job to verify exact failure refund + retry settlement
      const reserveMicros = Math.round(quote.creditsRequired * 100);
      ctx.billing.reserveCredits({
        userId: regJson.user.id,
        costMicros: reserveMicros,
        reason: 'pdf_reserve',
        refType: 'job',
        refId: String(jobRow.id),
        idempotencyKey: `sim-reserve-${String(jobRow.id)}`,
      });
      ctx.db
        .prepare('UPDATE ingestion_jobs SET credits_reserved = ? WHERE id = ?')
        .run(quote.creditsRequired, String(jobRow.id));
      const fundedJobRow = { ...jobRow, credits_reserved: quote.creditsRequired };
      await ctx.ingestWorker.runJob(fundedJobRow);

      const failedJob = ctx.db
        .prepare('SELECT stage, credits_reserved, credits_refunded FROM ingestion_jobs WHERE id = ?')
        .get(String(jobRow.id)) as { stage: string; credits_reserved: number; credits_refunded: number };
      assert.equal(failedJob.stage, 'failed');
      assert.equal(failedJob.credits_refunded, failedJob.credits_reserved);

      const afterRefundMicros = ctx.billing.ensureBalanceRow(regJson.user.id).balanceMicros;
      assert.equal(afterRefundMicros, initialMicros, 'Failed chapter must refund exact reserved credits');

      // Retry chapter after upstream recovers
      shouldFail = false;
      const retryRes = await fetch(
        `${baseUrl}/api/v1/ingest/documents/${quote.documentId}/retry-chapter/${String(jobRow.id)}`,
        { method: 'POST', headers: { Authorization: `Bearer ${token}` } }
      );
      assert.equal(retryRes.status, 202);

      const retriedJob = ctx.db
        .prepare('SELECT * FROM ingestion_jobs WHERE id = ?')
        .get(String(jobRow.id)) as Record<string, unknown>;
      await ctx.ingestWorker.runJob(retriedJob);

      const doneJob = ctx.db
        .prepare('SELECT stage, questions_created, cards_created, frqs_created FROM ingestion_jobs WHERE id = ?')
        .get(String(jobRow.id)) as {
        stage: string;
        questions_created: number;
        cards_created: number;
        frqs_created: number;
      };
      assert.equal(doneJob.stage, 'done');
      assert.equal(doneJob.questions_created, 1);
      assert.equal(doneJob.cards_created, 1);
      assert.equal(doneJob.frqs_created, 1);
      assert.equal(
        ctx.billing.ensureBalanceRow(regJson.user.id).balanceMicros,
        initialMicros - Math.round(quote.creditsRequired * 100),
        'Successful retry must settle exact reserved credits'
      );
    } finally {
      server.close();
      ctx.close();
    }
  });

  it('maps per-pass reasoning effort overrides cleanly for OpenRouter and Gemini', () => {
    const keys = [
      'PIPELINE_REASONING_PRIMARY',
      'PIPELINE_REASONING_LIGHT',
      'PIPELINE_REASONING_TOC',
      'PIPELINE_REASONING_TOPIC_LOCK',
      'PIPELINE_REASONING_QA',
      'PIPELINE_REASONING_CARDS',
      'PIPELINE_REASONING_FRQ',
      'PIPELINE_REASONING_FOILS',
    ] as const;
    const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));

    try {
      for (const k of keys) delete process.env[k];
      const def = getPipelineConfig().reasoningByStage;
      assert.deepEqual(def, {
        toc_fallback: 'low',
        topic_lock: 'low',
        pass1_qa: 'medium',
        pass1_cards: 'low',
        pass1_frq: 'medium',
        pass2_foils: 'minimal',
      });

      process.env.PIPELINE_REASONING_PRIMARY = 'high';
      process.env.PIPELINE_REASONING_LIGHT = 'low';
      process.env.PIPELINE_REASONING_CARDS = 'none';
      process.env.PIPELINE_REASONING_FRQ = 'xhigh';
      process.env.PIPELINE_REASONING_FOILS = 'default';

      const custom = getPipelineConfig().reasoningByStage;
      assert.deepEqual(custom, {
        toc_fallback: 'low',
        topic_lock: 'low',
        pass1_qa: 'high',
        pass1_cards: 'none',
        pass1_frq: 'xhigh',
        pass2_foils: 'default',
      });

      assert.equal(buildOpenRouterReasoningPayload('default'), undefined);
      assert.deepEqual(buildOpenRouterReasoningPayload('none'), { enabled: false });
      assert.deepEqual(buildOpenRouterReasoningPayload('minimal'), { effort: 'minimal' });
      assert.deepEqual(buildOpenRouterReasoningPayload('max'), { effort: 'max' });

      assert.equal(mapGeminiThinkingLevel('default'), undefined);
      assert.equal(mapGeminiThinkingLevel('none'), 'minimal');
      assert.equal(mapGeminiThinkingLevel('high'), 'high');
      assert.equal(mapGeminiThinkingLevel('max'), 'xhigh');
    } finally {
      for (const k of keys) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  });

  it('builds manual TOC spans with page offset, optional end pages, and back-matter exclusion', () => {
    const manual = buildManualTocChapters(
      [
        { chapter: '1', tocStart: 1, tocEnd: 28 },
        { chapter: '2', tocStart: 31 },
        { chapter: '3', tocStart: 60, tocEnd: 85 },
      ],
      24, // printed p.1 is PDF p.25
      500
    );
    assert.equal(manual.length, 3);
    assert.deepEqual(
      manual.map((c) => [c.title, c.pageStart, c.pageEnd]),
      [
        ['Chapter 1', 25, 52],
        ['Chapter 2', 55, 83],
        ['Chapter 3', 84, 109], // stops before glossaries/appendices
      ]
    );

    const capped = buildChapterSpansFromStarts(
      [
        { title: 'Chapter 1', pageStart: 20 },
        { title: 'Chapter 2', pageStart: 50 },
      ],
      400,
      'Book',
      120 // Appendix/Glossary starts at PDF p. 120
    );
    assert.equal(capped[0].pageEnd, 49);
    assert.equal(capped[1].pageEnd, 119);
    assert.throws(() => buildManualTocChapters([{ chapter: '1', tocStart: 490 }], 24, 500));
  });

  it('exports inspectable progress JSON, restores cached main-model runs, and resumes after foil model swap', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'osmosis-pipe-export-'));
    tempDirs.push(tmpDir);

    let foilUnavailable = true;
    const calledStages: string[] = [];

    const fakeLlmCaller: PipelineLlmCaller = async ({ request, telemetry }) => {
      calledStages.push(`${telemetry.stage}:${request.model}`);
      if (foilUnavailable && telemetry.stage === 'pass2_foils') {
        throw new Error('Foil model temporarily unavailable');
      }
      const base: Omit<LlmCallResult, 'text' | 'finishReason'> = {
        promptTokens: 60,
        completionTokens: 30,
        reasoningTokens: 0,
        imageCount: request.parts.filter((p) => p.type === 'image').length,
        estimatedCostUsd: 0.001,
        latencyMs: 5,
        httpStatus: 200,
        provider: 'openrouter',
        modelId: request.model,
      };
      if (telemetry.stage === 'topic_lock') {
        return { ...base, finishReason: 'stop', text: '{"topic":"Cell Cycle"}' };
      }
      if (telemetry.stage === 'pass1_qa') {
        return {
          ...base,
          finishReason: 'stop',
          text: '{"id":"e1","topic":"Cell Cycle","q":"When does DNA replicate?","a":"S phase","why":"DNA synthesis happens in S phase.","ref":"DNA replicates during S phase","page_hint":1}',
        };
      }
      if (telemetry.stage === 'pass1_cards') {
        return { ...base, finishReason: 'stop', text: '{"topic":"Cell Cycle","point":"Interphase includes G1, S, and G2."}' };
      }
      if (telemetry.stage === 'pass1_frq') {
        return {
          ...base,
          finishReason: 'stop',
          text: '{"topic":"Cell Cycle","prompt":"Name the phase of DNA replication.","sample_answer":"S phase.","rubric":[{"label":"Identifies S phase","weight":1}],"ref":"DNA replicates during S phase","page_hint":1}',
        };
      }
      if (telemetry.stage === 'pass2_foils') {
        return { ...base, finishReason: 'stop', text: '{"id":"e1","distractors":["G1 phase","G2 phase","M phase"]}' };
      }
      return { ...base, finishReason: 'stop', text: '' };
    };

    const ctx = createOsmosisServer({
      dataDir: tmpDir,
      startWorker: false,
      geminiAdapters: { llmCaller: fakeLlmCaller },
    });
    const server = ctx.app.listen(0);
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const prevBypass = process.env.INGEST_BYPASS_PHRASE;
    const prevLight = process.env.OPENROUTER_MODEL_LIGHT;
    process.env.INGEST_BYPASS_PHRASE = 'export-phrase';

    try {
      const regRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'exp@example.com', password: 'password123', displayName: 'Exp' }),
      });
      const { token } = (await regRes.json()) as { token: string };
      const wsId = 'ws-exp-1';
      await fetch(`${baseUrl}/api/v1/sync/workspace/${wsId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: wsId, name: 'Exp WS', settings: {}, questions: [], cards: [], sessions: [], checkpoints: [] }),
      });

      const pdf = await PDFDocument.create();
      const page1 = pdf.addPage([612, 792]);
      page1.drawText('DNA replicates during S phase before mitosis begins.', { x: 50, y: 700, size: 11 });
      const pdfBytes = Buffer.from(await pdf.save());

      const quoteRes = await fetch(`${baseUrl}/api/v1/ingest/quote?workspaceId=${wsId}&title=Bio%20Draft&density=50`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/pdf', Authorization: `Bearer ${token}` },
        body: pdfBytes,
      });
      const quote = (await quoteRes.json()) as { documentId: string };

      await fetch(`${baseUrl}/api/v1/ingest/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ documentId: quote.documentId, mcqDensity: 50, bypassPhrase: 'export-phrase' }),
      });

      const jobRow = ctx.db
        .prepare('SELECT * FROM ingestion_jobs WHERE document_id = ? LIMIT 1')
        .get(quote.documentId) as Record<string, unknown>;
      await ctx.ingestWorker.runJob(jobRow);

      // Export saved progress while foil failed
      const expRes = await fetch(`${baseUrl}/api/v1/ingest/documents/${quote.documentId}/export`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(expRes.status, 200);
      const bundle = (await expRes.json()) as {
        format: string;
        chaptersPreview: Array<{ baseQa: unknown[]; keypointCards: unknown[]; frqs: unknown[] }>;
        stageRuns: unknown[];
      };
      assert.equal(bundle.format, 'osmosis_ingest_progress_v1');
      assert.ok(bundle.chaptersPreview[0].baseQa.length >= 1);
      assert.equal(bundle.chaptersPreview[0].keypointCards.length, 1);
      assert.equal(bundle.chaptersPreview[0].frqs.length, 1);
      assert.ok(bundle.stageRuns.length >= 4);

      // Wipe stageRuns to simulate redeploy recovery, then restore from bundle
      ctx.db.prepare('DELETE FROM ingestion_stage_runs WHERE document_id = ?').run(quote.documentId);
      const impRes = await fetch(`${baseUrl}/api/v1/ingest/documents/${quote.documentId}/import-stage-runs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ stageRuns: bundle.stageRuns }),
      });
      assert.equal(impRes.status, 200);
      const impJson = (await impRes.json()) as { imported: number };
      assert.equal(impJson.imported, bundle.stageRuns.length);

      // Swap foil model to a working one & retry failed chapters — main model + topic_lock MUST NOT re-run!
      calledStages.length = 0;
      foilUnavailable = false;
      process.env.OPENROUTER_MODEL_LIGHT = 'openrouter/backup-foil-model';

      const retryAllRes = await fetch(`${baseUrl}/api/v1/ingest/documents/${quote.documentId}/retry-failed`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(retryAllRes.status, 202);
      const retriedJob = ctx.db
        .prepare('SELECT * FROM ingestion_jobs WHERE document_id = ? LIMIT 1')
        .get(quote.documentId) as Record<string, unknown>;
      await ctx.ingestWorker.runJob(retriedJob);

      assert.deepEqual(calledStages, ['pass2_foils:openrouter/backup-foil-model']);
      const doneJob = ctx.db
        .prepare('SELECT stage, questions_created, cards_created, frqs_created FROM ingestion_jobs WHERE id = ?')
        .get(String(jobRow.id)) as { stage: string; questions_created: number; cards_created: number; frqs_created: number };
      assert.equal(doneJob.stage, 'done');
      assert.equal(doneJob.questions_created, 1);
      assert.equal(doneJob.cards_created, 1);
      assert.equal(doneJob.frqs_created, 1);
    } finally {
      if (prevBypass === undefined) delete process.env.INGEST_BYPASS_PHRASE;
      else process.env.INGEST_BYPASS_PHRASE = prevBypass;
      if (prevLight === undefined) delete process.env.OPENROUTER_MODEL_LIGHT;
      else process.env.OPENROUTER_MODEL_LIGHT = prevLight;
      server.close();
      ctx.close();
    }
  });

  it('Fold 1: extracts embedded nested PDF bookmarks preserving chapter granularity over coarse Parts', async () => {
    const doc = await PDFDocument.create();
    const pages: ReturnType<PDFDocument['addPage']>[] = [];
    for (let i = 0; i < 16; i++) {
      const p = doc.addPage([612, 792]);
      p.drawText(`Page ${i + 1} content about cell biology and metabolism.`, { x: 50, y: 720, size: 12 });
      pages.push(p);
    }

    // Build real PDF /Outlines tree: Part I -> (Chapter 1 @ p.2, Chapter 2 @ p.6), Part II -> (Chapter 3 @ p.10), Glossary @ p.14
    const makeDest = (pageIdx: number) =>
      doc.context.obj([pages[pageIdx].ref, PDFName.of('Fit')]);

    const outlinesRef = doc.context.nextRef();
    const part1Ref = doc.context.nextRef();
    const ch1Ref = doc.context.nextRef();
    const ch2Ref = doc.context.nextRef();
    const part2Ref = doc.context.nextRef();
    const ch3Ref = doc.context.nextRef();
    const glossaryRef = doc.context.nextRef();

    doc.context.assign(ch1Ref, doc.context.obj({ Title: PDFString.of('Chapter 1: Foundations'), Parent: part1Ref, Next: ch2Ref, Dest: makeDest(1) }));
    doc.context.assign(ch2Ref, doc.context.obj({ Title: PDFString.of('Chapter 2: Membranes'), Parent: part1Ref, Prev: ch1Ref, Dest: makeDest(5) }));
    doc.context.assign(part1Ref, doc.context.obj({ Title: PDFString.of('Part I: Basics'), Parent: outlinesRef, First: ch1Ref, Last: ch2Ref, Count: PDFNumber.of(2), Next: part2Ref, Dest: makeDest(1) }));
    doc.context.assign(ch3Ref, doc.context.obj({ Title: PDFString.of('Chapter 3: Bioenergetics'), Parent: part2Ref, Dest: makeDest(9) }));
    doc.context.assign(part2Ref, doc.context.obj({ Title: PDFString.of('Part II: Energy'), Parent: outlinesRef, Prev: part1Ref, First: ch3Ref, Last: ch3Ref, Count: PDFNumber.of(1), Next: glossaryRef, Dest: makeDest(9) }));
    doc.context.assign(glossaryRef, doc.context.obj({ Title: PDFString.of('Glossary'), Parent: outlinesRef, Prev: part2Ref, Dest: makeDest(13) }));
    doc.context.assign(outlinesRef, doc.context.obj({ Type: PDFName.of('Outlines'), First: part1Ref, Last: glossaryRef, Count: PDFNumber.of(3) }));
    doc.catalog.set(PDFName.of('Outlines'), outlinesRef);

    const buf = Buffer.from(await doc.save());
    const inspected = await inspectPdfBuffer(buf, 'Bio Book');
    assert.equal(inspected.tocSource, 'bookmarks');
    assert.ok(inspected.bookmarks.length >= 6);
    assert.equal(inspected.chapters.length, 3);
    assert.equal(inspected.chapters[0].title, 'Chapter 1: Foundations');
    assert.equal(inspected.chapters[0].pageStart, 2);
    assert.equal(inspected.chapters[0].pageEnd, 5);
    assert.equal(inspected.chapters[1].title, 'Chapter 2: Membranes');
    assert.equal(inspected.chapters[1].pageStart, 6);
    assert.equal(inspected.chapters[1].pageEnd, 9);
    assert.equal(inspected.chapters[2].title, 'Chapter 3: Bioenergetics');
    assert.equal(inspected.chapters[2].pageStart, 10);
    assert.equal(inspected.chapters[2].pageEnd, 13); // stopped before Glossary @ p.14
  });

  it('Fold 2: detects multi-page TOC across a single gap page and halts on 2-page prose stop streak', () => {
    const pageTexts = [
      'Cover Title Textbook Edition 5\nPublished by Academic Press\nAll rights reserved.',
      [
        'Brief Contents',
        'Chapter 1: Introduction to Matter ....... 1',
        'Chapter 2: Atoms and Bonding ........... 25',
        'Chapter 3: Chemical Reactions .......... 52',
        'Chapter 4: Solutions and Acids ......... 78',
      ].join('\n'),
      'This page is intentionally left blank for printing layout.',
      [
        'Detailed Contents',
        'Chapter 1: Introduction to Matter ....... 1',
        '1.1 States of Matter .................... 3',
        'Chapter 2: Atoms and Bonding ........... 25',
        '2.1 Atomic Structure ................... 27',
        'Chapter 3: Chemical Reactions .......... 52',
        'Chapter 4: Solutions and Acids ......... 78',
        'Glossary .............................. 120',
      ].join('\n'),
      [
        'Preface',
        'This textbook was written over many years to help curious students master core ideas.',
        'We thank all reviewers and colleagues who shared feedback on early chapter drafts.',
        'Every example in this volume aims to connect theory carefully with laboratory work.',
        'Students should practice working through the conceptual questions at the end of each section.',
      ].join('\n'),
      [
        'Chapter 1: Introduction to Matter',
        'Matter is anything that occupies space and has measurable mass in the physical universe.',
        'Scientists classify pure substances into elements and compounds using reproducible experiments.',
        'Careful observation and controlled measurement allow chemists to test quantitative hypotheses.',
        'Temperature and pressure govern transitions between solid, liquid, and gaseous phases of matter.',
      ].join('\n'),
      [
        'Contents mentioned casually in later prose should never be scanned after the stop streak.',
        'Chapter 99: Fake Entry ................. 999',
        'Chapter 100: Fake Entry ............... 1050',
      ].join('\n'),
    ];

    const detected = scanTocCandidatePages(pageTexts, 35);
    assert.deepEqual(detected.map((p) => p.pageNum), [2, 4]);
    const draft = extractDraftTocEntries(detected);
    assert.ok(draft.some((d) => /Chapter 1/.test(d.title) && d.printedPage === 1));
    assert.ok(draft.some((d) => /Chapter 4/.test(d.title) && d.printedPage === 78));
    assert.ok(!draft.some((d) => /Fake Entry/.test(d.title)));
  });

  it('Fold 3 + LLM composition: turns messy draft TOC with no bookmarks into clean deduplicated ordered chapters with content-verified offset', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'osmosis-toc-llm-'));
    tempDirs.push(tmpDir);
    const ctx = createOsmosisServer({ dataDir: tmpDir, startWorker: false });
    const server = ctx.app.listen(0);
    try {
      const pageTexts = [
        'Cover',
        'Copyright 2026 ISBN 12345',
        [
          'Table of Contents',
          'Chapter 1: Foundations of Life ...... 1',
          'Chapter 1 Foundations of Life ....... 1',
          'Chapter 2: Cellular Membranes ...... 3',
          'Chapter 3: Metabolic Pathways ...... 5',
          'Glossary ........................... 7',
        ].join('\n'),
        'Preface prose about how wonderful biology is for undergraduates everywhere.',
        'Chapter 1: Foundations of Life\nAll living organisms share common biochemical building blocks and energy rules.',
        'More chapter 1 content about homeostasis and evolution.',
        'Chapter 2: Cellular Membranes\nPhospholipid bilayers enclose cells and regulate selective molecular transport.',
        'More chapter 2 content about active pumps and osmosis.',
        'Chapter 3: Metabolic Pathways\nEnzymes lower activation energy to catalyze sequential cellular reactions.',
        'More chapter 3 content about ATP synthesis.',
        'Glossary\nATP: adenosine triphosphate energy currency.',
      ];

      const detected = scanTocCandidatePages(pageTexts, 35);
      const draft = extractDraftTocEntries(detected);
      let seenPrompt = '';
      const fakeCaller: PipelineLlmCaller = async ({ request }) => {
        seenPrompt = request.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n');
        return {
          text: [
            '{"title":"Chapter 1: Foundations of Life","printedPage":1,"pdfPage":null}',
            '{"title":"Chapter 2: Cellular Membranes","printedPage":3,"pdfPage":null}',
            '{"title":"Chapter 3: Metabolic Pathways","printedPage":5,"pdfPage":null}',
            '{"stopBeforePrintedPage":7}',
          ].join('\n'),
          finishReason: 'stop',
          promptTokens: 100,
          completionTokens: 60,
          reasoningTokens: 0,
          imageCount: 0,
          estimatedCostUsd: 0.0005,
          latencyMs: 5,
          httpStatus: 200,
          provider: 'openrouter',
          modelId: 'openrouter/mock-light',
        };
      };

      const composed = await composeTocWithLlm({
        db: ctx.db,
        gemini: ctx.gemini,
        llmCaller: fakeCaller,
        pageTexts,
        pageCount: pageTexts.length,
        fallbackTitle: 'Bio',
        bookmarks: [],
        tocCandidates: detected,
        draftToc: draft,
        labelOffsetPrior: 0, // intentionally wrong prior
      });

      assert.ok(seenPrompt.includes('DRAFT TOC ENTRIES (Fold 3)'));
      assert.ok(seenPrompt.includes('DETECTED TOC PAGE TEXT (Fold 2)'));
      assert.ok(composed);
      // Actual Chapter 1 is on PDF page 5 (index 4), printed page 1 => offset = +4
      assert.equal(composed.detectedPageOffset, 4);
      assert.equal(composed.offsetVerification.confidence, 'high');
      assert.equal(composed.chapters.length, 3);
      assert.equal(composed.chapters[0].pageStart, 5);
      assert.equal(composed.chapters[0].pageEnd, 6);
      assert.equal(composed.chapters[1].pageStart, 7);
      assert.equal(composed.chapters[1].pageEnd, 8);
      assert.equal(composed.chapters[2].pageStart, 9);
      assert.equal(composed.chapters[2].pageEnd, 10); // stopped before Glossary @ PDF p.11
    } finally {
      server.close();
      ctx.close();
    }
  });

  it('ignores misleading C1..C4 /PageLabels prior when actual content offset != label prior', async () => {
    const doc = await PDFDocument.create();
    const lines = [
      'C1 Cover Page Insert',
      'C2 Inside Cover Insert',
      'C3 Color Plate Insert',
      'C4 Color Plate Insert Two',
      'Title Page Full Textbook',
      'Table of Contents\nChapter 1: Fluid Mechanics ....... 1\nChapter 2: Thermodynamics ........ 3',
      'Preface\nWelcome students to the study of fluids and thermal systems across engineering.',
      'Chapter 1: Fluid Mechanics\nFluids deform continuously under an applied shear stress in equilibrium.',
      'Fluid mechanics continuity equation and Bernoulli principle derivations.',
      'Chapter 2: Thermodynamics\nThermodynamics connects heat, work, entropy, and internal energy changes.',
      'Second law of thermodynamics and Carnot heat engine efficiency.',
    ];
    for (const txt of lines) {
      const p = doc.addPage([612, 792]);
      const parts = txt.split('\n');
      parts.forEach((line, idx) => p.drawText(line, { x: 40, y: 740 - idx * 20, size: 11 }));
    }

    // Set PDF /PageLabels: index 0..3 => C1..C4, index 4.. => 1, 2, 3, ... (label prior = 4, WRONG! Real Ch1 is PDF p.8 => offset = 7!)
    const nums = doc.context.obj([
      PDFNumber.of(0),
      doc.context.obj({ S: PDFName.of('D'), P: PDFString.of('C'), St: PDFNumber.of(1) }),
      PDFNumber.of(4),
      doc.context.obj({ S: PDFName.of('D'), St: PDFNumber.of(1) }),
    ]) as PDFArray;
    const labelDict = doc.context.obj({ Nums: nums }) as PDFDict;
    doc.catalog.set(PDFName.of('PageLabels'), labelDict);

    const buf = Buffer.from(await doc.save());
    const inspected = await inspectPdfBuffer(buf, 'Fluids');
    // Weak label prior sees C1..C4 -> 1 at index 4
    assert.equal(inspected.labelOffsetPrior, 4);
    // Content verification checks actual "Chapter 1: Fluid Mechanics" (PDF p.8 - printed p.1 = 7) & Ch2 (p.10 - 3 = 7)
    assert.equal(inspected.detectedPageOffset, 7);
    assert.equal(inspected.offsetVerification.confidence, 'high');
    assert.equal(inspected.chapters[0].pageStart, 8);
    assert.equal(inspected.chapters[1].pageStart, 10);

    // Also verify standalone helper never lets labelPrior=0 override content consensus
    const direct = verifyOffsetFromContent(
      [
        { title: 'Chapter 1: Fluid Mechanics', printedPage: 1 },
        { title: 'Chapter 2: Thermodynamics', printedPage: 3 },
      ],
      lines,
      0
    );
    assert.equal(direct.offset, 7);
    assert.equal(direct.labelPrior, 0);
  });

  it('filters unchecked chapters when computing endPage and repairs mis-offset documents via /reoffset with 0 credits and 0 LLM calls', async () => {
    // Part A: Include/exclude endPage computation
    const confirmed = buildConfirmedChapterSpans(
      [
        { title: 'Chapter 1: Intro', tocStart: 1, included: true },
        { title: 'Chapter 2: Skip Me', tocStart: 20, included: false },
        { title: 'Chapter 3: Core', tocStart: 40, included: true },
        { title: 'Appendix A', tocStart: 60, included: false },
      ],
      10,
      100
    );
    assert.equal(confirmed.length, 2);
    assert.equal(confirmed[0].pageStart, 11);
    assert.equal(confirmed[0].pageEnd, 49); // stops cleanly right before next INCLUDED chapter (p.50)
    assert.equal(confirmed[1].pageStart, 50);
    assert.equal(confirmed[1].pageEnd, 100);

    // Part B: /reoffset endpoint shifts chapter ranges + re-verifies citations with 0 LLM calls & 0 credits
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'osmosis-reoffset-'));
    tempDirs.push(tmpDir);
    let llmCallCount = 0;
    const ctx = createOsmosisServer({
      dataDir: tmpDir,
      startWorker: false,
      geminiAdapters: {
        llmCaller: async () => {
          llmCallCount += 1;
          return {
            text: '',
            finishReason: 'stop',
            promptTokens: 0,
            completionTokens: 0,
            reasoningTokens: 0,
            imageCount: 0,
            estimatedCostUsd: 0,
            latencyMs: 1,
            httpStatus: 200,
            provider: 'openrouter',
            modelId: 'mock',
          };
        },
      },
    });
    const server = ctx.app.listen(0);
    const addr = server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;
    try {
      const regRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'reoffset@example.com', password: 'password123', displayName: 'Repair User' }),
      });
      const { token, user } = (await regRes.json()) as { token: string; user: { id: string } };
      const wsId = 'ws-ro-1';
      await fetch(`${baseUrl}/api/v1/sync/workspace/${wsId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: wsId, name: 'Repair WS', settings: {}, questions: [], cards: [], sessions: [], checkpoints: [] }),
      });
      const userId = user.id;

      // Give user a tracked balance to verify 0 credits deducted
      ctx.billing.grantCredits({
        userId,
        deltaMicros: 500_000,
        reason: 'admin_adjust',
        idempotencyKey: 'test:reoffset-grant',
      });
      const balBefore = ctx.billing.ensureBalanceRow(userId).balanceMicros;

      const docId = 'doc-reoffset-1';
      const assetId = 'ast-reoffset-1';
      const ts = new Date().toISOString();
      ctx.db
        .prepare(
          `INSERT INTO assets (id, owner_user_id, kind, storage_backend, object_key, mime_type, byte_size, sha256, created_at_utc)
           VALUES (?, ?, 'source_pdf', 'disk', 'pdfs/reoffset.pdf', 'application/pdf', 100, 'abc123', ?)`
        )
        .run(assetId, userId, ts);
      ctx.db
        .prepare(
          `INSERT INTO source_documents (id, user_id, workspace_id, asset_id, title, page_count, toc_json, status, created_at_utc, updated_at_utc)
           VALUES (?, ?, ?, ?, 'Mis-Offset Book', 20, ?, 'done', ?, ?)`
        )
        .run(
          docId,
          userId,
          wsId,
          assetId,
          JSON.stringify([{ index: 0, chapterId: 'ch01-intro', title: 'Chapter 1: Intro', pageStart: 1, pageEnd: 10 }]),
          ts,
          ts
        );
      ctx.db
        .prepare(
          `INSERT INTO ingestion_jobs (id, document_id, user_id, chapter_index, chapter_id, chapter_title, page_start, page_end, stage, progress_pct, target_mcq_count, credits_reserved, credits_committed, attempts, created_at_utc, updated_at_utc)
           VALUES ('job-ro-1', ?, ?, 0, 'ch01-intro', 'Chapter 1: Intro', 1, 10, 'done', 100, 50, 0, 0, 1, ?, ?)`
        )
        .run(docId, userId, ts, ts);

      // Put a real word/bbox index at PDF page 6 (actual offset = +4 from old wrong page 2!)
      const targetIndex: PageWordIndex = {
        pageNum: 6,
        width: 612,
        height: 792,
        words: [
          ['Osmosis', 0.1, 0.1, 0.2, 0.12],
          ['moves', 0.21, 0.1, 0.28, 0.12],
          ['water', 0.29, 0.1, 0.36, 0.12],
          ['across', 0.37, 0.1, 0.44, 0.12],
          ['membranes.', 0.45, 0.1, 0.56, 0.12],
        ],
      };
      const storedIdx = await ctx.objectStore.put('index', 'json', Buffer.from(JSON.stringify(targetIndex), 'utf8'));
      ctx.db
        .prepare(
          `INSERT INTO page_artifacts (document_id, page_num, text_content, needs_vision, figures_json, bbox_index_key)
           VALUES (?, 6, 'Osmosis moves water across membranes.', 0, '[]', ?)`
        )
        .run(docId, storedIdx.objectKey);

      ctx.db
        .prepare(
          `INSERT INTO questions (workspace_id, id, chapter, topic, keywords_json, question, options_json, answer, explanation, citation_json, origin, variants_json, progress_json, updated_at_utc)
           VALUES (?, 'q-ro-1', 'Chapter 1: Intro', 'Transport', '[]', 'What moves?', '["Water","Salt","Iron","Air"]', 0, 'Exp', ?, 'ai', '[]', '{}', ?)`
        )
        .run(
          wsId,
          JSON.stringify({ documentId: docId, chapterId: 'ch01-intro', pageNum: 2, excerpt: 'Osmosis moves water across membranes', verified: false }),
          ts
        );

      const reoffRes = await fetch(`${baseUrl}/api/v1/ingest/documents/${docId}/reoffset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ delta: 4 }),
      });
      assert.equal(reoffRes.status, 200);
      const reoffJson = (await reoffRes.json()) as {
        creditsCharged: number;
        chapters: Array<{ pageStart: number; pageEnd: number }>;
        citationsUpdated: number;
        citationsVerified: number;
      };
      assert.equal(reoffJson.creditsCharged, 0);
      assert.equal(reoffJson.chapters[0].pageStart, 5);
      assert.equal(reoffJson.chapters[0].pageEnd, 14);
      assert.equal(reoffJson.citationsUpdated, 1);
      assert.equal(reoffJson.citationsVerified, 1);
      assert.equal(llmCallCount, 0);
      assert.equal(ctx.billing.ensureBalanceRow(userId).balanceMicros, balBefore);

      const updatedQ = ctx.db
        .prepare('SELECT citation_json FROM questions WHERE id = ?')
        .get('q-ro-1') as { citation_json: string };
      const parsedCit = JSON.parse(updatedQ.citation_json) as { pageNum: number; verified: boolean; bbox?: number[] };
      assert.equal(parsedCit.pageNum, 6);
      assert.equal(parsedCit.verified, true);
      assert.ok(Array.isArray(parsedCit.bbox) && parsedCit.bbox.length === 4);
    } finally {
      server.close();
      ctx.close();
    }
  });

  it('prefers true chapter opener page (offset +2) over running-header continuation page (offset +3)', () => {
    const pageTexts = [
      'Cover',
      'Copyright & Contents\nChapter 1: Brain Evolution ... 1\nChapter 2: Neural Plasticity ... 4',
      // True Chapter 1 opener at PDF p.3 (printed 1 -> offset +2): short opener
      'Chapter 1: Brain Evolution\nHow nervous systems evolved.',
      // Running header + dense keyword body on PDF p.4 (offset +3)
      'Chapter 1: Brain Evolution\nThe evolution of the brain involved neural tubes, forebrain growth, and cortical folding. Brain evolution shapes perception and behavior.',
      'More Chapter 1 body content.',
      // True Chapter 2 opener at PDF p.6 (printed 4 -> offset +2): short opener
      'Chapter 2: Neural Plasticity\nHow synapses adapt over time.',
      // Running header + dense keyword body on PDF p.7 (offset +3)
      'Chapter 2: Neural Plasticity\nNeural plasticity enables learning through synaptic remodeling. Long-term potentiation illustrates neural plasticity across life.',
      'More Chapter 2 body content.',
    ];

    const res = verifyOffsetFromContent(
      [
        { title: 'Chapter 1: Brain Evolution', printedPage: 1 },
        { title: 'Chapter 2: Neural Plasticity', printedPage: 4 },
      ],
      pageTexts,
      2
    );
    assert.equal(res.offset, 2);
    assert.equal(res.confidence, 'high');
    assert.equal(res.matchedEntries.length, 2);
  });

  it('computes itemized token-based credit quotes that scale monotonically and zero out disabled types', () => {
    const baseCfg = {
      includeMcq: true,
      mcqCount: 50,
      includeFrq: true,
      frqCount: 10,
      includeCards: true,
      cardCount: 12,
    };
    const qBase = computeItemizedQuoteCredits({ pageCount: 30, chapterCount: 2, config: baseCfg });
    assert.ok(qBase.creditsRequired > 0);
    assert.ok(qBase.pagesCredits > 0);
    assert.ok(qBase.mcqCredits > 0);
    assert.ok(qBase.frqCredits > 0);
    assert.ok(qBase.cardCredits > 0);
    assert.equal(qBase.totalMcqs, 100);
    assert.equal(qBase.totalFrqs, 20);
    assert.equal(qBase.totalCards, 24);

    // Increasing pages increases cost
    const qMorePages = computeItemizedQuoteCredits({ pageCount: 80, chapterCount: 2, config: baseCfg });
    assert.ok(qMorePages.pagesCredits > qBase.pagesCredits);
    assert.ok(qMorePages.creditsRequired > qBase.creditsRequired);

    // Increasing MCQ count increases cost
    const qMoreMcqs = computeItemizedQuoteCredits({
      pageCount: 30,
      chapterCount: 2,
      config: { ...baseCfg, mcqCount: 150 },
    });
    assert.ok(qMoreMcqs.mcqCredits > qBase.mcqCredits);
    assert.ok(qMoreMcqs.creditsRequired > qBase.creditsRequired);

    // Disabling MCQs zeroes out mcqCredits
    const qNoMcq = computeItemizedQuoteCredits({
      pageCount: 30,
      chapterCount: 2,
      config: { ...baseCfg, includeMcq: false },
    });
    assert.equal(qNoMcq.mcqCredits, 0);
    assert.equal(qNoMcq.totalMcqs, 0);
    assert.ok(qNoMcq.creditsRequired < qBase.creditsRequired);

    // Disabling all types yields 0 credits
    const qNone = computeItemizedQuoteCredits({
      pageCount: 30,
      chapterCount: 2,
      config: { ...baseCfg, includeMcq: false, includeFrq: false, includeCards: false },
    });
    assert.equal(qNone.creditsRequired, 0);
  });

  it('saves, resumes, and deletes draft uploads cleanly across Steps 2 and 3', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'osmosis-draft-'));
    tempDirs.push(tmpDir);
    const ctx = createOsmosisServer({ dataDir: tmpDir, startWorker: false });
    const server = ctx.app.listen(0);
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const regRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'draft@example.com', password: 'password123', displayName: 'Draft' }),
      });
      const { token } = (await regRes.json()) as { token: string };
      const wsId = 'ws-draft-1';
      await fetch(`${baseUrl}/api/v1/sync/workspace/${wsId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: wsId, name: 'Draft WS', settings: {}, questions: [], cards: [], sessions: [], checkpoints: [] }),
      });

      const pdf = await PDFDocument.create();
      const p1 = pdf.addPage([612, 792]);
      p1.drawText('Chapter 1: Intro', { x: 50, y: 700, size: 12 });
      const pdfBytes = Buffer.from(await pdf.save());

      // Step 1: Upload creates quoted draft with tocConfirmed=false
      const quoteRes = await fetch(`${baseUrl}/api/v1/ingest/quote?workspaceId=${wsId}&title=Draft%20Book`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/pdf', Authorization: `Bearer ${token}` },
        body: pdfBytes,
      });
      assert.equal(quoteRes.status, 201);
      const quote = (await quoteRes.json()) as { documentId: string; tocConfirmed: boolean };
      assert.equal(quote.tocConfirmed, false);

      // Step 2: Confirming chapters sets tocConfirmed=true
      const tocRes = await fetch(`${baseUrl}/api/v1/ingest/documents/${quote.documentId}/toc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          entries: [{ title: 'Chapter 1: Intro', tocStart: 1, included: true }],
          pageOffset: 0,
        }),
      });
      assert.equal(tocRes.status, 200);
      const tocJson = (await tocRes.json()) as { tocConfirmed: boolean };
      assert.equal(tocJson.tocConfirmed, true);

      // Step 3: Save custom generation config
      const cfgRes = await fetch(`${baseUrl}/api/v1/ingest/documents/${quote.documentId}/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          generationConfig: {
            includeMcq: true,
            mcqCount: 120,
            includeFrq: false,
            frqCount: 15,
            includeCards: true,
            cardCount: 22,
          },
        }),
      });
      assert.equal(cfgRes.status, 200);

      // Resuming lists draft at Step 3 with saved config intact
      const listRes = await fetch(`${baseUrl}/api/v1/ingest/documents`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const listJson = (await listRes.json()) as {
        documents: Array<{
          id: string;
          tocConfirmed: boolean;
          generationConfig: { includeMcq: boolean; mcqCount: number; includeFrq: boolean; cardCount: number };
        }>;
      };
      const saved = listJson.documents.find((d) => d.id === quote.documentId);
      assert.ok(saved);
      assert.equal(saved.tocConfirmed, true);
      assert.equal(saved.generationConfig.mcqCount, 120);
      assert.equal(saved.generationConfig.includeFrq, false);
      assert.equal(saved.generationConfig.cardCount, 22);

      // Deleting draft removes it cleanly
      const delRes = await fetch(`${baseUrl}/api/v1/ingest/documents/${quote.documentId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(delRes.status, 200);

      const listAfter = await fetch(`${baseUrl}/api/v1/ingest/documents`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const afterJson = (await listAfter.json()) as { documents: Array<{ id: string }> };
      assert.equal(afterJson.documents.some((d) => d.id === quote.documentId), false);
    } finally {
      server.close();
      ctx.close();
    }
  });

  it('skips MCQ and foil stages when includeMcq is false and completes with FRQs and Cards', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'osmosis-custom-cfg-'));
    tempDirs.push(tmpDir);
    const calledStages: string[] = [];
    const fakeLlmCaller: PipelineLlmCaller = async ({ telemetry }) => {
      calledStages.push(telemetry.stage);
      const base: Omit<LlmCallResult, 'text' | 'finishReason'> = {
        promptTokens: 50,
        completionTokens: 40,
        reasoningTokens: 0,
        imageCount: 0,
        estimatedCostUsd: 0.001,
        latencyMs: 5,
        httpStatus: 200,
        provider: 'openrouter',
        modelId: 'test-model',
      };
      if (telemetry.stage === 'topic_lock') {
        return { ...base, finishReason: 'stop', text: '{"topic":"Synaptic Signaling"}' };
      }
      if (telemetry.stage === 'pass1_cards') {
        return {
          ...base,
          finishReason: 'stop',
          text: '{"topic":"Synaptic Signaling","point":"Action potential threshold","bullets":["Voltage-gated Na+ channels open","All-or-nothing depolarization spike"]}',
        };
      }
      if (telemetry.stage === 'pass1_frq') {
        return {
          ...base,
          finishReason: 'stop',
          text: '{"topic":"Synaptic Signaling","prompt":"Why is an action potential described as all-or-nothing?","sample_answer":"Once threshold is crossed, voltage-gated Na+ channels open fully producing the same spike amplitude.","rubric":[{"label":"Explains threshold crossing","weight":1}],"ref":"Action potentials are all or nothing","page_hint":1}',
        };
      }
      return { ...base, finishReason: 'stop', text: '' };
    };

    const ctx = createOsmosisServer({
      dataDir: tmpDir,
      startWorker: false,
      geminiAdapters: { llmCaller: fakeLlmCaller },
    });
    const server = ctx.app.listen(0);
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    const prevBypass = process.env.INGEST_BYPASS_PHRASE;
    process.env.INGEST_BYPASS_PHRASE = 'cfg-phrase';

    try {
      const regRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'custom@example.com', password: 'password123', displayName: 'Custom' }),
      });
      const { token } = (await regRes.json()) as { token: string };
      const wsId = 'ws-custom-1';
      await fetch(`${baseUrl}/api/v1/sync/workspace/${wsId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: wsId, name: 'Custom WS', settings: {}, questions: [], cards: [], sessions: [], checkpoints: [] }),
      });

      const pdf = await PDFDocument.create();
      const page1 = pdf.addPage([612, 792]);
      page1.drawText('Action potentials are all or nothing electrical spikes.', { x: 50, y: 700, size: 11 });
      const pdfBytes = Buffer.from(await pdf.save());

      const quoteRes = await fetch(`${baseUrl}/api/v1/ingest/quote?workspaceId=${wsId}&title=Neuro`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/pdf', Authorization: `Bearer ${token}` },
        body: pdfBytes,
      });
      const quote = (await quoteRes.json()) as { documentId: string };

      const startRes = await fetch(`${baseUrl}/api/v1/ingest/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          documentId: quote.documentId,
          bypassPhrase: 'cfg-phrase',
          generationConfig: {
            includeMcq: false,
            mcqCount: 100,
            includeFrq: true,
            frqCount: 4,
            includeCards: true,
            cardCount: 5,
          },
        }),
      });
      assert.equal(startRes.status, 202);

      const jobRow = ctx.db
        .prepare('SELECT * FROM ingestion_jobs WHERE document_id = ? LIMIT 1')
        .get(quote.documentId) as Record<string, unknown>;
      await ctx.ingestWorker.runJob(jobRow);

      assert.equal(calledStages.includes('pass1_qa'), false);
      assert.equal(calledStages.includes('pass2_foils'), false);
      assert.ok(calledStages.includes('pass1_cards'));
      assert.ok(calledStages.includes('pass1_frq'));

      const done = ctx.db
        .prepare('SELECT stage, questions_created, cards_created, frqs_created FROM ingestion_jobs WHERE id = ?')
        .get(String(jobRow.id)) as {
        stage: string;
        questions_created: number;
        cards_created: number;
        frqs_created: number;
      };
      assert.equal(done.stage, 'done');
      assert.equal(done.questions_created, 0);
      assert.equal(done.cards_created, 1);
      assert.equal(done.frqs_created, 1);
    } finally {
      if (prevBypass === undefined) delete process.env.INGEST_BYPASS_PHRASE;
      else process.env.INGEST_BYPASS_PHRASE = prevBypass;
      server.close();
      ctx.close();
    }
  });

  it('calibrates default token pricing so an 800-page textbook is billed near $3.00 (300 credits)', () => {
    const q = computeItemizedQuoteCredits({
      pageCount: 800,
      chapterCount: 25,
      config: {
        includeMcq: true,
        mcqCount: 100,
        includeFrq: true,
        frqCount: 10,
        includeCards: true,
        cardCount: 15,
      },
    });
    assert.ok(q.creditsRequired >= 250 && q.creditsRequired <= 360, `Expected ~300 credits, got ${q.creditsRequired}`);
    assert.ok(q.billedUsd >= 2.5 && q.billedUsd <= 3.6, `Expected ~$3.00, got $${q.billedUsd}`);
  });

  it('maps printed book pages to 2-up PDF sheets for both left and right anchors', () => {
    // Anchor: PDF sheet 5 shows printed page 1 on the left (pages 1–2 on sheet 5, 3–4 on sheet 6, 5–6 on sheet 7)
    const leftLayout = {
      pagesPerSheet: 2 as const,
      anchorPdfPage: 5,
      anchorPrintedPage: 1,
      anchorSide: 'left' as const,
    };
    assert.equal(computePdfSheetFromBookPage(1, 0, leftLayout), 5);
    assert.equal(computePdfSheetFromBookPage(2, 0, leftLayout), 5);
    assert.equal(computePdfSheetFromBookPage(3, 0, leftLayout), 6);
    assert.equal(computePdfSheetFromBookPage(4, 0, leftLayout), 6);
    assert.equal(computePdfSheetFromBookPage(10, 0, leftLayout), 9);

    const spans = buildConfirmedChapterSpans(
      [
        { title: 'Chapter 1', tocStart: 1, included: true },
        { title: 'Chapter 2', tocStart: 5, included: true },
      ],
      0,
      20,
      leftLayout
    );
    assert.equal(spans[0].pageStart, 5);
    assert.equal(spans[0].pageEnd, 6);
    assert.equal(spans[1].pageStart, 7);
    assert.equal(spans[1].pageEnd, 20);

    // Anchor: PDF sheet 5 shows printed page 1 on the RIGHT (so sheet 5 is [0,1], sheet 6 is [2,3], sheet 7 is [4,5])
    const rightLayout = {
      pagesPerSheet: 2 as const,
      anchorPdfPage: 5,
      anchorPrintedPage: 1,
      anchorSide: 'right' as const,
    };
    assert.equal(computePdfSheetFromBookPage(1, 0, rightLayout), 5);
    assert.equal(computePdfSheetFromBookPage(2, 0, rightLayout), 6);
    assert.equal(computePdfSheetFromBookPage(3, 0, rightLayout), 6);
    assert.equal(computePdfSheetFromBookPage(4, 0, rightLayout), 7);
  });

  it('tops up short MCQ/card batches and retries missing foils to hit exact target counts', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'osmosis-pipe-topup-'));
    tempDirs.push(tmpDir);
    const seenBatches: Array<{ stage: string; batchIdx: string }> = [];

    const fakeLlmCaller: PipelineLlmCaller = async ({ request, telemetry }) => {
      seenBatches.push({ stage: telemetry.stage, batchIdx: telemetry.batchIdx || '' });
      const base: Omit<LlmCallResult, 'text' | 'finishReason'> = {
        promptTokens: 60,
        completionTokens: 40,
        reasoningTokens: 0,
        imageCount: 0,
        estimatedCostUsd: 0.0004,
        latencyMs: 3,
        httpStatus: 200,
        provider: 'openrouter',
        modelId: request.model,
      };
      if (telemetry.stage === 'topic_lock') {
        return { ...base, finishReason: 'stop', text: '{"topic":"Neurobiology"}' };
      }
      if (telemetry.stage === 'pass1_qa') {
        if ((telemetry.batchIdx || '').startsWith('qa-topup-')) {
          return {
            ...base,
            finishReason: 'stop',
            text: [
              '{"id":"t1","topic":"Neurobiology","q":"Which ion drives repolarization?","a":"Potassium","why":"K+ efflux restores resting potential.","ref":"Potassium exits","page_hint":1}',
              '{"id":"t2","topic":"Neurobiology","q":"What insulates axons?","a":"Myelin","why":"Myelin speeds saltatory conduction.","ref":"Myelin sheath","page_hint":1}',
            ].join('\n'),
          };
        }
        // Intentionally under-deliver only 3 of 5 requested MCQs on initial pass
        return {
          ...base,
          finishReason: 'stop',
          text: [
            '{"id":"q1","topic":"Neurobiology","q":"Which ion triggers depolarization?","a":"Sodium","why":"Na+ influx depolarizes the membrane.","ref":"Sodium influx","page_hint":1}',
            '{"id":"q2","topic":"Neurobiology","q":"Where are neurotransmitters stored?","a":"Synaptic vesicles","why":"Vesicles fuse at the axon terminal.","ref":"Synaptic vesicles","page_hint":1}',
            '{"id":"q3","topic":"Neurobiology","q":"What is the gap between neurons?","a":"Synaptic cleft","why":"Neurotransmitters diffuse across the cleft.","ref":"Synaptic cleft","page_hint":1}',
          ].join('\n'),
        };
      }
      if (telemetry.stage === 'pass1_cards') {
        if ((telemetry.batchIdx || '').startsWith('card-topup-')) {
          return {
            ...base,
            finishReason: 'stop',
            text: '{"topic":"Neurobiology","point":"Myelin increases conduction velocity via nodes of Ranvier."}',
          };
        }
        // Intentionally under-deliver 2 of 3 requested cards
        return {
          ...base,
          finishReason: 'stop',
          text: [
            '{"topic":"Neurobiology","point":"Sodium influx drives the rising phase of the action potential."}',
            '{"topic":"Neurobiology","point":"Potassium efflux repolarizes the neuronal membrane."}',
          ].join('\n'),
        };
      }
      if (telemetry.stage === 'pass2_foils') {
        if ((telemetry.batchIdx || '').startsWith('f-retry-')) {
          return {
            ...base,
            finishReason: 'stop',
            text: '{"id":"q3","distractors":["Axon hillock","Soma","Dendrite spine"]}',
          };
        }
        // Intentionally omit q3 from initial foil pass to force foil retry loop
        return {
          ...base,
          finishReason: 'stop',
          text: [
            '{"id":"q1","distractors":["Calcium","Chloride","Magnesium"]}',
            '{"id":"q2","distractors":["Nucleolus","Ribosomes","Peroxisomes"]}',
            '{"id":"t1","distractors":["Sodium","Chloride","Calcium"]}',
            '{"id":"t2","distractors":["Collagen","Keratin","Elastin"]}',
          ].join('\n'),
        };
      }
      return { ...base, finishReason: 'stop', text: '' };
    };

    const ctx = createOsmosisServer({
      dataDir: tmpDir,
      startWorker: false,
      geminiAdapters: { llmCaller: fakeLlmCaller },
    });
    const server = ctx.app.listen(0);
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const regRes = await fetch(`${baseUrl}/api/v1/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'topup@example.com', password: 'password123', displayName: 'Topup' }),
      });
      const regJson = (await regRes.json()) as { token: string; user: { id: string } };
      const token = regJson.token;
      const wsId = 'ws-topup-1';
      await fetch(`${baseUrl}/api/v1/sync/workspace/${wsId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: wsId, name: 'Topup WS', settings: {}, questions: [], cards: [], sessions: [], checkpoints: [] }),
      });

      const pdf = await PDFDocument.create();
      pdf.addPage([612, 792]).drawText('Sodium influx Potassium exits Myelin sheath Synaptic vesicles Synaptic cleft', { x: 40, y: 700, size: 11 });
      const pdfBytes = Buffer.from(await pdf.save());

      const quoteRes = await fetch(`${baseUrl}/api/v1/ingest/quote?workspaceId=${wsId}&title=Neuro`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/pdf', Authorization: `Bearer ${token}` },
        body: pdfBytes,
      });
      assert.equal(quoteRes.status, 201);
      const quote = (await quoteRes.json()) as { documentId: string };

      // Verify onboarding single-chapter flow can use free signup credits without a bypass phrase
      const balanceBefore = ctx.billing.ensureBalanceRow(regJson.user.id).balanceMicros;
      const startRes = await fetch(`${baseUrl}/api/v1/ingest/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          documentId: quote.documentId,
          onlyChapter1: true,
          useFreeCredits: true,
          generationConfig: {
            includeMcq: true,
            mcqCount: 5,
            includeFrq: false,
            frqCount: 0,
            includeCards: true,
            cardCount: 3,
          },
        }),
      });
      assert.equal(startRes.status, 202);
      const startJson = (await startRes.json()) as { creditsReserved: number; creditsBypassed: boolean };
      assert.equal(startJson.creditsBypassed, false);
      assert.ok(startJson.creditsReserved >= 1);
      assert.ok(ctx.billing.ensureBalanceRow(regJson.user.id).balanceMicros < balanceBefore);

      const jobRow = ctx.db
        .prepare('SELECT * FROM ingestion_jobs WHERE document_id = ? LIMIT 1')
        .get(quote.documentId) as Record<string, unknown>;
      await ctx.ingestWorker.runJob(jobRow);

      assert.ok(seenBatches.some((b) => b.stage === 'pass1_qa' && b.batchIdx.startsWith('qa-topup-')), 'Should trigger QA top-up');
      assert.ok(seenBatches.some((b) => b.stage === 'pass1_cards' && b.batchIdx.startsWith('card-topup-')), 'Should trigger card top-up');
      assert.ok(seenBatches.some((b) => b.stage === 'pass2_foils' && b.batchIdx.startsWith('f-retry-')), 'Should retry dropped foil item');

      const done = ctx.db
        .prepare('SELECT stage, questions_created, cards_created FROM ingestion_jobs WHERE id = ?')
        .get(String(jobRow.id)) as { stage: string; questions_created: number; cards_created: number };
      assert.equal(done.stage, 'done');
      assert.equal(done.questions_created, 5, 'Must deliver exact 5 MCQs after top-up and foil retry');
      assert.equal(done.cards_created, 3, 'Must deliver exact 3 cards after top-up');
    } finally {
      server.close();
      ctx.close();
    }
  });
});
