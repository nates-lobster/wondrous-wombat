import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { GeminiClientBundle } from './geminiConfig';
import { MODEL_CONFIG as GEMINI_MODELS, wrapUntrustedData } from './geminiConfig';
import { nowIso } from './billing';

export { wrapUntrustedData };

export type LlmProviderName = 'openrouter' | 'gemini';
export type McqDensityOption = 50 | 100 | 150;
export type ReasoningEffort = 'default' | 'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';
export type PipelineReasoningStage =
  | 'toc_fallback'
  | 'topic_lock'
  | 'pass1_qa'
  | 'pass1_cards'
  | 'pass1_frq'
  | 'pass2_foils';

export interface PipelineRuntimeConfig {
  provider: LlmProviderName;
  openRouterApiKey: string;
  primaryModel: string;
  lightModel: string;
  promptVersion: string;
  reasoningByStage: Record<PipelineReasoningStage, ReasoningEffort>;
  baseRateCreditsPerPage: number;
  densityMultipliers: Record<McqDensityOption, number>;
  enableCh1Trial: boolean;
}

const VALID_REASONING_EFFORTS = new Set<ReasoningEffort>([
  'default',
  'none',
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
]);

export function normalizeReasoningEffort(raw: unknown, fallback: ReasoningEffort = 'default'): ReasoningEffort {
  const val = String(raw ?? '').toLowerCase().trim() as ReasoningEffort;
  if (val && VALID_REASONING_EFFORTS.has(val)) return val;
  return fallback;
}

export function buildOpenRouterReasoningPayload(
  effort?: ReasoningEffort
): { enabled: false } | { effort: Exclude<ReasoningEffort, 'default' | 'none'> } | undefined {
  if (!effort || effort === 'default') return undefined;
  if (effort === 'none') return { enabled: false };
  return { effort };
}

export function mapGeminiThinkingLevel(
  effort?: ReasoningEffort
): 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | undefined {
  if (!effort || effort === 'default') return undefined;
  if (effort === 'none') return 'minimal';
  if (effort === 'max') return 'xhigh';
  return effort;
}

export function normalizeMcqDensity(raw: unknown): McqDensityOption {
  const n = Number(raw);
  if (n === 50 || n === 150) return n;
  return 100;
}

export function getPipelineConfig(): PipelineRuntimeConfig {
  const rawProvider = String(process.env.LLM_PROVIDER || 'openrouter').toLowerCase().trim();
  const provider: LlmProviderName = rawProvider === 'gemini' ? 'gemini' : 'openrouter';
  const openRouterApiKey = String(process.env.OPENROUTER_API_KEY || '').trim();
  const primaryModel =
    provider === 'openrouter'
      ? String(process.env.OPENROUTER_MODEL_PRIMARY || '').trim() || 'google/gemini-2.5-flash'
      : GEMINI_MODELS.fastExtract;
  const lightModel =
    provider === 'openrouter'
      ? String(process.env.OPENROUTER_MODEL_LIGHT || '').trim() || primaryModel
      : GEMINI_MODELS.fastExtract;

  const baseRate = Number(process.env.INGEST_BASE_RATE_CREDITS_PER_PAGE);
  const mult50 = Number(process.env.INGEST_DENSITY_MULTIPLIER_50);
  const mult100 = Number(process.env.INGEST_DENSITY_MULTIPLIER_100);
  const mult150 = Number(process.env.INGEST_DENSITY_MULTIPLIER_150);

  const primaryReasoningDefault = normalizeReasoningEffort(process.env.PIPELINE_REASONING_PRIMARY, 'medium');
  const lightReasoningDefault = normalizeReasoningEffort(process.env.PIPELINE_REASONING_LIGHT, 'low');

  const reasoningByStage: Record<PipelineReasoningStage, ReasoningEffort> = {
    toc_fallback: normalizeReasoningEffort(process.env.PIPELINE_REASONING_TOC, lightReasoningDefault),
    topic_lock: normalizeReasoningEffort(process.env.PIPELINE_REASONING_TOPIC_LOCK, lightReasoningDefault),
    pass1_qa: normalizeReasoningEffort(process.env.PIPELINE_REASONING_QA, primaryReasoningDefault),
    pass1_cards: normalizeReasoningEffort(
      process.env.PIPELINE_REASONING_CARDS,
      process.env.PIPELINE_REASONING_PRIMARY ? primaryReasoningDefault : 'low'
    ),
    pass1_frq: normalizeReasoningEffort(process.env.PIPELINE_REASONING_FRQ, primaryReasoningDefault),
    pass2_foils: normalizeReasoningEffort(
      process.env.PIPELINE_REASONING_FOILS,
      process.env.PIPELINE_REASONING_LIGHT ? lightReasoningDefault : 'minimal'
    ),
  };

  return {
    provider,
    openRouterApiKey,
    primaryModel,
    lightModel,
    promptVersion: String(process.env.PROMPT_VERSION || 'v2.0').trim() || 'v2.0',
    reasoningByStage,
    baseRateCreditsPerPage: Number.isFinite(baseRate) && baseRate > 0 ? baseRate : 1,
    densityMultipliers: {
      50: Number.isFinite(mult50) && mult50 > 0 ? mult50 : 0.75,
      100: Number.isFinite(mult100) && mult100 > 0 ? mult100 : 1.0,
      150: Number.isFinite(mult150) && mult150 > 0 ? mult150 : 1.35,
    },
    enableCh1Trial: String(process.env.ENABLE_CH1_TRIAL || 'false').toLowerCase() === 'true',
  };
}

export function computeWholeBookQuoteCredits(
  pageCount: number,
  density: McqDensityOption,
  cfg = getPipelineConfig()
): { creditsRequired: number; densityMultiplier: number; baseRateCreditsPerPage: number } {
  const safePages = Math.max(1, Math.floor(Number(pageCount) || 1));
  const mult = cfg.densityMultipliers[density] ?? 1.0;
  const creditsRequired = Math.max(1, Math.ceil(safePages * cfg.baseRateCreditsPerPage * mult));
  return {
    creditsRequired,
    densityMultiplier: mult,
    baseRateCreditsPerPage: cfg.baseRateCreditsPerPage,
  };
}

export interface LlmTextPart {
  type: 'text';
  text: string;
}

export interface LlmImagePart {
  type: 'image';
  mimeType: 'image/webp' | 'image/png' | 'image/jpeg';
  base64: string;
}

export type LlmInputPart = LlmTextPart | LlmImagePart;

export interface LlmCallRequest {
  model: string;
  systemInstruction: string;
  parts: LlmInputPart[];
  maxTokens?: number;
  responseMimeType?: 'text/plain' | 'application/json';
  reasoningEffort?: ReasoningEffort;
}

export interface LlmCallResult {
  text: string;
  finishReason: string;
  promptTokens: number;
  completionTokens: number;
  reasoningTokens: number;
  imageCount: number;
  estimatedCostUsd: number;
  latencyMs: number;
  httpStatus: number;
  provider: LlmProviderName;
  modelId: string;
}

export interface LlmTelemetryContext {
  documentId?: string;
  jobId?: string;
  stageRunId?: string;
  stage: string;
  batchIdx?: string;
}

export interface JsonlParseResult<T> {
  items: T[];
  droppedLines: number;
  totalLines: number;
}

/**
 * Strips accidental markdown code fences and parses strict JSONL (1 JSON object per line).
 * Tolerates individual malformed trailing lines while counting droppedLines cleanly.
 */
export function parseJsonlLines<T = Record<string, unknown>>(rawText: string): JsonlParseResult<T> {
  const cleaned = String(rawText || '')
    .replace(/^```(?:jsonl|json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!cleaned) {
    return { items: [], droppedLines: 0, totalLines: 0 };
  }

  // Handle accidental single JSON array wrapper gracefully if a model wraps output
  if (cleaned.startsWith('[') && cleaned.endsWith(']')) {
    try {
      const arr = JSON.parse(cleaned);
      if (Array.isArray(arr)) {
        const objs = arr.filter((x) => x && typeof x === 'object') as T[];
        return { items: objs, droppedLines: arr.length - objs.length, totalLines: arr.length };
      }
    } catch {
      // Fall through to line-by-line parsing
    }
  }

  const lines = cleaned.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const items: T[] = [];
  let droppedLines = 0;

  for (const line of lines) {
    // Skip accidental fence or prefix lines
    if (line.startsWith('```')) continue;
    const candidate = line.endsWith(',') && line.startsWith('{') ? line.slice(0, -1) : line;
    try {
      const parsed = JSON.parse(candidate);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        items.push(parsed as T);
      } else {
        droppedLines += 1;
      }
    } catch {
      droppedLines += 1;
    }
  }

  return { items, droppedLines, totalLines: lines.length };
}

export function isProviderConfigured(geminiBundle: GeminiClientBundle, cfg = getPipelineConfig()): boolean {
  if (cfg.provider === 'openrouter') {
    return Boolean(cfg.openRouterApiKey);
  }
  return Boolean(geminiBundle.configured);
}

export function recordLlmTelemetry(
  db: DatabaseSync,
  ctx: LlmTelemetryContext,
  result: Partial<LlmCallResult> & { provider: LlmProviderName; modelId: string; errorSummary?: string }
): void {
  try {
    db.prepare(
      `INSERT INTO llm_telemetry (
         id, document_id, job_id, stage_run_id, provider, model_id, stage, batch_idx,
         prompt_tokens, completion_tokens, reasoning_tokens, image_count,
         estimated_cost_usd, latency_ms, finish_reason, http_status, error_summary, created_at_utc
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      `tel-${crypto.randomUUID().slice(0, 12)}`,
      ctx.documentId || null,
      ctx.jobId || null,
      ctx.stageRunId || null,
      result.provider,
      result.modelId,
      ctx.stage,
      ctx.batchIdx || null,
      Math.max(0, Math.floor(Number(result.promptTokens) || 0)),
      Math.max(0, Math.floor(Number(result.completionTokens) || 0)),
      Math.max(0, Math.floor(Number(result.reasoningTokens) || 0)),
      Math.max(0, Math.floor(Number(result.imageCount) || 0)),
      Number.isFinite(Number(result.estimatedCostUsd)) ? Number(result.estimatedCostUsd) : 0,
      Math.max(0, Math.floor(Number(result.latencyMs) || 0)),
      result.finishReason || null,
      result.httpStatus ?? null,
      result.errorSummary ? String(result.errorSummary).slice(0, 500) : null,
      nowIso()
    );
  } catch {
    // Telemetry failures must never fail a user's ingestion job
  }
}

class RetryableHttpError extends Error {
  readonly status: number;
  readonly retryAfterMs: number | null;
  constructor(message: string, status: number, retryAfterMs: number | null = null) {
    super(message);
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function callOpenRouterOnce(cfg: PipelineRuntimeConfig, req: LlmCallRequest): Promise<LlmCallResult> {
  const imageCount = req.parts.filter((p) => p.type === 'image').length;
  const userContent = req.parts.map((part) => {
    if (part.type === 'image') {
      return {
        type: 'image_url',
        image_url: {
          url: `data:${part.mimeType};base64,${part.base64}`,
        },
      };
    }
    return { type: 'text', text: part.text };
  });

  const body: Record<string, unknown> = {
    model: req.model,
    messages: [
      { role: 'system', content: req.systemInstruction },
      { role: 'user', content: userContent },
    ],
    max_tokens: req.maxTokens ?? 8192,
  };
  if (req.responseMimeType === 'application/json') {
    body.response_format = { type: 'json_object' };
  }
  const reasoning = buildOpenRouterReasoningPayload(req.reasoningEffort);
  if (reasoning) {
    body.reasoning = reasoning;
  }

  const started = Date.now();
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.openRouterApiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': String(process.env.APP_URL || 'http://localhost:3000'),
      'X-Title': 'Osmosis Textbook Pipeline',
    },
    body: JSON.stringify(body),
  });
  const latencyMs = Date.now() - started;

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const retryAfterSec = Number(res.headers.get('retry-after'));
    const retryAfterMs = Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? retryAfterSec * 1000 : null;
    if (res.status === 429 || res.status >= 500) {
      throw new RetryableHttpError(
        `OpenRouter HTTP ${res.status}: ${errText.slice(0, 240)}`,
        res.status,
        retryAfterMs
      );
    }
    throw new Error(`OpenRouter HTTP ${res.status}: ${errText.slice(0, 300)}`);
  }

  const json = (await res.json()) as {
    model?: string;
    choices?: Array<{
      finish_reason?: string;
      message?: { content?: string | Array<{ type?: string; text?: string }> };
    }>;
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      cost?: number;
      completion_tokens_details?: { reasoning_tokens?: number };
    };
  };

  const choice = json.choices?.[0];
  const rawContent = choice?.message?.content;
  const text =
    typeof rawContent === 'string'
      ? rawContent
      : Array.isArray(rawContent)
      ? rawContent.map((b) => b?.text || '').join('')
      : '';

  const usage = json.usage || {};
  return {
    text,
    finishReason: String(choice?.finish_reason || 'stop').toLowerCase(),
    promptTokens: Number(usage.prompt_tokens) || 0,
    completionTokens: Number(usage.completion_tokens) || 0,
    reasoningTokens: Number(usage.completion_tokens_details?.reasoning_tokens) || 0,
    imageCount,
    estimatedCostUsd: Number(usage.cost) || 0,
    latencyMs,
    httpStatus: res.status,
    provider: 'openrouter',
    modelId: String(json.model || req.model),
  };
}

async function callGeminiOnce(geminiBundle: GeminiClientBundle, req: LlmCallRequest): Promise<LlmCallResult> {
  if (!geminiBundle.ai) {
    throw new Error('GEMINI_API_KEY is not configured on this server.');
  }
  const imageCount = req.parts.filter((p) => p.type === 'image').length;
  const inputParts = req.parts.map((part) => {
    if (part.type === 'image') {
      return {
        type: 'image' as const,
        mime_type: part.mimeType,
        data: part.base64,
      };
    }
    return { type: 'text' as const, text: part.text };
  });

  const thinkingLevel = mapGeminiThinkingLevel(req.reasoningEffort);
  const started = Date.now();
  const interaction = await geminiBundle.ai.interactions.create({
    model: req.model,
    system_instruction: req.systemInstruction,
    input: inputParts,
    store: false,
    ...(thinkingLevel ? { generation_config: { thinking_level: thinkingLevel } } : {}),
    ...(req.responseMimeType === 'application/json'
      ? { response_format: { type: 'text', mime_type: 'application/json' } }
      : {}),
  } as Parameters<typeof geminiBundle.ai.interactions.create>[0]);
  const latencyMs = Date.now() - started;

  const iAny = interaction as unknown as {
    output_text?: string;
    status?: string;
    usage?: { total_input_tokens?: number; total_output_tokens?: number; total_thought_tokens?: number };
    finish_reason?: string;
  };
  const rawFinish = String(iAny.finish_reason || (iAny.status === 'incomplete' ? 'length' : 'stop')).toLowerCase();
  const finishReason = rawFinish.includes('length') || rawFinish.includes('max_token') ? 'length' : rawFinish;

  return {
    text: String(iAny.output_text || ''),
    finishReason,
    promptTokens: Number(iAny.usage?.total_input_tokens) || 0,
    completionTokens: Number(iAny.usage?.total_output_tokens) || 0,
    reasoningTokens: Number(iAny.usage?.total_thought_tokens) || 0,
    imageCount,
    estimatedCostUsd: 0,
    latencyMs,
    httpStatus: 200,
    provider: 'gemini',
    modelId: req.model,
  };
}

/**
 * Executes a single LLM call via OpenRouter (or Gemini fallback) with exponential
 * backoff + jitter on 429/5xx and automatic per-call telemetry logging.
 */
export async function invokePipelineLlm(opts: {
  db: DatabaseSync;
  gemini: GeminiClientBundle;
  config?: PipelineRuntimeConfig;
  request: LlmCallRequest;
  telemetry: LlmTelemetryContext;
  maxRetries?: number;
}): Promise<LlmCallResult> {
  const cfg = opts.config || getPipelineConfig();
  const maxRetries = opts.maxRetries ?? 3;
  let lastErr: unknown;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const result =
        cfg.provider === 'openrouter'
          ? await callOpenRouterOnce(cfg, opts.request)
          : await callGeminiOnce(opts.gemini, opts.request);

      recordLlmTelemetry(opts.db, opts.telemetry, result);
      return result;
    } catch (err) {
      lastErr = err;
      const isRetryable = err instanceof RetryableHttpError;
      if (attempt >= maxRetries || !isRetryable) {
        recordLlmTelemetry(opts.db, opts.telemetry, {
          provider: cfg.provider,
          modelId: opts.request.model,
          httpStatus: isRetryable ? err.status : undefined,
          imageCount: opts.request.parts.filter((p) => p.type === 'image').length,
          errorSummary: (err as Error)?.message || 'LLM call failed',
        });
        throw err;
      }
      const jitter = Math.floor(Math.random() * 450);
      const backoffMs =
        err instanceof RetryableHttpError && err.retryAfterMs
          ? Math.min(20_000, err.retryAfterMs)
          : Math.min(12_000, 1000 * Math.pow(2, attempt)) + jitter;
      await sleep(backoffMs);
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('Pipeline LLM call failed.');
}
