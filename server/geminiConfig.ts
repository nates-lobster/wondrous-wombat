import { GoogleGenAI } from '@google/genai';

/**
 * Centralized, env-overridable model configuration map so model swaps
 * never require edits inside pipeline or grading logic.
 * Verified against @google/genai@3.12.0 (supports ai.interactions.create
 * and ai.decisions.create on v1beta with NoulAnswer { type: 'noul', noul, confidence }).
 */
export const MODEL_CONFIG = {
  fastExtract: process.env.GEMINI_MODEL_FAST || 'gemini-helium',
  deepReasoning: process.env.GEMINI_MODEL_DEEP || 'gemini-4-neon',
  critic: process.env.GEMINI_MODEL_CRITIC || 'gemini-decision-2',
  decisionsApiVersion: process.env.GEMINI_DECISIONS_API_VERSION || 'v1beta',
} as const;

export interface GeminiClientBundle {
  configured: boolean;
  ai: GoogleGenAI | null;
  decisionsAi: GoogleGenAI | null;
}

export function createGeminiClients(apiKey = process.env.GEMINI_API_KEY || ''): GeminiClientBundle {
  const trimmed = apiKey.trim();
  if (!trimmed || trimmed === 'MY_GEMINI_API_KEY') {
    return { configured: false, ai: null, decisionsAi: null };
  }
  const ai = new GoogleGenAI({ apiKey: trimmed });
  const decisionsAi = new GoogleGenAI({
    apiKey: trimmed,
    apiVersion: MODEL_CONFIG.decisionsApiVersion,
  });
  return { configured: true, ai, decisionsAi };
}

/**
 * Wraps untrusted textbook text or student answers in an explicit delimited
 * data block so prompt-injection instructions inside documents are treated strictly as data.
 */
export function wrapUntrustedData(label: string, content: string, maxChars = 60_000): string {
  const safeLabel = label.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 40) || 'DATA';
  const clipped = String(content || '').slice(0, maxChars);
  return `<untrusted_${safeLabel}>\n${clipped}\n</untrusted_${safeLabel}>`;
}

export interface DecisionNoulQuestion {
  type: 'noul';
  instructions: string;
  criteria?: {
    true_description?: string;
    false_description?: string;
  };
}

export interface DecisionNoulResult {
  noul: number;
  confidence: number;
}

export async function runDecisionNoulBatch(
  bundle: GeminiClientBundle,
  input: string,
  questions: Record<string, DecisionNoulQuestion>
): Promise<Record<string, DecisionNoulResult>> {
  if (!bundle.decisionsAi) {
    throw new Error('GEMINI_API_KEY is not configured on this server.');
  }
  const res = await bundle.decisionsAi.decisions.create({
    model: MODEL_CONFIG.critic,
    api_version: MODEL_CONFIG.decisionsApiVersion,
    input,
    questions,
  });
  const out: Record<string, DecisionNoulResult> = {};
  const answers = res.answers || {};
  for (const [k, ans] of Object.entries(answers)) {
    if (ans && ans.type === 'noul') {
      out[k] = {
        noul: Number(ans.noul),
        confidence: Number(ans.confidence),
      };
    }
  }
  return out;
}

/**
 * Helper for structured JSON extraction via @google/genai Interactions API.
 * Strictly validates JSON parsing server-side before returning.
 */
export async function runStructuredInteraction<T>(
  bundle: GeminiClientBundle,
  opts: {
    model: string;
    systemInstruction: string;
    input: string;
    responseFormat: Record<string, unknown>;
  }
): Promise<T> {
  if (!bundle.ai) {
    throw new Error('GEMINI_API_KEY is not configured on this server.');
  }
  const interaction = await bundle.ai.interactions.create({
    model: opts.model,
    system_instruction: opts.systemInstruction,
    input: opts.input,
    response_format: opts.responseFormat,
  });

  // Extract text output across SDK output block shapes safely
  const outputs = (interaction as unknown as { outputs?: Array<{ type?: string; text?: string }> }).outputs || [];
  const textBlock = outputs.find((o) => o && typeof o.text === 'string');
  const raw =
    textBlock?.text ||
    (interaction as unknown as { text?: string }).text ||
    '';

  if (!raw.trim()) {
    throw new Error('Empty structured response from Gemini Interactions API.');
  }
  return JSON.parse(raw) as T;
}
