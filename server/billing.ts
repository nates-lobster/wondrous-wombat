import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import Stripe from 'stripe';

export const MICROS_PER_CREDIT = 100; // 1 credit = 100 micros ($0.01 USD; supports 0.10/0.25 micro-charges cleanly)
export const FRQ_AI_GRADE_MICROS = 25; // 0.25 credit per AI FRQ decision grading
export const MCQ_EXPLAIN_MICROS = 10; // 0.10 credit per AI MCQ explanation
export const VARIANT_PACK_MICROS = 200; // 2 credits per targeted variant pack
export const SIGNUP_BONUS_MICROS = 50 * MICROS_PER_CREDIT; // 50 free credits on signup
export const EDU_BONUS_MICROS = 50 * MICROS_PER_CREDIT; // +50 free credits after verified .edu email
export const TRIAL_PAGE_CAP = Math.min(30, Math.max(5, Number(process.env.TRIAL_PAGE_CAP) || 30));
export const TRIAL_SUBNET_LIMIT = Math.max(1, Number(process.env.TRIAL_SUBNET_LIMIT) || 2);
export const TRIAL_SUBNET_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * One-time credit packs anchored at $0.01 USD / credit:
 * - Starter:  $10 -> 1,000 credits ($0.0100/cr, base rate)
 * - Standard: $20 -> 2,100 credits (~$0.0095/cr, ~5% bonus)
 * - Bulk:     $45 -> 5,000 credits ($0.0090/cr, 10% discount)
 */
export const CREDIT_PACKS = [
  {
    id: 'starter',
    label: 'Starter',
    credits: 1000,
    priceUsd: 10,
    badge: '',
    stripePriceEnv: 'STRIPE_PRICE_STARTER',
  },
  {
    id: 'standard',
    label: 'Standard',
    credits: 2100,
    priceUsd: 20,
    badge: '5% bonus',
    stripePriceEnv: 'STRIPE_PRICE_STANDARD',
  },
  {
    id: 'semester',
    label: 'Bulk',
    credits: 5000,
    priceUsd: 45,
    badge: '10% off',
    stripePriceEnv: 'STRIPE_PRICE_SEMESTER',
  },
] as const;

const DISPOSABLE_DOMAINS = new Set([
  'mailinator.com',
  'guerrillamail.com',
  '10minutemail.com',
  'temp-mail.org',
  'tempmail.com',
  'throwawaymail.com',
  'yopmail.com',
  'trashmail.com',
  'sharklasers.com',
  'dispostable.com',
  'fakeinbox.com',
  'getnada.com',
]);

export function nowIso(): string {
  return new Date().toISOString();
}

/**
 * Normalizes IPv4 to /24 subnet and IPv6 to /64 prefix for trial abuse rate limiting.
 */
export function normalizeIpSubnet(rawIp: string): string {
  const cleaned = String(rawIp || 'unknown').split(',')[0].trim().replace(/^::ffff:/, '');
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(cleaned)) {
    const parts = cleaned.split('.');
    return `${parts[0]}.${parts[1]}.${parts[2]}.0/24`;
  }
  if (cleaned.includes(':')) {
    const expanded = cleaned.split(':').slice(0, 4).map((h) => h || '0').join(':');
    return `${expanded}::/64`;
  }
  return cleaned.slice(0, 64) || 'unknown';
}

export function isDisposableEmail(email: string): boolean {
  const domain = String(email || '').split('@')[1]?.toLowerCase().trim() || '';
  return DISPOSABLE_DOMAINS.has(domain);
}

/**
 * Recognizes academic email domains (.edu, .edu.xx, .ac.xx) while rejecting disposable domains.
 */
export function isEduEmail(email: string): boolean {
  const clean = String(email || '').toLowerCase().trim();
  const at = clean.lastIndexOf('@');
  if (at <= 0) return false;
  const domain = clean.slice(at + 1);
  if (!domain || DISPOSABLE_DOMAINS.has(domain)) return false;
  return (
    domain.endsWith('.edu') ||
    /\.edu\.[a-z]{2,3}$/i.test(domain) ||
    /\.ac\.[a-z]{2,3}$/i.test(domain)
  );
}

/**
 * Canonicalizes an academic email address by normalizing case and stripping
 * "+tag" subaddressing so a single mailbox cannot claim bonuses repeatedly.
 */
export function canonicalizeEduEmail(email: string): string {
  const clean = String(email || '').toLowerCase().trim();
  const at = clean.lastIndexOf('@');
  if (at <= 0) return clean;
  const local = clean.slice(0, at);
  const domain = clean.slice(at + 1);
  const plus = local.indexOf('+');
  const baseLocal = plus > 0 ? local.slice(0, plus) : local;
  return `${baseLocal}@${domain}`;
}

export class BillingError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(message: string, status = 400, code = 'BILLING_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export class BillingService {
  private readonly db: DatabaseSync;
  private readonly stripe: Stripe | null;
  private readonly webhookSecret: string;

  constructor(db: DatabaseSync) {
    this.db = db;
    const stripeKey = (process.env.STRIPE_SECRET_KEY || '').trim();
    this.stripe = stripeKey ? new Stripe(stripeKey) : null;
    this.webhookSecret = (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
  }

  get stripeConfigured(): boolean {
    return Boolean(this.stripe);
  }

  getPacks() {
    return CREDIT_PACKS.map((p) => ({
      id: p.id,
      label: p.label,
      credits: p.credits,
      priceUsd: p.priceUsd,
      badge: p.badge || null,
      pricePerCreditUsd: Number((p.priceUsd / p.credits).toFixed(4)),
      stripePriceConfigured: Boolean(process.env[p.stripePriceEnv]),
    }));
  }

  ensureBalanceRow(userId: string): { balanceMicros: number; trialCh1UsedAt: string | null } {
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT OR IGNORE INTO credit_balances (user_id, balance_micros, trial_ch1_used_at_utc, updated_at_utc)
         VALUES (?, 0, NULL, ?)`
      )
      .run(userId, ts);
    const row = this.db
      .prepare(
        'SELECT balance_micros, trial_ch1_used_at_utc FROM credit_balances WHERE user_id = ?'
      )
      .get(userId) as { balance_micros: number; trial_ch1_used_at_utc: string | null };
    return {
      balanceMicros: Number(row.balance_micros) || 0,
      trialCh1UsedAt: row.trial_ch1_used_at_utc ? String(row.trial_ch1_used_at_utc) : null,
    };
  }

  getLedger(userId: string, limit = 50) {
    const rows = this.db
      .prepare(
        `SELECT id, delta_micros, reason, ref_type, ref_id, created_at_utc
         FROM credit_ledger
         WHERE user_id = ?
         ORDER BY created_at_utc DESC
         LIMIT ?`
      )
      .all(userId, Math.min(200, Math.max(1, limit))) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: String(r.id),
      deltaMicros: Number(r.delta_micros),
      reason: String(r.reason),
      refType: r.ref_type ? String(r.ref_type) : null,
      refId: r.ref_id ? String(r.ref_id) : null,
      createdAt: String(r.created_at_utc),
    }));
  }

  /**
   * Checks persisted rate_limits bucket inside SQLite (survives server restarts).
   */
  checkRateLimit(bucketKey: string, maxHits: number, windowMs: number, consume = true): boolean {
    const now = Date.now();
    const row = this.db
      .prepare('SELECT count, reset_at_ms FROM rate_limits WHERE bucket_key = ?')
      .get(bucketKey) as { count: number; reset_at_ms: number } | undefined;

    if (!row || Number(row.reset_at_ms) <= now) {
      if (consume) {
        this.db
          .prepare(
            `INSERT INTO rate_limits (bucket_key, count, reset_at_ms)
             VALUES (?, 1, ?)
             ON CONFLICT(bucket_key) DO UPDATE SET count = 1, reset_at_ms = excluded.reset_at_ms`
          )
          .run(bucketKey, now + windowMs);
      }
      return true;
    }

    if (Number(row.count) >= maxHits) {
      return false;
    }
    if (consume) {
      this.db
        .prepare('UPDATE rate_limits SET count = count + 1 WHERE bucket_key = ?')
        .run(bucketKey);
    }
    return true;
  }

  canUseTrial(userId: string, email: string, emailVerifiedAt: string | null, clientIp: string, smtpRequired: boolean): {
    eligible: boolean;
    reason?: string;
    pageCap: number;
  } {
    const bal = this.ensureBalanceRow(userId);
    if (bal.trialCh1UsedAt) {
      return { eligible: false, reason: 'Free Chapter-1 trial already used on this account.', pageCap: TRIAL_PAGE_CAP };
    }
    if (smtpRequired && !emailVerifiedAt) {
      return { eligible: false, reason: 'Verify your email address to unlock the free Chapter-1 trial.', pageCap: TRIAL_PAGE_CAP };
    }
    if (process.env.DISPOSABLE_DOMAIN_CHECK === 'true' && isDisposableEmail(email)) {
      return { eligible: false, reason: 'Disposable email domains are not eligible for the free trial.', pageCap: TRIAL_PAGE_CAP };
    }
    const subnet = normalizeIpSubnet(clientIp);
    const allowed = this.checkRateLimit(`trial_subnet:${subnet}`, TRIAL_SUBNET_LIMIT, TRIAL_SUBNET_WINDOW_MS, false);
    if (!allowed) {
      return { eligible: false, reason: 'Free trial limit reached for this network recently.', pageCap: TRIAL_PAGE_CAP };
    }
    return { eligible: true, pageCap: TRIAL_PAGE_CAP };
  }

  redeemTrialForChapter1(
    userId: string,
    email: string,
    emailVerifiedAt: string | null,
    clientIp: string,
    chapter1Pages: number,
    refId: string,
    smtpRequired: boolean
  ): { grantedPages: number; billablePages: number } {
    const check = this.canUseTrial(userId, email, emailVerifiedAt, clientIp, smtpRequired);
    if (!check.eligible) {
      throw new BillingError(check.reason || 'Trial unavailable.', 403, 'TRIAL_UNAVAILABLE');
    }
    const subnet = normalizeIpSubnet(clientIp);
    const grantedPages = Math.min(Math.max(1, chapter1Pages), TRIAL_PAGE_CAP);
    const billablePages = Math.max(0, chapter1Pages - grantedPages);

    this.db.exec('BEGIN IMMEDIATE');
    try {
      const bal = this.db
        .prepare('SELECT trial_ch1_used_at_utc FROM credit_balances WHERE user_id = ?')
        .get(userId) as { trial_ch1_used_at_utc: string | null } | undefined;
      if (bal?.trial_ch1_used_at_utc) {
        throw new BillingError('Free Chapter-1 trial already used.', 409, 'TRIAL_USED');
      }
      const allowed = this.checkRateLimit(`trial_subnet:${subnet}`, TRIAL_SUBNET_LIMIT, TRIAL_SUBNET_WINDOW_MS, true);
      if (!allowed) {
        throw new BillingError('Free trial limit reached for this network.', 429, 'TRIAL_RATE_LIMIT');
      }
      const ts = nowIso();
      this.db
        .prepare('UPDATE credit_balances SET trial_ch1_used_at_utc = ?, updated_at_utc = ? WHERE user_id = ?')
        .run(ts, ts, userId);
      this.db
        .prepare(
          `INSERT INTO credit_ledger (id, user_id, delta_micros, reason, ref_type, ref_id, idempotency_key, created_at_utc)
           VALUES (?, ?, 0, 'trial_grant', 'document', ?, ?, ?)`
        )
        .run(crypto.randomUUID(), userId, refId, `trial:${userId}`, ts);
      this.db.exec('COMMIT');
      return { grantedPages, billablePages };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /**
   * Atomically grants credits (e.g. Stripe purchase or admin adjust). Idempotent by key.
   */
  grantCredits(params: {
    userId: string;
    deltaMicros: number;
    reason:
      | 'stripe_purchase'
      | 'admin_adjust'
      | 'pdf_refund'
      | 'frq_refund'
      | 'mcq_explain_refund'
      | 'signup_bonus'
      | 'edu_bonus'
      | 'reward_bonus';
    refType?: string;
    refId?: string;
    idempotencyKey: string;
  }): { applied: boolean; balanceMicros: number } {
    if (!Number.isInteger(params.deltaMicros) || params.deltaMicros <= 0) {
      throw new BillingError('Credit grant must be a positive integer.', 400);
    }
    this.ensureBalanceRow(params.userId);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const exists = this.db
        .prepare('SELECT id FROM credit_ledger WHERE idempotency_key = ?')
        .get(params.idempotencyKey);
      if (exists) {
        const cur = this.db
          .prepare('SELECT balance_micros FROM credit_balances WHERE user_id = ?')
          .get(params.userId) as { balance_micros: number };
        this.db.exec('COMMIT');
        return { applied: false, balanceMicros: Number(cur.balance_micros) };
      }
      const ts = nowIso();
      this.db
        .prepare(
          'UPDATE credit_balances SET balance_micros = balance_micros + ?, updated_at_utc = ? WHERE user_id = ?'
        )
        .run(params.deltaMicros, ts, params.userId);
      this.db
        .prepare(
          `INSERT INTO credit_ledger (id, user_id, delta_micros, reason, ref_type, ref_id, idempotency_key, created_at_utc)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          crypto.randomUUID(),
          params.userId,
          params.deltaMicros,
          params.reason,
          params.refType || null,
          params.refId || null,
          params.idempotencyKey,
          ts
        );
      const updated = this.db
        .prepare('SELECT balance_micros FROM credit_balances WHERE user_id = ?')
        .get(params.userId) as { balance_micros: number };
      this.db.exec('COMMIT');
      return { applied: true, balanceMicros: Number(updated.balance_micros) };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /**
   * Atomically adjusts a user's credit balance (by signed delta or target total) for admin moderation.
   */
  adminAdjustBalance(params: {
    userId: string;
    deltaMicros?: number;
    targetMicros?: number;
    adminUserId: string;
    note?: string;
  }): { balanceMicros: number; deltaMicros: number } {
    this.ensureBalanceRow(params.userId);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const curRow = this.db
        .prepare('SELECT balance_micros FROM credit_balances WHERE user_id = ?')
        .get(params.userId) as { balance_micros: number } | undefined;
      const currentMicros = Number(curRow?.balance_micros || 0);

      let nextMicros: number;
      if (params.targetMicros !== undefined) {
        if (!Number.isInteger(params.targetMicros) || params.targetMicros < 0) {
          throw new BillingError('Target balance must be zero or positive.', 400);
        }
        nextMicros = params.targetMicros;
      } else if (params.deltaMicros !== undefined) {
        if (!Number.isInteger(params.deltaMicros) || params.deltaMicros === 0) {
          throw new BillingError('Credit adjustment must be non-zero.', 400);
        }
        nextMicros = Math.max(0, currentMicros + params.deltaMicros);
      } else {
        throw new BillingError('Specify either deltaMicros or targetMicros.', 400);
      }

      const appliedDelta = nextMicros - currentMicros;
      const ts = nowIso();
      this.db
        .prepare('UPDATE credit_balances SET balance_micros = ?, updated_at_utc = ? WHERE user_id = ?')
        .run(nextMicros, ts, params.userId);

      if (appliedDelta !== 0) {
        const cleanNote = String(params.note || '').trim().slice(0, 120);
        this.db
          .prepare(
            `INSERT INTO credit_ledger (id, user_id, delta_micros, reason, ref_type, ref_id, idempotency_key, created_at_utc)
             VALUES (?, ?, ?, 'admin_adjust', ?, ?, ?, ?)`
          )
          .run(
            crypto.randomUUID(),
            params.userId,
            appliedDelta,
            cleanNote ? `admin:${cleanNote}` : 'admin',
            params.adminUserId,
            `admin_adjust:${crypto.randomUUID()}`,
            ts
          );
      }

      this.db.exec('COMMIT');
      return { balanceMicros: nextMicros, deltaMicros: appliedDelta };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /**
   * Atomically reserves credits inside BEGIN IMMEDIATE transaction checking balance >= cost.
   */
  reserveCredits(params: {
    userId: string;
    costMicros: number;
    reason: 'pdf_reserve' | 'frq_grade' | 'mcq_explain' | 'variant_pack' | 'library_unlock';
    refType: string;
    refId: string;
    idempotencyKey: string;
  }): { applied: boolean; balanceMicros: number } {
    if (!Number.isInteger(params.costMicros) || params.costMicros < 0) {
      throw new BillingError('Cost must be a non-negative integer.', 400);
    }
    this.ensureBalanceRow(params.userId);
    if (params.costMicros === 0) {
      return { applied: true, balanceMicros: this.ensureBalanceRow(params.userId).balanceMicros };
    }
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const exists = this.db
        .prepare('SELECT id FROM credit_ledger WHERE idempotency_key = ?')
        .get(params.idempotencyKey);
      if (exists) {
        const cur = this.db
          .prepare('SELECT balance_micros FROM credit_balances WHERE user_id = ?')
          .get(params.userId) as { balance_micros: number };
        this.db.exec('COMMIT');
        return { applied: false, balanceMicros: Number(cur.balance_micros) };
      }

      const row = this.db
        .prepare('SELECT balance_micros FROM credit_balances WHERE user_id = ?')
        .get(params.userId) as { balance_micros: number };
      if (Number(row.balance_micros) < params.costMicros) {
        throw new BillingError(
          `Insufficient credits. Need ${(params.costMicros / MICROS_PER_CREDIT).toFixed(2)}, have ${(Number(row.balance_micros) / MICROS_PER_CREDIT).toFixed(2)}.`,
          402,
          'INSUFFICIENT_CREDITS'
        );
      }

      const ts = nowIso();
      this.db
        .prepare(
          'UPDATE credit_balances SET balance_micros = balance_micros - ?, updated_at_utc = ? WHERE user_id = ?'
        )
        .run(params.costMicros, ts, params.userId);
      this.db
        .prepare(
          `INSERT INTO credit_ledger (id, user_id, delta_micros, reason, ref_type, ref_id, idempotency_key, created_at_utc)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          crypto.randomUUID(),
          params.userId,
          -params.costMicros,
          params.reason,
          params.refType,
          params.refId,
          params.idempotencyKey,
          ts
        );
      const updated = this.db
        .prepare('SELECT balance_micros FROM credit_balances WHERE user_id = ?')
        .get(params.userId) as { balance_micros: number };
      this.db.exec('COMMIT');
      return { applied: true, balanceMicros: Number(updated.balance_micros) };
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  /**
   * Refunds ONLY unprocessed pages (creditsReserved - creditsCommitted) on unrecoverable failure,
   * ensuring users never pay for undelivered pages while preventing free OCR on failed tail chapters.
   */
  refundUnprocessedPages(params: {
    userId: string;
    jobId: string;
    creditsReserved: number;
    creditsCommitted: number;
  }): { refundedCredits: number; balanceMicros: number } {
    const unprocessed = Math.max(0, Math.floor(params.creditsReserved) - Math.floor(params.creditsCommitted));
    if (unprocessed <= 0) {
      return {
        refundedCredits: 0,
        balanceMicros: this.ensureBalanceRow(params.userId).balanceMicros,
      };
    }
    const res = this.grantCredits({
      userId: params.userId,
      deltaMicros: unprocessed * MICROS_PER_CREDIT,
      reason: 'pdf_refund',
      refType: 'job',
      refId: params.jobId,
      idempotencyKey: `pdf_refund:${params.jobId}`,
    });
    return {
      refundedCredits: res.applied ? unprocessed : 0,
      balanceMicros: res.balanceMicros,
    };
  }

  /**
   * Supports fractional credit multipliers cleanly with deterministic idempotency keys per attempt.
   */
  refundJobCreditsExact(params: {
    userId: string;
    jobId: string;
    attemptSuffix?: number;
    creditsReserved: number;
    creditsCommitted: number;
  }): { refundedCredits: number; balanceMicros: number } {
    const unprocessed = Math.max(0, Number(params.creditsReserved) - Number(params.creditsCommitted));
    const deltaMicros = Math.round(unprocessed * MICROS_PER_CREDIT);
    if (deltaMicros <= 0) {
      return {
        refundedCredits: 0,
        balanceMicros: this.ensureBalanceRow(params.userId).balanceMicros,
      };
    }
    const key =
      params.attemptSuffix && params.attemptSuffix > 1
        ? `pdf_refund:${params.jobId}:a${params.attemptSuffix}`
        : `pdf_refund:${params.jobId}`;
    const res = this.grantCredits({
      userId: params.userId,
      deltaMicros,
      reason: 'pdf_refund',
      refType: 'job',
      refId: params.jobId,
      idempotencyKey: key,
    });
    return {
      refundedCredits: res.applied ? deltaMicros / MICROS_PER_CREDIT : 0,
      balanceMicros: res.balanceMicros,
    };
  }

  async createCheckoutSession(params: {
    userId: string;
    email: string;
    packId: string;
    appUrl: string;
  }): Promise<{ url: string; sessionId: string }> {
    if (!this.stripe) {
      throw new BillingError('Stripe checkout is not configured on this server yet.', 503, 'STRIPE_UNCONFIGURED');
    }
    const pack = CREDIT_PACKS.find((p) => p.id === params.packId);
    if (!pack) {
      throw new BillingError('Invalid credit pack.', 400, 'INVALID_PACK');
    }
    const priceId = (process.env[pack.stripePriceEnv] || '').trim();
    const baseUrl = params.appUrl.replace(/\/$/, '');

    const session = await this.stripe.checkout.sessions.create({
      mode: 'payment',
      customer_email: params.email,
      client_reference_id: params.userId,
      metadata: {
        user_id: params.userId,
        pack_id: pack.id,
        credits: String(pack.credits),
      },
      line_items: priceId
        ? [{ price: priceId, quantity: 1 }]
        : [
            {
              price_data: {
                currency: 'usd',
                unit_amount: pack.priceUsd * 100,
                product_data: {
                  name: `Osmosis ${pack.label} Credits (${pack.credits} pages)`,
                  description: 'One-time prepaid credits for AI PDF ingestion, variant packs, and AI FRQ grading.',
                },
              },
              quantity: 1,
            },
          ],
      success_url: `${baseUrl}/?billing=success`,
      cancel_url: `${baseUrl}/?billing=cancelled`,
    });

    if (!session.url) {
      throw new BillingError('Stripe did not return a checkout URL.', 502);
    }
    return { url: session.url, sessionId: session.id };
  }

  /**
   * Verifies raw-body Stripe webhook signature, deduplicates via stripe_events,
   * and atomically grants credits inside credit_ledger.
   */
  handleWebhook(rawBody: Buffer, signatureHeader: string | undefined): {
    handled: boolean;
    duplicate?: boolean;
    grantedMicros?: number;
  } {
    if (!this.stripe || !this.webhookSecret) {
      throw new BillingError('Stripe webhook is not configured.', 503);
    }
    if (!signatureHeader) {
      throw new BillingError('Missing Stripe signature header.', 400);
    }
    let event: Stripe.Event;
    try {
      event = this.stripe.webhooks.constructEvent(rawBody, signatureHeader, this.webhookSecret);
    } catch {
      throw new BillingError('Invalid Stripe webhook signature.', 400);
    }

    return this.processVerifiedStripeEvent({
      id: event.id,
      type: event.type,
      data: { object: event.data.object as unknown as Record<string, unknown> },
    });
  }

  /**
   * Exposed directly for unit/integration testing webhook idempotency without live Stripe keys.
   */
  processVerifiedStripeEvent(event: {
    id: string;
    type: string;
    data: { object: Record<string, unknown> };
  }): { handled: boolean; duplicate?: boolean; grantedMicros?: number } {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const seen = this.db
        .prepare('SELECT event_id FROM stripe_events WHERE event_id = ?')
        .get(event.id);
      if (seen) {
        this.db.exec('COMMIT');
        return { handled: true, duplicate: true };
      }
      this.db
        .prepare('INSERT INTO stripe_events (event_id, type, processed_at_utc) VALUES (?, ?, ?)')
        .run(event.id, event.type, nowIso());
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    if (event.type === 'checkout.session.completed') {
      const obj = event.data.object;
      const meta = (obj.metadata as Record<string, string> | undefined) || {};
      const userId = String(meta.user_id || obj.client_reference_id || '').trim();
      const pack = CREDIT_PACKS.find((p) => p.id === meta.pack_id);
      if (userId && pack) {
        const deltaMicros = pack.credits * MICROS_PER_CREDIT;
        this.grantCredits({
          userId,
          deltaMicros,
          reason: 'stripe_purchase',
          refType: 'stripe_event',
          refId: event.id,
          idempotencyKey: `stripe:${event.id}`,
        });
        return { handled: true, grantedMicros: deltaMicros };
      }
    }

    return { handled: true };
  }
}
