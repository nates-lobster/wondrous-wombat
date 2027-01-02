import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createOsmosisServer } from '../server/app';
import { LocalDiskObjectStore } from '../server/objectStore';
import { migrateFeedbackBase64ToAssets } from '../server/schema';
import { MICROS_PER_CREDIT, TRIAL_PAGE_CAP } from '../server/billing';
import { PDFDocument } from 'pdf-lib';

interface JsonResponse {
  status: number;
  headers: Headers;
  body: Record<string, unknown>;
}

async function reqJson(
  baseUrl: string,
  urlPath: string,
  opts: {
    method?: string;
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
): Promise<JsonResponse> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'Osmosis',
    ...(opts.headers || {}),
  };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.token) headers['Authorization'] = `Bearer ${opts.token}`;
  const res = await fetch(`${baseUrl}${urlPath}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, headers: res.headers, body };
}

describe('Osmosis API, Storage, Billing & Ingestion Integration', () => {
  let tempDir = '';
  let server: http.Server;
  let baseUrl = '';
  let ctx: ReturnType<typeof createOsmosisServer>;
  let sentMail: Array<{ to: string; subject: string; text: string }> = [];

  before(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'osmosis-test-'));
    sentMail = [];

    ctx = createOsmosisServer({
      dataDir: tempDir,
      startWorker: false,
      adminEmails: ['admin@example.com'],
      mailer: {
        configured: true,
        async send(msg) {
          sentMail.push({ to: msg.to, subject: msg.subject, text: msg.text });
          return { sent: true };
        },
      },
      geminiAdapters: {
        async runStructured(_g, params) {
          if (params.systemInstruction?.includes('concepts')) {
            return { concepts: [{ id: 'ch1:mito', topic: 'Mitochondria', importance: 'core' }] } as never;
          }
          if (params.systemInstruction?.includes('verifiable study claims')) {
            return {
              claims: [{ id: 'cl1', conceptId: 'ch1:mito', text: 'ATP synthase uses proton motive force.', pageNum: 1 }],
            } as never;
          }
          return {
            gists: [{ topic: 'Mitochondria', bullets: ['ETC pumps protons', 'ATP synthase makes ATP'], pageNum: 1 }],
            questions: [
              {
                topic: 'Mitochondria',
                conceptId: 'ch1:mito',
                question: 'What powers ATP synthase?',
                options: ['Proton gradient', 'Glucose hydrolysis', 'Direct sunlight', 'Sodium pump'],
                answer: 0,
                explanation: 'Chemiosmotic coupling.',
                pageNum: 1,
              },
            ],
            frqs: [
              {
                topic: 'Mitochondria',
                conceptId: 'ch1:mito',
                prompt: 'Explain oxidative phosphorylation.',
                sampleAnswer: 'Electrons flow through ETC...',
                rubricClaims: [{ label: 'Mentions proton gradient', weight: 1 }],
                pageNum: 1,
              },
            ],
          } as never;
        },
        async runDecisions() {
          return {
            grounded: { noul: 0.95, confidence: 0.9 },
            no_giveaway: { noul: 0.9, confidence: 0.85 },
          };
        },
      },
    });

    server = http.createServer(ctx.app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    ctx.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('rejects path traversal in LocalDiskObjectStore', async () => {
    const store = new LocalDiskObjectStore(path.join(tempDir, 'obj-test'));
    await assert.rejects(() => store.getBuffer('../etc/passwd'));
    await assert.rejects(() => store.getBuffer('pdfs/../../secret.pdf'));
    const stored = await store.put('crops', 'png', Buffer.from('fake-png-data'));
    assert.equal(store.exists(stored.objectKey), true);
    const read = await store.getBuffer(stored.objectKey);
    assert.equal(read.toString(), 'fake-png-data');
  });

  it('supports auth register/login/logout, CSRF origin guard & admin RBAC', async () => {
    // CSRF origin mismatch rejected
    const badOrigin = await reqJson(baseUrl, '/api/v1/auth/register', {
      method: 'POST',
      headers: { Origin: 'https://evil.example' },
      body: { email: 'evil@example.com', password: 'password123' },
    });
    assert.equal(badOrigin.status, 403);

    const regUser = await reqJson(baseUrl, '/api/v1/auth/register', {
      method: 'POST',
      body: { email: 'student@example.com', password: 'password123', displayName: 'Student' },
    });
    assert.equal(regUser.status, 201);
    const userToken = String(regUser.body.token);

    // Non-admin blocked from admin feedback inbox
    const denied = await reqJson(baseUrl, '/api/v1/admin/feedback', { token: userToken });
    assert.equal(denied.status, 403);

    // Admin allowed
    const regAdmin = await reqJson(baseUrl, '/api/v1/auth/register', {
      method: 'POST',
      body: { email: 'admin@example.com', password: 'password123', displayName: 'Admin' },
    });
    assert.equal(regAdmin.status, 201);
    const adminToken = String(regAdmin.body.token);
    const allowed = await reqJson(baseUrl, '/api/v1/admin/feedback', { token: adminToken });
    assert.equal(allowed.status, 200);

    // Login & logout
    const login = await reqJson(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'student@example.com', password: 'password123' },
    });
    assert.equal(login.status, 200);
    const logout = await reqJson(baseUrl, '/api/v1/auth/logout', { method: 'POST', token: String(login.body.token) });
    assert.equal(logout.status, 200);
    const afterLogout = await reqJson(baseUrl, '/api/v1/auth/me', { token: String(login.body.token) });
    assert.equal(afterLogout.body.user, null);
  });

  it('handles password reset single-use tokens cleanly', async () => {
    await reqJson(baseUrl, '/api/v1/auth/request-reset', {
      method: 'POST',
      body: { email: 'student@example.com' },
    });
    const resetMail = sentMail.find((m) => m.to === 'student@example.com' && m.text.includes('reset-password'));
    assert.ok(resetMail, 'Expected reset email to be sent');
    const tokenMatch = resetMail.text.match(/#\/reset-password\/([A-Za-z0-9_-]+)/) || resetMail.text.match(/token=([A-Za-z0-9_-]+)/);
    const token = tokenMatch?.[1];
    assert.ok(token, `Expected token in reset email body: ${resetMail.text}`);

    const first = await reqJson(baseUrl, '/api/v1/auth/confirm-reset', {
      method: 'POST',
      body: { token, newPassword: 'newpassword456' },
    });
    assert.equal(first.status, 200);

    // Reusing token must fail
    const second = await reqJson(baseUrl, '/api/v1/auth/confirm-reset', {
      method: 'POST',
      body: { token, newPassword: 'anotherpassword789' },
    });
    assert.equal(second.status, 400);
  });

  it('handles password reset 6-digit OTP code cleanly', async () => {
    await reqJson(baseUrl, '/api/v1/auth/request-reset', {
      method: 'POST',
      body: { email: 'student@example.com' },
    });
    const resetMail = sentMail
      .filter((m) => m.to === 'student@example.com' && m.subject.includes('password reset code'))
      .pop();
    assert.ok(resetMail, 'Expected reset email to be sent');
    const codeMatch = resetMail.subject.match(/code:\s*(\d{6})/);
    assert.ok(codeMatch, 'Expected 6-digit code in email subject');
    const code = codeMatch[1];

    const badCode = await reqJson(baseUrl, '/api/v1/auth/confirm-reset', {
      method: 'POST',
      body: { email: 'student@example.com', code: '000000', newPassword: 'resetpassword123' },
    });
    assert.equal(badCode.status, 400);

    const validReset = await reqJson(baseUrl, '/api/v1/auth/confirm-reset', {
      method: 'POST',
      body: { email: 'student@example.com', code, newPassword: 'newpassword456' },
    });
    assert.equal(validReset.status, 200);

    const reuse = await reqJson(baseUrl, '/api/v1/auth/confirm-reset', {
      method: 'POST',
      body: { email: 'student@example.com', code, newPassword: 'anotherpassword789' },
    });
    assert.equal(reuse.status, 400);

    const login = await reqJson(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'student@example.com', password: 'newpassword456' },
    });
    assert.equal(login.status, 200);
  });

  it('migrates legacy inline base64 feedback screenshots to ObjectStore idempotently', async () => {
    const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const fbId = `fb-legacy-${crypto.randomUUID()}`;
    ctx.db
      .prepare(
        `INSERT INTO beta_feedback (id, email, category, message, screenshot_data_url, context_json, created_at_utc)
         VALUES (?, 'legacy@example.com', 'bug', 'Legacy screenshot', ?, '{}', ?)`
      )
      .run(fbId, `data:image/png;base64,${pngBase64}`, new Date().toISOString());

    const first = await migrateFeedbackBase64ToAssets(ctx.db, ctx.objectStore);
    assert.equal(first, 1);
    const second = await migrateFeedbackBase64ToAssets(ctx.db, ctx.objectStore);
    assert.equal(second, 0);

    const row = ctx.db
      .prepare('SELECT asset_id, screenshot_data_url FROM beta_feedback WHERE id = ?')
      .get(fbId) as { asset_id: string; screenshot_data_url: string | null };
    assert.ok(row.asset_id);
    assert.equal(row.screenshot_data_url, null);
  });

  it('enforces delta sync idempotency and keeps page_artifacts out of sync_changelog', async () => {
    const login = await reqJson(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'student@example.com', password: 'newpassword456' },
    });
    const token = String(login.body.token);

    const wsId = `ws-${Date.now()}`;
    await reqJson(baseUrl, `/api/v1/sync/workspace/${wsId}`, {
      method: 'PUT',
      token,
      body: { id: wsId, name: 'Sync Test', settings: {}, questions: [], cards: [], sessions: [], checkpoints: [] },
    });

    const mutation = {
      mutationId: `mut-idem-${Date.now()}`,
      workspaceId: wsId,
      entityType: 'topic_meta',
      entityId: 'Ch1',
      op: 'upsert',
      payload: { scopeKey: 'Ch1', scopeLevel: 'chapter', importance: 'core', updatedAt: new Date().toISOString() },
      updatedAt: new Date().toISOString(),
    };
    const p1 = await reqJson(baseUrl, '/api/v1/sync/push', { method: 'POST', token, body: { changes: [mutation] } });
    assert.equal(p1.status, 200);
    assert.equal((p1.body.applied as string[]).length, 1);

    const p2 = await reqJson(baseUrl, '/api/v1/sync/push', { method: 'POST', token, body: { changes: [mutation] } });
    assert.equal((p2.body.skipped as string[]).length, 1);

    const pull = await reqJson(baseUrl, '/api/v1/sync/pull?since=0', { token });
    assert.equal(pull.status, 200);
    const entities = (pull.body.changes as Array<{ entityType: string }>).map((c) => c.entityType);
    assert.ok(!entities.includes('page_artifact'));
  });

  it('strips private PDF refs on share snapshots and revokes figure crop grants (410)', async () => {
    const login = await reqJson(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'student@example.com', password: 'newpassword456' },
    });
    const token = String(login.body.token);
    const userRow = ctx.db.prepare('SELECT id FROM users WHERE email = ?').get('student@example.com') as { id: string };

    const cropMeta = await ctx.objectStore.put('crops', 'png', Buffer.from('crop-bytes'));
    const cropAssetId = `ast-${crypto.randomUUID()}`;
    ctx.db
      .prepare(
        `INSERT INTO assets (id, owner_user_id, kind, storage_backend, object_key, mime_type, byte_size, sha256, created_at_utc)
         VALUES (?, ?, 'figure_crop', 'local', ?, 'image/png', ?, ?, ?)`
      )
      .run(cropAssetId, userRow.id, cropMeta.objectKey, cropMeta.byteSize, cropMeta.sha256, new Date().toISOString());

    const created = await reqJson(baseUrl, '/api/v1/shares', {
      method: 'POST',
      token,
      body: {
        title: 'Shared Bio',
        description: 'With crop',
        includeFigureCrops: true,
        questions: [
          {
            id: 'q-share-1',
            chapter: 'Ch1',
            topic: 'Cells',
            question: 'Sample?',
            options: ['A', 'B'],
            answer: 0,
            explanation: 'Because A.',
            citation: { documentId: 'private-doc-id', pageNum: 12, figureId: 'Fig 1.2', assetId: cropAssetId },
          },
        ],
        cards: [],
      },
    });
    assert.equal(created.status, 201);
    const shareToken = String((created.body.share as { token: string }).token);

    // Private documentId must be stripped
    const snap = await reqJson(baseUrl, `/api/v1/shares/${shareToken}`);
    assert.equal(snap.status, 200);
    const qCite = ((snap.body.snapshot as { questions: Array<{ citation?: Record<string, unknown> }> }).questions[0])
      .citation;
    assert.equal(qCite?.documentId, undefined);
    assert.equal(qCite?.pageNum, 12);

    // Public crop accessible while share active
    const assetOk = await fetch(`${baseUrl}/api/v1/assets/${cropAssetId}?shareToken=${shareToken}`);
    assert.equal(assetOk.status, 200);

    // Revoking share must return 410 for both snapshot and crop grant
    const rev = await reqJson(baseUrl, `/api/v1/shares/${shareToken}`, { method: 'DELETE', token });
    assert.equal(rev.status, 200);

    const snapGone = await reqJson(baseUrl, `/api/v1/shares/${shareToken}`);
    assert.equal(snapGone.status, 410);
    const assetGone = await fetch(`${baseUrl}/api/v1/assets/${cropAssetId}?shareToken=${shareToken}`);
    assert.equal(assetGone.status, 410);
  });

  it('guarantees atomic credits, webhook idempotency, partial refunds & trial caps', async () => {
    const userId = 'u-billing-test';
    ctx.db
      .prepare(
        `INSERT INTO users (id, email, password_hash, display_name, theme_mode, accent_color, role, email_verified_at_utc, created_at_utc, updated_at_utc)
         VALUES (?, 'bill@example.com', 'x:y', 'Bill', 'dark', '#ff5757', 'user', ?, ?, ?)`
      )
      .run(userId, new Date().toISOString(), new Date().toISOString(), new Date().toISOString());

    // Duplicate Stripe webhook event grants credits exactly once
    const ev = {
      id: 'evt_test_idem_1',
      type: 'checkout.session.completed',
      data: { object: { metadata: { user_id: userId, pack_id: 'starter' } } },
    };
    const r1 = ctx.billing.processVerifiedStripeEvent(ev);
    const r2 = ctx.billing.processVerifiedStripeEvent(ev);
    assert.equal(r1.grantedMicros, 1000 * MICROS_PER_CREDIT);
    assert.equal(r2.duplicate, true);
    assert.equal(ctx.billing.ensureBalanceRow(userId).balanceMicros, 1000 * MICROS_PER_CREDIT);

    // Cannot overdraw credits
    assert.throws(() =>
      ctx.billing.reserveCredits({
        userId,
        costMicros: 2000 * MICROS_PER_CREDIT,
        reason: 'pdf_reserve',
        refType: 'job',
        refId: 'j-over',
        idempotencyKey: 'res-over',
      })
    );

    // Refund only unprocessed pages
    ctx.billing.reserveCredits({
      userId,
      costMicros: 100 * MICROS_PER_CREDIT,
      reason: 'pdf_reserve',
      refType: 'job',
      refId: 'j-part',
      idempotencyKey: 'res-part',
    });
    const ref = ctx.billing.refundUnprocessedPages({
      userId,
      jobId: 'j-part',
      creditsReserved: 100,
      creditsCommitted: 40,
    });
    assert.equal(ref.refundedCredits, 60);
    assert.equal(ctx.billing.ensureBalanceRow(userId).balanceMicros, 960 * MICROS_PER_CREDIT);

    // Free Chapter-1 trial caps pages to TRIAL_PAGE_CAP (<=30) and is single-use
    const trialRes = ctx.billing.redeemTrialForChapter1(
      userId,
      'bill@example.com',
      new Date().toISOString(),
      '198.51.100.12',
      90,
      'doc-90',
      true
    );
    assert.equal(trialRes.grantedPages, TRIAL_PAGE_CAP);
    assert.equal(trialRes.billablePages, 90 - TRIAL_PAGE_CAP);
    assert.throws(() =>
      ctx.billing.redeemTrialForChapter1(
        userId,
        'bill@example.com',
        new Date().toISOString(),
        '198.51.100.12',
        10,
        'doc-10',
        true
      )
    );
  });

  it('recovers stuck ingestion jobs and completes mocked chapter pipeline end-to-end', async () => {
    const login = await reqJson(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'student@example.com', password: 'newpassword456' },
    });
    const token = String(login.body.token);

    // Build a valid minimal PDF in memory
    const pdf = await PDFDocument.create();
    pdf.addPage([600, 800]);
    const pdfBytes = await pdf.save();

    const wsId = `ws-ingest-${Date.now()}`;
    await reqJson(baseUrl, `/api/v1/sync/workspace/${wsId}`, {
      method: 'PUT',
      token,
      body: { id: wsId, name: 'Ingest Test', settings: {}, questions: [], cards: [], sessions: [], checkpoints: [] },
    });

    const quote = await reqJson(baseUrl, '/api/v1/ingest/quote', {
      method: 'POST',
      token,
      body: {
        workspaceId: wsId,
        title: 'Mini Bio',
        pdfBase64: Buffer.from(pdfBytes).toString('base64'),
      },
    });
    assert.equal(quote.status, 201);
    const docId = String(quote.body.documentId);

    // Verify email first (required when SMTP/mailer is configured)
    const reqVerify = await reqJson(baseUrl, '/api/v1/auth/request-verification', { method: 'POST', token });
    assert.equal(reqVerify.status, 200);
    const verifyMail = [...sentMail].reverse().find((m) => m.to === 'student@example.com' && m.text.includes('verify-email'));
    assert.ok(verifyMail, 'Expected verification email');
    const verifyToken = verifyMail.text.match(/#\/verify-email\/([A-Za-z0-9_-]+)/)?.[1];
    assert.ok(verifyToken, 'Expected verify token in email body');
    const confirmed = await reqJson(baseUrl, '/api/v1/auth/confirm-verification', {
      method: 'POST',
      body: { token: verifyToken },
    });
    assert.equal(confirmed.status, 200);

    const prevTrialFlag = process.env.ENABLE_CH1_TRIAL;
    const prevBypassPhrase = process.env.INGEST_BYPASS_PHRASE;
    process.env.ENABLE_CH1_TRIAL = 'true';
    process.env.INGEST_BYPASS_PHRASE = 'test-phrase-api';
    const start = await reqJson(baseUrl, '/api/v1/ingest/start', {
      method: 'POST',
      token,
      body: { documentId: docId, useTrial: true, onlyChapter1: true, bypassPhrase: 'test-phrase-api' },
    });
    if (prevTrialFlag === undefined) delete process.env.ENABLE_CH1_TRIAL;
    else process.env.ENABLE_CH1_TRIAL = prevTrialFlag;
    if (prevBypassPhrase === undefined) delete process.env.INGEST_BYPASS_PHRASE;
    else process.env.INGEST_BYPASS_PHRASE = prevBypassPhrase;
    assert.equal(start.status, 202);

    // Simulate expired heartbeat crash before running
    ctx.db
      .prepare(`UPDATE ingestion_jobs SET stage = 'claims', heartbeat_at_utc = '2020-01-01T00:00:00Z' WHERE document_id = ?`)
      .run(docId);
    const recovered = ctx.ingestWorker.recoverStuckJobs();
    assert.equal(recovered, 1);

    const jobRow = ctx.db
      .prepare('SELECT * FROM ingestion_jobs WHERE document_id = ? LIMIT 1')
      .get(docId) as Record<string, unknown>;
    await ctx.ingestWorker.runJob(jobRow);

    const afterJob = ctx.db
      .prepare('SELECT stage, progress_pct FROM ingestion_jobs WHERE document_id = ? LIMIT 1')
      .get(docId) as { stage: string; progress_pct: number };
    assert.equal(afterJob.stage, 'done');
    assert.equal(afterJob.progress_pct, 100);

    const qs = ctx.db
      .prepare('SELECT COUNT(*) AS cnt FROM questions WHERE workspace_id = ?')
      .get(wsId) as { cnt: number };
    assert.ok(Number(qs.cnt) >= 1, `Expected >= 1 question inserted, got ${qs.cnt}`);
    const cards = ctx.db
      .prepare('SELECT COUNT(*) AS cnt FROM cards WHERE workspace_id = ?')
      .get(wsId) as { cnt: number };
    assert.ok(Number(cards.cnt) >= 1);
    const frqs = ctx.db
      .prepare('SELECT COUNT(*) AS cnt FROM frq_prompts WHERE workspace_id = ?')
      .get(wsId) as { cnt: number };
    assert.ok(Number(frqs.cnt) >= 1);
  });

  it('grants 50 signup credits + 50 verified .edu credits once and blocks duplicate .edu claims', async () => {
    const regA = await reqJson(baseUrl, '/api/v1/auth/register', {
      method: 'POST',
      body: { email: 'alice.trial@gmail.com', password: 'Password123!', displayName: 'Alice' },
    });
    assert.equal(regA.status, 201);
    const tokenA = String(regA.body.token);

    const packsA = await reqJson(baseUrl, '/api/v1/billing/packs', { token: tokenA });
    assert.equal(packsA.status, 200);
    assert.equal(packsA.body.balanceCredits, 50);
    assert.equal(packsA.body.signupBonusCredits, 50);
    assert.equal(packsA.body.eduBonusCredits, 50);
    assert.equal(packsA.body.mcqExplainCostCredits, 0.1);
    assert.equal(packsA.body.frqAiGradeCostCredits, 0.25);

    const packs = packsA.body.packs as Array<{ id: string; credits: number; priceUsd: number; badge?: string | null }>;
    assert.deepEqual(
      packs.map((p) => ({ id: p.id, priceUsd: p.priceUsd, credits: p.credits, badge: p.badge ?? null })),
      [
        { id: 'starter', priceUsd: 10, credits: 1000, badge: null },
        { id: 'standard', priceUsd: 20, credits: 2100, badge: '5% bonus' },
        { id: 'semester', priceUsd: 45, credits: 5000, badge: '10% off' },
      ]
    );

    // Request non-edu email fails
    const badEdu = await reqJson(baseUrl, '/api/v1/auth/request-edu-verification', {
      method: 'POST',
      token: tokenA,
      body: { eduEmail: 'alice@gmail.com' },
    });
    assert.equal(badEdu.status, 400);

    // Request valid .edu email succeeds and sends link
    const reqEdu = await reqJson(baseUrl, '/api/v1/auth/request-edu-verification', {
      method: 'POST',
      token: tokenA,
      body: { eduEmail: 'alice@stanford.edu' },
    });
    assert.equal(reqEdu.status, 200);
    const eduMail = [...sentMail].reverse().find((m) => m.to === 'alice@stanford.edu');
    assert.ok(eduMail, 'Expected .edu verification email');
    const eduToken = eduMail.text.match(/#\/verify-email\/([A-Za-z0-9_-]+)/)?.[1];
    assert.ok(eduToken, 'Expected token in .edu verification email');

    const confEdu = await reqJson(baseUrl, '/api/v1/auth/confirm-verification', {
      method: 'POST',
      body: { token: eduToken },
    });
    assert.equal(confEdu.status, 200);
    assert.equal(confEdu.body.eduBonusGranted, true);
    assert.equal(confEdu.body.creditsGranted, 50);

    const packsAfter = await reqJson(baseUrl, '/api/v1/billing/packs', { token: tokenA });
    assert.equal(packsAfter.body.balanceCredits, 100);
    assert.ok(packsAfter.body.eduEmailVerifiedAt);

    // Second account cannot claim the same .edu email
    const regB = await reqJson(baseUrl, '/api/v1/auth/register', {
      method: 'POST',
      body: { email: 'bob.trial@gmail.com', password: 'Password123!', displayName: 'Bob' },
    });
    assert.equal(regB.status, 201);
    const tokenB = String(regB.body.token);
    const dupEdu = await reqJson(baseUrl, '/api/v1/auth/request-edu-verification', {
      method: 'POST',
      token: tokenB,
      body: { eduEmail: 'alice@stanford.edu' },
    });
    assert.equal(dupEdu.status, 409);
  });

  it('bills OpenRouter decision FRQ grading (0.25 cr) and explainer MCQ (0.10 cr) with auto-refund on failure', async () => {
    const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'osmosis-or-test-'));
    const prevDecision = process.env.OPENROUTER_MODEL_DECISION;
    const prevExplainer = process.env.OPENROUTER_MODEL_EXPLAINER;
    process.env.OPENROUTER_MODEL_DECISION = 'test/decision-model';
    process.env.OPENROUTER_MODEL_EXPLAINER = 'test/explainer-model';

    let shouldFail = false;
    const seenModels: string[] = [];

    const isolated = createOsmosisServer({
      dataDir: isolatedDir,
      startWorker: false,
      geminiAdapters: {
        async runStructured() {
          throw new Error('unused');
        },
        async runDecisions() {
          throw new Error('should not fall back to gemini when llmCaller is configured');
        },
        async llmCaller(args) {
          seenModels.push(String(args.request?.model || ''));
          if (shouldFail) throw new Error('upstream 503');
          if (args.telemetry?.stage === 'frq_grade') {
            return {
              text: JSON.stringify({
                results: [{ claimId: 'c1', met: true, probability: 0.92, confidence: 0.88 }],
              }),
              finishReason: 'stop',
              promptTokens: 120,
              completionTokens: 40,
              reasoningTokens: 0,
              imageCount: 0,
              estimatedCostUsd: 0.0001,
              latencyMs: 5,
              httpStatus: 200,
              provider: 'openrouter',
              modelId: String(args.request?.model || 'test/decision-model'),
            };
          }
          return {
            text: JSON.stringify({
              explanation: 'A proton gradient drives ATP synthase directly.',
              optionNotes: ['Correct mechanism', 'Wrong energy carrier', 'Unrelated process', 'Not involved'],
            }),
            finishReason: 'stop',
            promptTokens: 100,
            completionTokens: 60,
            reasoningTokens: 0,
            imageCount: 0,
            estimatedCostUsd: 0.0001,
            latencyMs: 5,
            httpStatus: 200,
            provider: 'openrouter',
            modelId: String(args.request?.model || 'test/explainer-model'),
          };
        },
      },
    });
    const isolatedServer = http.createServer(isolated.app);
    await new Promise<void>((resolve) => isolatedServer.listen(0, '127.0.0.1', () => resolve()));
    const isolatedAddr = isolatedServer.address() as { port: number };
    const isolatedUrl = `http://127.0.0.1:${isolatedAddr.port}`;

    try {
      const reg = await reqJson(isolatedUrl, '/api/v1/auth/register', {
        method: 'POST',
        body: { email: 'oruser@example.com', password: 'Password123!' },
      });
      assert.equal(reg.status, 201);
      const token = String(reg.body.token);

      const wsId = 'ws-or-test';
      const nowIso = new Date().toISOString();
      await reqJson(isolatedUrl, `/api/v1/sync/workspace/${wsId}`, {
        method: 'PUT',
        token,
        body: {
          id: wsId,
          name: 'Bio',
          settings: {},
          questions: [
            {
              id: 'q1',
              chapter: 'Ch 1',
              topic: 'Bioenergetics',
              keywords: [],
              question: 'What powers ATP synthase?',
              options: ['Proton gradient', 'ATP hydrolysis', 'Photosystem I', 'RNA polymerase'],
              answer: 0,
              explanation: 'Chemiosmosis.',
              variants: [],
              progress: {
                stage: 'unseen',
                stability: 0,
                difficulty: 5,
                reps: 0,
                lapses: 0,
                consecutiveCorrect: 0,
                seen: 0,
                correctCount: 0,
                attemptCount: 0,
                lastReviewedAt: null,
                dueAt: null,
                lastVariantIndex: -1,
                avgActiveSeconds: 0,
                totalActiveSeconds: 0,
                firstSeenAt: null,
                firstMasteredAt: null,
                attemptsToMastery: null,
                secondsToMastery: null,
                recoveredFlag: false,
                leechFlag: false,
                leechAcknowledged: false,
                lastConfidence: null,
                highConfMisses: 0,
                lastLatencyRatio: null,
                normalizedWordCount: 4,
              },
              updatedAt: nowIso,
            },
          ],
          frqPrompts: [
            {
              id: 'frq1',
              conceptId: 'ch1:mito',
              chapter: 'Ch 1',
              topic: 'Bioenergetics',
              prompt: 'Describe chemiosmosis.',
              rubricClaims: [{ id: 'c1', label: 'Proton gradient drives ATP synthesis', weight: 2, conceptId: 'ch1:mito' }],
              sampleAnswer: 'Protons flow down gradient through ATP synthase.',
              attempts: [],
              updatedAt: nowIso,
            },
          ],
          cards: [],
          sessions: [],
          checkpoints: [],
        },
      });

      // Success: FRQ grade costs 0.25 cr -> balance 49.75
      const frqOk = await reqJson(isolatedUrl, '/api/v1/frq/frq1/ai-grade', {
        method: 'POST',
        token,
        body: { workspaceId: wsId, responseText: 'Protons flow through ATP synthase to make ATP.' },
      });
      assert.equal(frqOk.status, 200);
      assert.equal(frqOk.body.costCredits, 0.25);
      assert.equal(frqOk.body.earnedWeight, 2);
      assert.equal(frqOk.body.balanceCredits, 49.75);
      assert.equal(seenModels[0], 'test/decision-model');

      // Success: MCQ explain costs 0.10 cr -> balance 49.65
      const expOk = await reqJson(isolatedUrl, '/api/v1/questions/q1/ai-explain', {
        method: 'POST',
        token,
        body: { workspaceId: wsId, selectedIndex: 1, followUp: 'Why not B?' },
      });
      assert.equal(expOk.status, 200);
      assert.equal(expOk.body.costCredits, 0.1);
      assert.equal(expOk.body.balanceCredits, 49.65);
      assert.ok(String(expOk.body.explanation).includes('proton gradient'));
      assert.equal((expOk.body.optionNotes as string[]).length, 4);
      assert.equal(seenModels[1], 'test/explainer-model');

      // Failure refunds exact credits for both endpoints
      shouldFail = true;
      const frqFail = await reqJson(isolatedUrl, '/api/v1/frq/frq1/ai-grade', {
        method: 'POST',
        token,
        body: { workspaceId: wsId, responseText: 'Protons.' },
      });
      assert.equal(frqFail.status, 502);
      const expFail = await reqJson(isolatedUrl, '/api/v1/questions/q1/ai-explain', {
        method: 'POST',
        token,
        body: { workspaceId: wsId },
      });
      assert.equal(expFail.status, 502);

      const balAfterFail = await reqJson(isolatedUrl, '/api/v1/billing/packs', { token });
      assert.equal(balAfterFail.body.balanceCredits, 49.65);
    } finally {
      if (prevDecision === undefined) delete process.env.OPENROUTER_MODEL_DECISION;
      else process.env.OPENROUTER_MODEL_DECISION = prevDecision;
      if (prevExplainer === undefined) delete process.env.OPENROUTER_MODEL_EXPLAINER;
      else process.env.OPENROUTER_MODEL_EXPLAINER = prevExplainer;
      isolated.close();
      await new Promise<void>((resolve) => isolatedServer.close(() => resolve()));
      fs.rmSync(isolatedDir, { recursive: true, force: true });
    }
  });

  it('grants 1 free Shared Library pack on signup without touching credits and blocks re-sharing cloned/imported packs', async () => {
    const adminLogin = await reqJson(baseUrl, '/api/v1/auth/login', {
      method: 'POST',
      body: { email: 'admin@example.com', password: 'password123' },
    });
    assert.equal(adminLogin.status, 200);
    const adminToken = String(adminLogin.body.token);

    const sampleQuestion = {
      id: 'lib-q1',
      chapter: 'Ch 1',
      topic: 'Vocab',
      keywords: ['gre'],
      question: 'Which word means brief?',
      options: ['Laconic', 'Verbose', 'Prolix', 'Loquacious'],
      answer: 0,
      explanation: 'Laconic means concise.',
      variants: [],
    };

    const pubA = await reqJson(baseUrl, '/api/v1/library', {
      method: 'POST',
      token: adminToken,
      body: {
        title: 'GRE Core Words',
        subject: 'GRE',
        creditPrice: 40,
        questions: [sampleQuestion],
        cards: [],
        frqPrompts: [],
      },
    });
    assert.equal(pubA.status, 201);
    const setAId = String((pubA.body.set as Record<string, unknown>).id);

    const pubB = await reqJson(baseUrl, '/api/v1/library', {
      method: 'POST',
      token: adminToken,
      body: {
        title: 'SAT Core Words',
        subject: 'SAT',
        creditPrice: 35,
        questions: [{ ...sampleQuestion, id: 'lib-q2' }],
        cards: [],
        frqPrompts: [],
      },
    });
    assert.equal(pubB.status, 201);
    const setBId = String((pubB.body.set as Record<string, unknown>).id);

    const learnerReg = await reqJson(baseUrl, '/api/v1/auth/register', {
      method: 'POST',
      body: { email: 'lib.learner@example.com', password: 'Password123!' },
    });
    assert.equal(learnerReg.status, 201);
    const learnerToken = String(learnerReg.body.token);

    const rewardBefore = await reqJson(baseUrl, '/api/v1/rewards/status', { token: learnerToken });
    assert.equal(rewardBefore.status, 200);
    assert.equal(rewardBefore.body.freeLibraryUnlocks, 1);
    assert.equal(rewardBefore.body.welcomeLibraryUsed, false);
    assert.equal(rewardBefore.body.balanceCredits, 50);

    // Claim 1st paid pack for free
    const claimA = await reqJson(baseUrl, `/api/v1/library/${setAId}/claim`, {
      method: 'POST',
      token: learnerToken,
      body: { useFreeUnlock: true },
    });
    assert.equal(claimA.status, 200);
    assert.equal(claimA.body.paymentMethod, 'free_token');
    const afterStatus = claimA.body.rewardStatus as Record<string, unknown>;
    assert.equal(afterStatus.freeLibraryUnlocks, 0);
    assert.equal(afterStatus.welcomeLibraryUsed, true);
    assert.equal(afterStatus.balanceCredits, 50);

    // 2nd free claim must be rejected
    const claimBFree = await reqJson(baseUrl, `/api/v1/library/${setBId}/claim`, {
      method: 'POST',
      token: learnerToken,
      body: { useFreeUnlock: true },
    });
    assert.equal(claimBFree.status, 400);

    // Save cloned library workspace & created workspace, verify only created can be shared
    const wsLibId = 'ws-cloned-lib';
    const wsOwnId = 'ws-own-created';
    const nowIso = new Date().toISOString();

    await reqJson(baseUrl, `/api/v1/sync/workspace/${wsLibId}`, {
      method: 'PUT',
      token: learnerToken,
      body: {
        id: wsLibId,
        name: 'GRE Core Words',
        settings: { packOrigin: 'library' },
        questions: [sampleQuestion],
        cards: [],
        frqPrompts: [],
        updatedAt: nowIso,
      },
    });
    await reqJson(baseUrl, `/api/v1/sync/workspace/${wsOwnId}`, {
      method: 'PUT',
      token: learnerToken,
      body: {
        id: wsOwnId,
        name: 'My Own Notes',
        settings: { packOrigin: 'created' },
        questions: [sampleQuestion],
        cards: [],
        frqPrompts: [],
        updatedAt: nowIso,
      },
    });

    const shareBlocked = await reqJson(baseUrl, '/api/v1/shares', {
      method: 'POST',
      token: learnerToken,
      body: {
        sourceWorkspaceId: wsLibId,
        title: 'Re-shared GRE',
        description: '',
        questions: [sampleQuestion],
        cards: [],
        frqPrompts: [],
      },
    });
    assert.equal(shareBlocked.status, 403);

    const shareAllowed = await reqJson(baseUrl, '/api/v1/shares', {
      method: 'POST',
      token: learnerToken,
      body: {
        sourceWorkspaceId: wsOwnId,
        title: 'My Original Set',
        description: '',
        questions: [sampleQuestion],
        cards: [],
        frqPrompts: [],
      },
    });
    assert.equal(shareAllowed.status, 201);
  });

  it('requires and sends a 6-digit verification code upon account creation', async () => {
    const reg = await reqJson(baseUrl, '/api/v1/auth/register', {
      method: 'POST',
      body: { email: 'charlie.verify@example.com', password: 'Password123!', displayName: 'Charlie' },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.body.verificationRequired, true);
    assert.equal(reg.body.verificationCodeSent, true);

    const token = String(reg.body.token);

    // Verify user starts unverified
    const meBefore = await reqJson(baseUrl, '/api/v1/auth/me', { token });
    assert.equal((meBefore.body.user as { emailVerifiedAt: string | null }).emailVerifiedAt, null);

    // Check sent mail contains 6-digit code
    const verifyMail = [...sentMail].reverse().find((m) => m.to === 'charlie.verify@example.com');
    assert.ok(verifyMail, 'Expected verification email to be sent');
    const codeMatch = verifyMail.text.match(/\b\d{6}\b/);
    assert.ok(codeMatch, 'Expected 6-digit code in verification email body');
    const code = codeMatch[0];

    // Invalid code rejected
    const badCode = await reqJson(baseUrl, '/api/v1/auth/verify-code', {
      method: 'POST',
      token,
      body: { code: '000000', email: 'charlie.verify@example.com' },
    });
    assert.equal(badCode.status, 400);

    // Correct code succeeds
    const verifyRes = await reqJson(baseUrl, '/api/v1/auth/verify-code', {
      method: 'POST',
      token,
      body: { code, email: 'charlie.verify@example.com' },
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body.emailVerified, true);

    // User is now verified
    const meAfter = await reqJson(baseUrl, '/api/v1/auth/me', { token });
    assert.ok((meAfter.body.user as { emailVerifiedAt: string | null }).emailVerifiedAt);
  });
});
