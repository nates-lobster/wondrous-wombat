import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { createOsmosisServer } from '../server/app';
import {
  buildOpenRouterReasoningPayload,
  computeWholeBookQuoteCredits,
  getPipelineConfig,
  mapGeminiThinkingLevel,
  parseJsonlLines,
  type LlmCallResult,
} from '../server/llmProvider';
import {
  buildChapterSpansFromStarts,
  buildManualTocChapters,
  renderChapterPagesFromPdf,
  verifyCitationRef,
  type PageWordIndex,
} from '../server/pdfEngine';
import {
  assembleShuffledMcqOptions,
  buildDeterministicConceptId,
  snapTopicToManifest,
  type PipelineLlmCaller,
} from '../server/ingestWorker';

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
        assert.equal(ctx.billing.ensureBalanceRow(regJson.user.id).balanceMicros, 500 * 100);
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
      const initialMicros = 500 * 100;
      ctx.billing.grantCredits({
        userId: regJson.user.id,
        deltaMicros: initialMicros,
        reason: 'admin_adjust',
        idempotencyKey: 'seed-credits-refund',
      });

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
});
