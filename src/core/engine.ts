import type {
  AchievementDef,
  ActiveRunItem,
  Checkpoint,
  CheckpointTopic,
  ConceptMasteryRecord,
  ConfidenceLevel,
  FrqAttempt,
  MasteryStage,
  Question,
  QuestionOverride,
  QuestionProgress,
  RunCountOption,
  ScopeImportance,
  StrictnessConfig,
  StrictnessPresetId,
  StudyContentMode,
  StudySession,
  TopicMetaEntry,
  TopicStatsRow,
  Workspace,
  WorkspaceSettings,
} from './types';
import { createInitialProgress } from './seed';

const DAY_MS = 86_400_000;

export const STRICTNESS_PRESETS: Record<StrictnessPresetId, StrictnessConfig> = {
  standard: {
    id: 'standard',
    label: 'Standard',
    description: 'Two correct reviews in a row to reach Mastered.',
    targetRetention: 0.9,
    passesToMaster: 2,
    requireHighConfidence: false,
    leechThreshold: 4,
    intervalScale: 1.0,
  },
  strict: {
    id: 'strict',
    label: 'Strict Exam',
    description: 'Three correct reviews in a row with tighter review intervals.',
    targetRetention: 0.95,
    passesToMaster: 3,
    requireHighConfidence: true,
    leechThreshold: 3,
    intervalScale: 0.78,
  },
  refresh: {
    id: 'refresh',
    label: 'Quick Refresh',
    description: 'One correct review to mark Mastered; lighter pacing for familiar material.',
    targetRetention: 0.82,
    passesToMaster: 1,
    requireHighConfidence: false,
    leechThreshold: 5,
    intervalScale: 1.25,
  },
};

export const RUN_COUNT_OPTIONS: Array<{ value: RunCountOption; label: string }> = [
  { value: 5, label: '5 questions' },
  { value: 10, label: '10 questions' },
  { value: 20, label: '20 questions' },
  { value: 50, label: '50 questions' },
  { value: 'all', label: 'All in scope' },
];

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = {
  defaultCount: 10,
  strictnessPreset: 'standard',
  targetRetentionOverride: null,
  passesToMasterOverride: null,
  leechThresholdOverride: null,
  confidenceEnabled: false,
  shuffleOptions: true,
  rotateVariants: true,
  idleTimeoutSec: 90,
  knownMixPct: 20,
  targetExamDate: null,
  examDate: null,
  baselineWpm: 220,
  smartConfidenceFade: true,
  blindRecallDefault: false,
  frqEnabled: true,
};

export function canShareWorkspace(ws: Workspace | null | undefined): boolean {
  if (!ws) return false;
  const origin = ws.settings?.packOrigin;
  return origin !== 'library' && origin !== 'shared_link' && origin !== 'imported';
}

/**
 * Canonical collision-free key for (chapter, topic) pairs across all views,
 * replacing the legacy `\\u0000` literal bug and cross-chapter topic merges.
 */
export function topicCompositeKey(chapter?: string | null, topic?: string | null): string {
  const ch = String(chapter || 'Unsorted').trim() || 'Unsorted';
  const tp = String(topic || 'General').trim() || 'General';
  return JSON.stringify([ch, tp]);
}

export function getQuestionConceptId(q: Pick<Question, 'conceptId' | 'chapter' | 'topic'>): string {
  const explicit = (q.conceptId || '').trim();
  return explicit || topicCompositeKey(q.chapter, q.topic);
}

export function overrideKey(questionId: string, variantIndex = -1): string {
  return `${questionId}::${variantIndex}`;
}

export const SCOPE_IMPORTANCE_LABELS: Record<ScopeImportance, string> = {
  core: 'Focus',
  glue: 'Light',
  skip: 'Hidden',
};

export function getScopeImportance(
  topicMeta: Record<string, TopicMetaEntry> | undefined,
  chapter?: string | null,
  topic?: string | null
): ScopeImportance {
  if (!topicMeta) return 'core';
  const ch = String(chapter || 'Unsorted').trim() || 'Unsorted';
  if (topic) {
    const tKey = topicCompositeKey(ch, topic);
    const tMeta = topicMeta[tKey];
    if (tMeta) return tMeta.importance;
  }
  const cMeta = topicMeta[ch];
  return cMeta ? cMeta.importance : 'core';
}

export function computeWordCount(questionText: string, options: string[]): number {
  const combined = `${questionText || ''} ${(options || []).join(' ')}`.trim();
  if (!combined) return 0;
  return combined.split(/\s+/).filter(Boolean).length;
}

export function computeExpectedSeconds(wordCount: number, baselineWpm = 220): number {
  const safeWpm = clamp(Number.isFinite(baselineWpm) ? baselineWpm : 220, 80, 500);
  const readingSeconds = (Math.max(0, wordCount) / safeWpm) * 60;
  // Add modest recall/decision overhead and clamp floor so tiny prompts never explode logRatio
  return Math.max(2.5, readingSeconds + 2.0);
}

export function computeLatencyLogRatio(
  activeSeconds: number,
  wordCount: number,
  baselineWpm = 220
): number {
  const clampedActive = clamp(Number.isFinite(activeSeconds) ? activeSeconds : 0.5, 0.5, 600);
  const expected = computeExpectedSeconds(wordCount, baselineWpm);
  return Number(Math.log(clampedActive / expected).toFixed(3));
}

export function updateBaselineWpm(
  currentBaseline: number,
  wordCount: number,
  activeSeconds: number,
  opts?: { correct?: boolean; paused?: boolean; latencyLogRatio?: number | null }
): number {
  const safeCurrent = clamp(Number.isFinite(currentBaseline) ? currentBaseline : 220, 80, 500);
  // Only calibrate reading speed from clean, unpaused, correct reads without long recall stalls
  if (opts?.correct === false || opts?.paused) return safeCurrent;
  if (typeof opts?.latencyLogRatio === 'number' && opts.latencyLogRatio > 0.9) return safeCurrent;
  if (wordCount < 6 || activeSeconds < 1.5 || activeSeconds > 60) return safeCurrent;
  const impliedReadSec = Math.max(1.0, activeSeconds - 2.0);
  const sampleWpm = clamp((wordCount / impliedReadSec) * 60, 80, 500);
  // Smooth trimmed exponential update (prevents one distracted tab from skewing baseline)
  const clampedSample = clamp(sampleWpm, safeCurrent * 0.65, safeCurrent * 1.45);
  return Math.round(safeCurrent * 0.85 + clampedSample * 0.15);
}

export function compressIntervalForExamDate(
  intervalDays: number,
  targetExamDate: string | null | undefined,
  nowMs = Date.now()
): number {
  if (!targetExamDate) return intervalDays;
  const examMs = Date.parse(`${targetExamDate}T23:59:59Z`);
  if (!Number.isFinite(examMs) || examMs <= nowMs) return intervalDays;
  const daysLeft = (examMs - nowMs) / DAY_MS;
  if (daysLeft <= 0.5) return Math.min(intervalDays, 0.25);
  // Cap so learners always get at least one spaced refresh before the exam
  const maxSafeInterval = Math.max(0.5, daysLeft * 0.72);
  return Math.min(intervalDays, maxSafeInterval);
}

/**
 * Deterministic stratified sampling across all 5 mastery stages:
 * guarantees at least 1 dot for every non-empty stage, capped at maxTotal (64).
 */
export function sampleStratified<T extends { id: string; stage: MasteryStage }>(
  items: T[],
  maxTotal = 64
): T[] {
  if (items.length <= maxTotal) return items;
  const stages: MasteryStage[] = ['due', 'learning', 'consolidating', 'mastered', 'unseen'];
  const buckets = new Map<MasteryStage, T[]>();
  for (const s of stages) buckets.set(s, []);
  for (const item of items) {
    buckets.get(item.stage)!.push(item);
  }
  const nonEmpty = stages.filter((s) => buckets.get(s)!.length > 0);
  const alloc = new Map<MasteryStage, number>();
  let allocated = 0;

  // Step 1: guarantee >= 1 per non-empty stage
  for (const s of nonEmpty) {
    alloc.set(s, 1);
    allocated += 1;
  }

  // Step 2: distribute remaining quota proportionally (largest remainder)
  const remaining = Math.max(0, maxTotal - allocated);
  const remainders: Array<{ stage: MasteryStage; frac: number }> = [];
  for (const s of nonEmpty) {
    const extraAvailable = buckets.get(s)!.length - 1;
    const share = (buckets.get(s)!.length / items.length) * remaining;
    const whole = Math.min(extraAvailable, Math.floor(share));
    alloc.set(s, (alloc.get(s) || 0) + whole);
    allocated += whole;
    if (extraAvailable > whole) {
      remainders.push({ stage: s, frac: share - whole });
    }
  }
  remainders.sort((a, b) => b.frac - a.frac);
  let left = maxTotal - allocated;
  let guard = 0;
  while (left > 0 && remainders.length > 0 && guard < maxTotal * 2) {
    for (const r of remainders) {
      if (left <= 0) break;
      const cur = alloc.get(r.stage) || 0;
      if (cur < buckets.get(r.stage)!.length) {
        alloc.set(r.stage, cur + 1);
        left -= 1;
      }
    }
    guard += 1;
  }

  // Step 3: pick evenly spaced items within each stage bucket
  const out: T[] = [];
  for (const s of stages) {
    const list = buckets.get(s)!;
    const take = alloc.get(s) || 0;
    if (take <= 0) continue;
    if (take >= list.length) {
      out.push(...list);
    } else {
      for (let i = 0; i < take; i++) {
        const idx = Math.floor((i * list.length) / take);
        out.push(list[idx]);
      }
    }
  }
  return out;
}

export function shouldPromptConfidence(
  progress: QuestionProgress,
  correct: boolean,
  config: StrictnessConfig,
  settings: WorkspaceSettings,
  latencyLogRatio: number | null,
  nowMs = Date.now()
): boolean {
  if (!settings.confidenceEnabled) return false;
  if (settings.smartConfidenceFade === false) return true;
  if (progress.seen === 0) return true; // first exposure
  const currentStage = getEffectiveStage(progress, config, nowMs, {
    confidenceEnabled: settings.confidenceEnabled,
  });
  if (!correct && (currentStage === 'consolidating' || currentStage === 'mastered')) {
    return true; // unexpected miss on consolidating/mastered item
  }
  if (correct && progress.consecutiveCorrect + 1 >= config.passesToMaster && currentStage !== 'mastered') {
    return true; // mastery graduation check
  }
  if (latencyLogRatio !== null && latencyLogRatio > 0.7) {
    return true; // fluency stall anomaly
  }
  return false;
}

export function shouldSuggestGist(
  recentResults: Array<{ chapter: string; topic: string; correct: boolean; latencyLogRatio?: number }>,
  chapter: string,
  topic: string
): boolean {
  const scoped = recentResults.filter((r) => r.chapter === chapter && r.topic === topic);
  if (scoped.length < 2) return false;
  const accuracy = scoped.filter((r) => r.correct).length / scoped.length;
  if (accuracy < 0.6) return true;
  const tail = scoped.slice(-2);
  if (tail.every((r) => typeof r.latencyLogRatio === 'number' && r.latencyLogRatio > 0.55)) {
    return true;
  }
  return false;
}

export function applyQuestionOverride(
  q: Question,
  overrides: Record<string, QuestionOverride> | undefined,
  variantIndex = -1
): {
  question: string;
  options: string[];
  optionExplanations?: string[];
  answer: number;
  explanation: string;
  citation?: Question['citation'];
  override?: QuestionOverride;
} {
  const variant = variantIndex >= 0 && q.variants[variantIndex] ? q.variants[variantIndex] : null;
  const ov = overrides?.[overrideKey(q.id, variantIndex)];
  const baseQ = variant ? variant.question : q.question;
  const baseOpts = variant ? variant.options : q.options;
  const baseOptExp = variant?.optionExplanations || (!variant ? q.optionExplanations : undefined);
  const baseAns = variant ? variant.answer : q.answer;
  const baseExp = variant?.explanation || q.explanation || '';

  if (!ov || ov.status === 'resolved') {
    return {
      question: baseQ,
      options: baseOpts,
      optionExplanations: baseOptExp,
      answer: baseAns,
      explanation: baseExp,
      citation: q.citation,
    };
  }
  const opts = Array.isArray(ov.options) && ov.options.length >= 2 ? ov.options : baseOpts;
  const ans =
    typeof ov.answer === 'number' && Number.isInteger(ov.answer) && ov.answer >= 0 && ov.answer < opts.length
      ? ov.answer
      : Math.min(baseAns, opts.length - 1);
  return {
    question: ov.question || baseQ,
    options: opts,
    optionExplanations: Array.isArray(ov.options) && ov.options.length >= 2 ? undefined : baseOptExp,
    answer: ans,
    explanation: ov.explanation !== undefined ? ov.explanation : baseExp,
    citation: ov.citation || q.citation,
    override: ov,
  };
}

export function resolveEffectiveConfig(
  settings: WorkspaceSettings,
  presetOverride?: StrictnessPresetId
): StrictnessConfig {
  const base = STRICTNESS_PRESETS[presetOverride || settings.strictnessPreset] || STRICTNESS_PRESETS.standard;
  return {
    ...base,
    targetRetention: presetOverride
      ? base.targetRetention
      : clamp(settings.targetRetentionOverride ?? base.targetRetention, 0.7, 0.98),
    passesToMaster: presetOverride
      ? base.passesToMaster
      : Math.round(clamp(settings.passesToMasterOverride ?? base.passesToMaster, 1, 5)),
    leechThreshold: presetOverride
      ? base.leechThreshold
      : Math.round(clamp(settings.leechThresholdOverride ?? base.leechThreshold, 2, 10)),
  };
}

export function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export function localDateKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0 min';
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return '<1 min';
  const minutes = Math.round(ms / 60_000);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`;
  return `${m} min`;
}

export function formatTimerClock(ms: number): string {
  const sec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function ensureProgress(p: Partial<QuestionProgress> | undefined): QuestionProgress {
  const base = createInitialProgress();
  if (!p || typeof p !== 'object') return base;
  return {
    ...base,
    ...p,
    stage: (['unseen', 'learning', 'consolidating', 'mastered', 'due'] as MasteryStage[]).includes(
      p.stage as MasteryStage
    )
      ? (p.stage as MasteryStage)
      : base.stage,
    stability: Number.isFinite(Number(p.stability)) ? Math.max(0, Number(p.stability)) : 0,
    difficulty: Number.isFinite(Number(p.difficulty)) ? clamp(Number(p.difficulty), 1, 10) : 5.0,
    reps: Math.max(0, Math.floor(Number(p.reps) || 0)),
    lapses: Math.max(0, Math.floor(Number(p.lapses) || 0)),
    consecutiveCorrect: Math.max(0, Math.floor(Number(p.consecutiveCorrect) || 0)),
    seen: Math.max(0, Math.floor(Number(p.seen) || 0)),
    correctCount: Math.max(0, Math.floor(Number(p.correctCount) || 0)),
    attemptCount: Math.max(0, Math.floor(Number(p.attemptCount) || 0)),
    avgActiveSeconds: Number.isFinite(Number(p.avgActiveSeconds)) ? Math.max(0, Number(p.avgActiveSeconds)) : 0,
    totalActiveSeconds: Number.isFinite(Number(p.totalActiveSeconds)) ? Math.max(0, Number(p.totalActiveSeconds)) : 0,
    lastVariantIndex: Number.isInteger(p.lastVariantIndex) ? Number(p.lastVariantIndex) : -2,
    recoveredFlag: Boolean(p.recoveredFlag),
    leechFlag: Boolean(p.leechFlag),
    leechAcknowledged: Boolean(p.leechAcknowledged),
    highConfMisses: Math.max(0, Math.floor(Number(p.highConfMisses) || 0)),
    lastLatencyRatio:
      p.lastLatencyRatio === null || p.lastLatencyRatio === undefined || !Number.isFinite(Number(p.lastLatencyRatio))
        ? null
        : Number(p.lastLatencyRatio),
    normalizedWordCount: Math.max(0, Math.floor(Number(p.normalizedWordCount) || 0)),
  };
}

/**
 * FSRS-inspired power forgetting curve: R(t, S) = (1 + (19/81) * (t / S))^-0.5
 * Drops cleanly to 0.90 when elapsed days === stability.
 * Crucially applies a sharp lapse penalty when the latest attempt was missed
 * so wrong answers never falsely display "99% recall" at t = 0.
 */
export function computeRetrievability(progress: QuestionProgress, nowMs = Date.now()): number {
  if (!progress.seen && !progress.recoveredFlag) return 0;
  if (!progress.lastReviewedAt || progress.stability <= 0) return 0.12;
  const elapsedDays = Math.max(0, (nowMs - Date.parse(progress.lastReviewedAt)) / DAY_MS);
  if (!Number.isFinite(elapsedDays)) return 0.12;
  const rawR = Math.pow(1 + (19 / 81) * (elapsedDays / progress.stability), -0.5);
  if (progress.consecutiveCorrect === 0 && !progress.recoveredFlag) {
    // Cap lapsed items low immediately after a miss, decaying further over time and repeat lapses
    const lapseCap = clamp(0.22 / (1 + Math.max(0, progress.lapses - 1) * 0.35), 0.04, 0.22);
    return clamp(rawR * lapseCap, 0.02, 0.22);
  }
  return clamp(rawR, 0.02, 0.99);
}

/**
 * Computes the interval (in days) at which retrievability reaches targetRetention.
 */
export function intervalForRetention(stabilityDays: number, targetRetention: number): number {
  const safeR = clamp(targetRetention, 0.7, 0.98);
  const factor = (81 / 19) * (Math.pow(safeR, -2) - 1);
  return Math.max(0.25, stabilityDays * factor);
}

/**
 * Decoupled monotonic stability graduation floor (days) per strictness preset.
 * Prevents intervalScale from inverting the mastery bar (Strict > Standard > Refresh).
 */
export function getMasteryStabilityFloor(config: StrictnessConfig): number {
  if (config.id === 'strict') return 3.5;
  if (config.id === 'refresh') return 2.0;
  return 3.0;
}

/**
 * Single source of truth for effective target retention across scope tiers.
 * Glue items use a slightly relaxed retention target instead of multiplying dueAt
 * independently of retrievability checks.
 */
export function getEffectiveTargetRetention(
  config: StrictnessConfig,
  importance?: ScopeImportance
): number {
  if (importance === 'glue') {
    return clamp(config.targetRetention - 0.05, 0.7, 0.98);
  }
  return clamp(config.targetRetention, 0.7, 0.98);
}

/**
 * Derives live mastery stage dynamically (so previously mastered cards automatically
 * surface as `due` once retrievability drops past effective target retention or dueAt arrives).
 */
export function getEffectiveStage(
  progress: QuestionProgress,
  config: StrictnessConfig,
  nowMs = Date.now(),
  opts?: { importance?: ScopeImportance; confidenceEnabled?: boolean }
): MasteryStage {
  if (progress.seen === 0 && !progress.recoveredFlag) return 'unseen';
  const r = computeRetrievability(progress, nowMs);
  const isDue = progress.dueAt ? Date.parse(progress.dueAt) <= nowMs : false;
  const effectiveRetention = getEffectiveTargetRetention(config, opts?.importance);
  const confidenceRequired = config.requireHighConfidence && opts?.confidenceEnabled !== false;
  const masteryFloor = getMasteryStabilityFloor(config);

  if (progress.consecutiveCorrect === 0 && !progress.recoveredFlag) {
    return progress.reps > 0 ? 'due' : 'learning';
  }

  const meetsMastery =
    progress.recoveredFlag ||
    (progress.consecutiveCorrect >= config.passesToMaster &&
      (!confidenceRequired || (progress.stability >= masteryFloor && progress.lastConfidence === 'sure')));

  if (meetsMastery) {
    if (isDue || r < effectiveRetention - 0.03) return 'due';
    return 'mastered';
  }

  if (isDue && progress.reps > 0) return 'due';
  if (progress.consecutiveCorrect >= 1) return 'consolidating';
  return 'learning';
}

export function getStageLabel(stage: MasteryStage): string {
  switch (stage) {
    case 'unseen':
      return 'New';
    case 'learning':
      return 'Learning';
    case 'consolidating':
      return 'Almost there';
    case 'mastered':
      return 'Mastered';
    case 'due':
      return 'Weak';
  }
}

export interface ReviewOutcome {
  progress: QuestionProgress;
  triggeredLeech: boolean;
  promotedToMastered: boolean;
  latencyLogRatio: number | null;
}

export interface ReviewExtras {
  wordCount?: number;
  baselineWpm?: number;
  importance?: ScopeImportance;
  targetExamDate?: string | null;
  usedBlindRecall?: boolean;
  switchedAnswer?: boolean;
  answerSwitches?: number;
  confidenceEnabled?: boolean;
}

/**
 * FSRS-inspired update step. Crucially fixes the legacy permanent struggle cap:
 * repeated successful recalls rebuild stability smoothly while lapses only
 * reset the current interval proportional to difficulty.
 */
export function applyReview(
  current: QuestionProgress,
  correct: boolean,
  activeSeconds: number,
  confidence: ConfidenceLevel | null,
  config: StrictnessConfig,
  nowDate = new Date(),
  extras: ReviewExtras = {}
): ReviewOutcome {
  const prev = ensureProgress(current);
  const nowIso = nowDate.toISOString();
  const safeSeconds = clamp(Number.isFinite(activeSeconds) ? activeSeconds : 0, 0.5, 600);
  const stageOpts = {
    importance: extras.importance,
    confidenceEnabled: extras.confidenceEnabled,
  };

  const prevStage = getEffectiveStage(prev, config, nowDate.getTime(), stageOpts);
  const wasMastered = prevStage === 'mastered';
  const prevTotalSeen = prev.seen;

  const seen = prev.seen + 1;
  const attemptCount = prev.attemptCount + 1;
  const correctCount = prev.correctCount + (correct ? 1 : 0);
  const totalActiveSeconds = prev.totalActiveSeconds + safeSeconds;
  const avgActiveSeconds = prevTotalSeen > 0
    ? (prev.avgActiveSeconds * prevTotalSeen + safeSeconds) / seen
    : safeSeconds;

  const wordCount = extras.wordCount ?? prev.normalizedWordCount;
  const latencyLogRatio =
    wordCount > 0 ? computeLatencyLogRatio(safeSeconds, wordCount, extras.baselineWpm ?? 220) : null;

  let reps = prev.reps;
  let lapses = prev.lapses;
  let highConfMisses = prev.highConfMisses;
  let consecutiveCorrect = prev.consecutiveCorrect;
  let difficulty = prev.difficulty;
  let stability = prev.stability;

  // Preserve prior confidence when smart fade-out skips prompting (confidence === null),
  // and infer grade on fluent skipped hits rather than silently downgrading to 'unsure'.
  const inferredCorrectConf: ConfidenceLevel =
    prev.lastConfidence === 'sure' ||
    (latencyLogRatio !== null && latencyLogRatio <= 0.15 && prev.consecutiveCorrect >= 1 && !extras.switchedAnswer)
      ? 'sure'
      : 'unsure';
  const conf: ConfidenceLevel = confidence ?? (correct ? inferredCorrectConf : 'unsure');
  const nextLastConfidence: ConfidenceLevel | null = confidence ?? prev.lastConfidence;
  const grade = !correct ? 1 : conf === 'guess' ? 2 : conf === 'unsure' ? 3 : 4;
  const isHighConfMiss = !correct && confidence === 'sure';

  if (!correct) {
    lapses += 1;
    consecutiveCorrect = 0;
    if (isHighConfMiss) {
      // Stronger stability/decay penalty on overconfident misses (hypercorrection signal)
      highConfMisses += 1;
      difficulty = clamp(difficulty + 1.1, 1.0, 10.0);
      stability = prev.stability > 0 ? Math.max(0.25, prev.stability * 0.16) : 0.25;
    } else {
      difficulty = clamp(difficulty + 0.65, 1.0, 10.0);
      stability = prev.stability > 0 ? Math.max(0.4, prev.stability * 0.28) : 0.4;
    }
  } else {
    reps += 1;
    // Strict exam mode treats guesses as fragile recall (doesn't advance mastery streak alone)
    if (config.requireHighConfidence && extras.confidenceEnabled !== false && conf === 'guess') {
      consecutiveCorrect = Math.max(0, prev.consecutiveCorrect);
    } else {
      consecutiveCorrect = prev.consecutiveCorrect + 1;
    }

    if (grade === 2) {
      difficulty = clamp(difficulty + 0.15, 1.0, 10.0);
    } else if (grade === 3) {
      difficulty = clamp(difficulty - 0.1, 1.0, 10.0);
    } else {
      difficulty = clamp(difficulty - 0.35, 1.0, 10.0);
    }

    if (prev.stability <= 0) {
      const initBase = grade === 2 ? 0.7 : grade === 3 ? 2.1 : 4.2;
      stability = initBase * config.intervalScale;
    } else {
      const rNow = computeRetrievability(prev, nowDate.getTime());
      const diffFactor = 1.0 + (10 - difficulty) * 0.14;
      const gradeFactor = grade === 2 ? 0.65 : grade === 3 ? 1.0 : 1.38;
      // Cap overdue spacing bonus so lucky guesses on stale items cannot explode stability
      const spacingBonus =
        grade === 2 || extras.switchedAnswer
          ? 1.0
          : clamp(1 + (1 - rNow) * 0.65, 1.0, 1.45);
      // Dampen intervalScale on subsequent reps so it doesn't double-compound with targetRetention
      const growthScale = clamp(1 + (config.intervalScale - 1) * 0.4, 0.85, 1.15);
      const growth = Math.max(1.15, diffFactor * gradeFactor * spacingBonus * growthScale);
      stability = clamp(prev.stability * growth, 0.5, 365);
    }
  }

  const effectiveTargetRetention = getEffectiveTargetRetention(config, extras.importance);
  let nextIntervalDays = correct
    ? intervalForRetention(stability, effectiveTargetRetention)
    : Math.max(0.02, (isHighConfMiss ? 0.18 : 0.25) * (1 / (1 + lapses * 0.2)));

  if (correct && extras.targetExamDate) {
    nextIntervalDays = compressIntervalForExamDate(nextIntervalDays, extras.targetExamDate, nowDate.getTime());
  }

  const dueAt = new Date(nowDate.getTime() + nextIntervalDays * DAY_MS).toISOString();

  const tempProgress: QuestionProgress = {
    ...prev,
    stability: Number(stability.toFixed(3)),
    difficulty: Number(difficulty.toFixed(2)),
    reps,
    lapses,
    consecutiveCorrect,
    seen,
    correctCount,
    attemptCount,
    lastReviewedAt: nowIso,
    dueAt,
    avgActiveSeconds: Number(avgActiveSeconds.toFixed(2)),
    totalActiveSeconds: Number(totalActiveSeconds.toFixed(2)),
    firstSeenAt: prev.firstSeenAt || nowIso,
    recoveredFlag: false, // real review supersedes recovery flag
    lastConfidence: nextLastConfidence,
    highConfMisses,
    lastLatencyRatio: latencyLogRatio,
    normalizedWordCount: wordCount,
  };

  const nextStage = getEffectiveStage(tempProgress, config, nowDate.getTime(), stageOpts);
  const promotedToMastered = !wasMastered && nextStage === 'mastered';

  const leechFlag = lapses >= config.leechThreshold && nextStage !== 'mastered';
  const triggeredLeech = !prev.leechFlag && leechFlag;

  const finalProgress: QuestionProgress = {
    ...tempProgress,
    stage: nextStage,
    firstMasteredAt: prev.firstMasteredAt || (nextStage === 'mastered' ? nowIso : null),
    attemptsToMastery: prev.attemptsToMastery ?? (nextStage === 'mastered' ? attemptCount : null),
    secondsToMastery: prev.secondsToMastery ?? (nextStage === 'mastered' ? totalActiveSeconds : null),
    leechFlag,
    leechAcknowledged:
      nextStage === 'mastered' ? false : !correct ? false : prev.leechAcknowledged,
  };

  return { progress: finalProgress, triggeredLeech, promotedToMastered, latencyLogRatio };
}

export function applyConceptReview(
  existing: ConceptMasteryRecord | undefined,
  params: {
    conceptId: string;
    chapter: string;
    topic: string;
    correct: boolean;
    confidence: ConfidenceLevel | null;
    latencyLogRatio: number | null;
    usedBlindRecall?: boolean;
    switchedAnswer?: boolean;
    importance?: ScopeImportance;
    config: StrictnessConfig;
    nowDate?: Date;
  }
): ConceptMasteryRecord {
  const nowDate = params.nowDate || new Date();
  const nowMs = nowDate.getTime();
  const nowIso = nowDate.toISOString();
  const prev: ConceptMasteryRecord = existing || {
    conceptId: params.conceptId,
    chapter: params.chapter,
    topic: params.topic,
    stability: 0,
    difficulty: 5.0,
    retrievabilityCache: 0,
    reps: 0,
    lapses: 0,
    highConfMisses: 0,
    cueDependenceScore: 0,
    avgLatencyLogRatio: 0,
    lastReviewedAt: null,
    dueAt: null,
    updatedAt: nowIso,
  };

  let reps = prev.reps;
  let lapses = prev.lapses;
  let highConfMisses = prev.highConfMisses;
  let difficulty = prev.difficulty;
  let stability = prev.stability;

  const isHighConfMiss = !params.correct && params.confidence === 'sure';
  const conf: ConfidenceLevel =
    params.confidence ??
    (params.correct
      ? params.latencyLogRatio !== null && params.latencyLogRatio <= 0.15 && !params.switchedAnswer
        ? 'sure'
        : 'unsure'
      : 'unsure');
  const grade = !params.correct ? 1 : conf === 'guess' ? 2 : conf === 'unsure' ? 3 : 4;

  const prevR =
    prev.lastReviewedAt && prev.stability > 0
      ? clamp(
          Math.pow(1 + (19 / 81) * (Math.max(0, (nowMs - Date.parse(prev.lastReviewedAt)) / DAY_MS) / prev.stability), -0.5),
          0.02,
          0.99
        )
      : 0;

  if (!params.correct) {
    lapses += 1;
    if (isHighConfMiss) {
      highConfMisses += 1;
      difficulty = clamp(difficulty + 1.1, 1.0, 10.0);
      stability = prev.stability > 0 ? Math.max(0.25, prev.stability * 0.16) : 0.25;
    } else {
      difficulty = clamp(difficulty + 0.65, 1.0, 10.0);
      stability = prev.stability > 0 ? Math.max(0.4, prev.stability * 0.28) : 0.4;
    }
  } else {
    reps += 1;
    if (grade === 2) {
      difficulty = clamp(difficulty + 0.15, 1.0, 10.0);
    } else if (grade === 3) {
      difficulty = clamp(difficulty - 0.1, 1.0, 10.0);
    } else {
      difficulty = clamp(difficulty - 0.35, 1.0, 10.0);
    }

    if (prev.stability <= 0) {
      const initBase = grade === 2 ? 0.7 : grade === 3 ? 2.1 : 4.2;
      stability = initBase * params.config.intervalScale;
    } else {
      const diffFactor = 1.0 + (10 - difficulty) * 0.14;
      const gradeFactor = grade === 2 ? 0.65 : grade === 3 ? 1.0 : 1.38;
      const spacingBonus =
        grade === 2 || params.switchedAnswer
          ? 1.0
          : clamp(1 + (1 - prevR) * 0.65, 1.0, 1.45);
      const growthScale = clamp(1 + (params.config.intervalScale - 1) * 0.4, 0.85, 1.15);
      const growth = Math.max(1.15, diffFactor * gradeFactor * spacingBonus * growthScale);
      stability = clamp(prev.stability * growth, 0.5, 365);
    }
  }

  const effectiveTargetRetention = getEffectiveTargetRetention(params.config, params.importance);
  const nextIntervalDays = params.correct
    ? intervalForRetention(stability, effectiveTargetRetention)
    : Math.max(0.02, (isHighConfMiss ? 0.18 : 0.25) * (1 / (1 + lapses * 0.2)));
  const dueAt = new Date(nowMs + nextIntervalDays * DAY_MS).toISOString();

  const prevObs = prev.reps + prev.lapses;
  const avgLatencyLogRatio =
    params.latencyLogRatio !== null
      ? Number(
          (
            prevObs > 0
              ? (prev.avgLatencyLogRatio * Math.min(prevObs, 12) + params.latencyLogRatio) /
                (Math.min(prevObs, 12) + 1)
              : params.latencyLogRatio
          ).toFixed(3)
        )
      : prev.avgLatencyLogRatio;

  let cueDependenceScore = prev.cueDependenceScore;
  if (params.usedBlindRecall) {
    cueDependenceScore = params.correct
      ? Math.max(0, Number((cueDependenceScore - 0.15).toFixed(3)))
      : Math.min(1, Number((cueDependenceScore + 0.35).toFixed(3)));
  } else if (params.switchedAnswer) {
    cueDependenceScore = params.correct
      ? Math.min(1, Number((cueDependenceScore + 0.04).toFixed(3)))
      : Math.min(1, Number((cueDependenceScore + 0.12).toFixed(3)));
  }

  const retrievabilityCache = params.correct
    ? clamp(
        Math.pow(1 + (19 / 81) * (0 / Math.max(0.01, stability)), -0.5),
        0.02,
        0.99
      )
    : clamp(0.22 / (1 + Math.max(0, lapses - 1) * 0.35), 0.04, 0.22);

  return {
    conceptId: params.conceptId,
    chapter: params.chapter,
    topic: params.topic,
    stability: Number(stability.toFixed(3)),
    difficulty: Number(difficulty.toFixed(2)),
    retrievabilityCache: Number(retrievabilityCache.toFixed(4)),
    reps,
    lapses,
    highConfMisses,
    cueDependenceScore,
    avgLatencyLogRatio,
    lastReviewedAt: nowIso,
    dueAt,
    updatedAt: nowIso,
  };
}

/**
 * Applies partial credit from an atomic FRQ rubric attempt directly into concept_mastery
 * without polluting MCQ accuracy stats. Partial recall (0.26–0.69) updates stability and
 * difficulty proportionally WITHOUT recording a full lapse.
 */
export function applyFrqConceptReview(
  existing: ConceptMasteryRecord | undefined,
  params: {
    conceptId: string;
    chapter: string;
    topic: string;
    earnedRatio: number; // 0..1
    importance?: ScopeImportance;
    config: StrictnessConfig;
    nowDate?: Date;
  }
): ConceptMasteryRecord {
  const nowDate = params.nowDate || new Date();
  const nowIso = nowDate.toISOString();
  const ratio = clamp(Number.isFinite(params.earnedRatio) ? params.earnedRatio : 0, 0, 1);

  // Partial credit band: gently adjust stability/difficulty without incrementing lapses
  if (ratio > 0.25 && ratio < 0.7) {
    const prev: ConceptMasteryRecord = existing || {
      conceptId: params.conceptId,
      chapter: params.chapter,
      topic: params.topic,
      stability: 0.8,
      difficulty: 5.0,
      retrievabilityCache: 0.5,
      reps: 0,
      lapses: 0,
      highConfMisses: 0,
      cueDependenceScore: 0,
      avgLatencyLogRatio: 0,
      lastReviewedAt: null,
      dueAt: null,
      updatedAt: nowIso,
    };
    const baseStability = prev.stability > 0 ? prev.stability : 0.8;
    const softenedStability = Number(
      clamp(baseStability * (0.78 + ratio * 0.35), 0.35, 365).toFixed(3)
    );
    const difficulty = Number(clamp(prev.difficulty + (0.7 - ratio) * 0.6, 1, 10).toFixed(2));
    const effectiveTargetRetention = getEffectiveTargetRetention(params.config, params.importance);
    const nextIntervalDays = intervalForRetention(softenedStability, effectiveTargetRetention);
    return {
      ...prev,
      stability: softenedStability,
      difficulty,
      retrievabilityCache: Number(clamp(ratio, 0.25, 0.72).toFixed(4)),
      lastReviewedAt: nowIso,
      dueAt: new Date(nowDate.getTime() + nextIntervalDays * DAY_MS).toISOString(),
      updatedAt: nowIso,
    };
  }

  const correct = ratio >= 0.7;
  const conf: ConfidenceLevel = ratio >= 0.9 ? 'sure' : ratio >= 0.5 ? 'unsure' : 'guess';
  return applyConceptReview(existing, {
    conceptId: params.conceptId,
    chapter: params.chapter,
    topic: params.topic,
    correct,
    confidence: conf,
    latencyLogRatio: null,
    importance: params.importance,
    config: params.config,
    nowDate,
  });
}

export function deriveConceptMasteryMap(
  ws: Workspace,
  nowMs = Date.now()
): Record<string, ConceptMasteryRecord> {
  const out: Record<string, ConceptMasteryRecord> = { ...(ws.conceptMastery || {}) };
  const groups = new Map<string, Question[]>();
  for (const q of ws.questions) {
    const cid = getQuestionConceptId(q);
    if (!groups.has(cid)) groups.set(cid, []);
    groups.get(cid)!.push(q);
  }
  for (const [cid, items] of groups) {
    if (out[cid]) continue;
    const real = items.filter((q) => !q.progress.recoveredFlag);
    const totalReps = real.reduce((n, q) => n + q.progress.reps, 0);
    const totalLapses = real.reduce((n, q) => n + q.progress.lapses, 0);
    const highConfMisses = real.reduce((n, q) => n + (q.progress.highConfMisses || 0), 0);
    const avgStab = real.length ? real.reduce((n, q) => n + q.progress.stability, 0) / real.length : 0;
    const avgDiff = real.length ? real.reduce((n, q) => n + q.progress.difficulty, 0) / real.length : 5.0;
    const avgR = real.length
      ? real.reduce((n, q) => n + computeRetrievability(q.progress, nowMs), 0) / real.length
      : 0;
    const latItems = real.filter((q) => typeof q.progress.lastLatencyRatio === 'number');
    const avgLat = latItems.length
      ? latItems.reduce((n, q) => n + (q.progress.lastLatencyRatio || 0), 0) / latItems.length
      : 0;
    const lastRev =
      real
        .map((q) => q.progress.lastReviewedAt)
        .filter(Boolean)
        .sort()
        .pop() || null;
    const nextDue =
      real
        .map((q) => q.progress.dueAt)
        .filter(Boolean)
        .sort()[0] || null;

    out[cid] = {
      conceptId: cid,
      chapter: items[0].chapter || 'Unsorted',
      topic: items[0].topic || 'General',
      stability: Number(avgStab.toFixed(3)),
      difficulty: Number(avgDiff.toFixed(2)),
      retrievabilityCache: Number(avgR.toFixed(4)),
      reps: totalReps,
      lapses: totalLapses,
      highConfMisses,
      cueDependenceScore: 0,
      avgLatencyLogRatio: Number(avgLat.toFixed(3)),
      lastReviewedAt: lastRev,
      dueAt: nextDue,
      updatedAt: new Date(nowMs).toISOString(),
    };
  }
  return out;
}

export function computeFrqAttemptRatio(attempt: FrqAttempt): number {
  return attempt.totalWeight > 0 ? clamp(attempt.earnedWeight / attempt.totalWeight, 0, 1) : 0;
}

/**
 * Picks next presentation variant round-robin and shuffles options cleanly.
 */
export function buildRunItem(
  q: Question,
  settings: WorkspaceSettings,
  overrides?: Record<string, QuestionOverride>
): { item: ActiveRunItem; nextVariantIndex: number } {
  const variantCount = (q.variants || []).length;
  let variantIndex = -1;
  if (variantCount > 0 && settings.rotateVariants) {
    // Round-robin cycle through [-1, 0, ..., variantCount-1]
    const totalChoices = variantCount + 1;
    const prevSlot = q.progress.lastVariantIndex >= -1 ? q.progress.lastVariantIndex + 1 : -1;
    const nextSlot = prevSlot < 0 ? 0 : (prevSlot + 1) % totalChoices;
    variantIndex = nextSlot - 1;
  }

  const resolved = applyQuestionOverride(q, overrides, variantIndex);
  const sourceOptions = resolved.options;
  const sourceAnswer = resolved.answer;

  const order = sourceOptions.map((_, i) => i);
  if (settings.shuffleOptions && order.length > 1) {
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
  }

  const shuffledOptExps =
    resolved.optionExplanations && resolved.optionExplanations.length === sourceOptions.length
      ? order.map((idx) => resolved.optionExplanations![idx])
      : undefined;

  return {
    item: {
      questionId: q.id,
      variantIndex,
      optionOrder: order,
      question: resolved.question,
      options: order.map((idx) => sourceOptions[idx]),
      optionExplanations: shuffledOptExps,
      answer: order.indexOf(sourceAnswer),
      explanation: resolved.explanation,
      citation: resolved.citation,
    },
    nextVariantIndex: variantIndex,
  };
}

function computeConceptRiskScore(
  q: Question,
  concept: ConceptMasteryRecord | undefined,
  nowMs: number
): number {
  let risk = 0;
  if (concept) {
    const conceptR =
      concept.lastReviewedAt && concept.stability > 0
        ? clamp(
            Math.pow(
              1 + (19 / 81) * (Math.max(0, (nowMs - Date.parse(concept.lastReviewedAt)) / DAY_MS) / concept.stability),
              -0.5
            ),
            0.02,
            0.99
          )
        : 0.5;
    risk += (1 - conceptR) * 0.6;
    if (concept.dueAt && Date.parse(concept.dueAt) <= nowMs) {
      risk += 0.35;
    }
    risk += clamp(concept.avgLatencyLogRatio || 0, 0, 1.0) * 0.35;
    risk += clamp(concept.cueDependenceScore || 0, 0, 1.0) * 0.3;
    risk += Math.min(0.4, ((concept.highConfMisses || 0) + (q.progress.highConfMisses || 0)) * 0.15);
  } else {
    risk += Math.min(0.4, (q.progress.highConfMisses || 0) * 0.15);
    if (typeof q.progress.lastLatencyRatio === 'number') {
      risk += clamp(q.progress.lastLatencyRatio, 0, 1.0) * 0.25;
    }
  }
  return Number(risk.toFixed(4));
}

/**
 * Greedily orders selected questions so identical conceptIds never appear back-to-back
 * when an alternative concept is available, preserving priority order otherwise.
 */
function spreadByConcept(items: Question[]): Question[] {
  if (items.length <= 2) return items;
  const remaining = [...items];
  const out: Question[] = [remaining.shift()!];
  while (remaining.length > 0) {
    const prevConcept = getQuestionConceptId(out[out.length - 1]);
    const diffIdx = remaining.findIndex((q) => getQuestionConceptId(q) !== prevConcept);
    if (diffIdx >= 0) {
      out.push(remaining.splice(diffIdx, 1)[0]);
    } else {
      out.push(remaining.shift()!);
    }
  }
  return out;
}

export function selectQuestionsForRun(
  questions: Question[],
  settings: WorkspaceSettings,
  options: {
    chapters?: string[];
    topic?: string;
    questionIds?: string[];
    prioritizeUnmastered?: boolean;
    count: RunCountOption;
    mode: 'targeted' | 'comprehensive' | 'timeboxed';
    presetOverride?: StrictnessPresetId;
    avoidFirstId?: string;
    topicMeta?: Record<string, TopicMetaEntry>;
    conceptMastery?: Record<string, ConceptMasteryRecord>;
    includeSkipped?: boolean;
  }
): Question[] {
  const config = resolveEffectiveConfig(settings, options.presetOverride);
  const now = Date.now();
  const chapters = options.chapters || [];
  const topic = options.topic || '';

  if (options.questionIds && options.questionIds.length > 0) {
    const byId = new Map(questions.map((q) => [q.id, q]));
    const ordered = options.questionIds
      .map((id) => byId.get(id))
      .filter((q): q is Question => Boolean(q));
    if (ordered.length > 0) return ordered;
  }

  let pool = questions.filter((q) => {
    const ch = q.chapter || 'Unsorted';
    const tp = q.topic || 'General';
    if (chapters.length > 0 && !chapters.includes(ch)) return false;
    if (topic && tp !== topic) return false;
    if (!options.includeSkipped && getScopeImportance(options.topicMeta, ch, tp) === 'skip') {
      return false;
    }
    return true;
  });

  if (!pool.length) return [];

  if (options.prioritizeUnmastered) {
    const unmastered = pool.filter((q) => {
      const importance = getScopeImportance(options.topicMeta, q.chapter, q.topic);
      const stage = getEffectiveStage(q.progress, config, now, {
        importance,
        confidenceEnabled: settings.confidenceEnabled,
      });
      return stage !== 'mastered';
    });
    if (unmastered.length > 0) {
      pool = unmastered;
    }
  }

  const targetCount =
    options.mode === 'timeboxed' || options.count === 'all'
      ? pool.length
      : Math.min(Number(options.count) || 10, pool.length);

  const stagePriority: Record<MasteryStage, number> = {
    due: 0,
    learning: 1,
    unseen: 2,
    consolidating: 3,
    mastered: 4,
  };

  const ranked = pool
    .map((q) => {
      const importance = getScopeImportance(options.topicMeta, q.chapter, q.topic);
      const stage = getEffectiveStage(q.progress, config, now, {
        importance,
        confidenceEnabled: settings.confidenceEnabled,
      });
      const r = computeRetrievability(q.progress, now);
      const dueMs = q.progress.dueAt ? Date.parse(q.progress.dueAt) : 0;
      const conceptId = getQuestionConceptId(q);
      const risk = computeConceptRiskScore(q, options.conceptMastery?.[conceptId], now);
      return { q, stage, r, dueMs, importance, risk };
    })
    .sort((a, b) => {
      if (options.mode === 'comprehensive') {
        if (Math.abs(a.risk - b.risk) > 0.25) return b.risk - a.risk;
        return a.r - b.r || a.dueMs - b.dueMs;
      }
      const pDiff = stagePriority[a.stage] - stagePriority[b.stage];
      if (pDiff !== 0) return pDiff;
      // Core items always precede Glue items within same stage band
      const impDiff = (a.importance === 'core' ? 0 : 1) - (b.importance === 'core' ? 0 : 1);
      if (impDiff !== 0) return impDiff;
      // Concept risk (FRQ misses, fluency stalls, cue dependence, high-conf misses) steers queue
      if (Math.abs(a.risk - b.risk) > 0.15) return b.risk - a.risk;
      if (a.r !== b.r) return a.r - b.r;
      return a.dueMs - b.dueMs;
    });

  let selected: Question[];
  if (options.mode === 'targeted' && targetCount < pool.length) {
    const coreRanked = ranked.filter((x) => x.importance === 'core');
    const glueRanked = ranked.filter((x) => x.importance === 'glue');
    const maxGlueSlots = Math.max(0, Math.floor(targetCount * 0.15));

    // Reserve up to 15% of targeted slots for Glue, rest Core (filling from Glue only if Core runs out)
    const activeCore = coreRanked.filter((x) => x.stage !== 'mastered');
    const masteredCore = coreRanked.filter((x) => x.stage === 'mastered');
    const desiredMastered =
      settings.knownMixPct > 0
        ? Math.min(masteredCore.length, Math.round((targetCount * settings.knownMixPct) / 100))
        : 0;

    const chosen: Question[] = [];
    const used = new Set<string>();
    const add = (list: typeof ranked, limit: number) => {
      let added = 0;
      for (const item of list) {
        if (chosen.length >= targetCount || added >= limit) break;
        if (!used.has(item.q.id)) {
          used.add(item.q.id);
          chosen.push(item.q);
          added += 1;
        }
      }
    };

    const glueTake = Math.min(glueRanked.length, maxGlueSlots);
    const coreActiveTake = Math.max(0, targetCount - desiredMastered - glueTake);
    add(activeCore, coreActiveTake);
    add(masteredCore, desiredMastered);
    add(glueRanked, glueTake);
    // Backfill if Core pool smaller than target
    add(coreRanked, targetCount - chosen.length);
    add(glueRanked, targetCount - chosen.length);
    selected = chosen;
  } else {
    selected = ranked.slice(0, targetCount).map((x) => x.q);
  }

  // Spread same-concept items apart to prevent short-term priming inflation
  selected = spreadByConcept(selected);

  // Prevent immediate back-to-back repeat when looping in timeboxed mode
  if (options.avoidFirstId && selected.length > 1 && selected[0].id === options.avoidFirstId) {
    const swapped = [...selected];
    const swapIdx = swapped.findIndex((q, i) => i > 0 && q.id !== options.avoidFirstId);
    if (swapIdx > 0) {
      [swapped[0], swapped[swapIdx]] = [swapped[swapIdx], swapped[0]];
    }
    return swapped;
  }

  return selected;
}

export function computeStreakStats(sessions: StudySession[]): { current: number; best: number; studyDays: number } {
  const ordinals = new Set<number>();
  for (const s of sessions) {
    const key = s.localDateKey || (s.completedAt ? localDateKey(new Date(s.completedAt)) : '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
    const ord = Math.floor(Date.parse(`${key}T00:00:00Z`) / DAY_MS);
    if (Number.isFinite(ord)) ordinals.add(ord);
  }
  const todayOrd = Math.floor(Date.parse(`${localDateKey(new Date())}T00:00:00Z`) / DAY_MS);
  let cursor = ordinals.has(todayOrd) ? todayOrd : todayOrd - 1;
  let current = 0;
  while (ordinals.has(cursor)) {
    current++;
    cursor--;
  }
  const sorted = [...ordinals].sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  let prev: number | null = null;
  for (const ord of sorted) {
    run = prev !== null && ord === prev + 1 ? run + 1 : 1;
    if (run > best) best = run;
    prev = ord;
  }
  return { current, best, studyDays: ordinals.size };
}

export interface AggregateStats {
  sessionCount: number;
  totalAnswers: number;
  correctAnswers: number;
  accuracyPct: number;
  totalDurationMs: number;
  todayDurationMs: number;
  stageCounts: Record<MasteryStage, number>;
  realStageCounts: Record<MasteryStage, number>; // strictly excludes recoveredFlag items
  recoveredCount: number;
  skippedCount: number;
  leechCount: number;
  streak: { current: number; best: number; studyDays: number };
}

/**
 * Strictly real-practice stats: recovery events are NEVER included in realStageCounts,
 * accuracy, streaks, or achievements. Sums exact integer counts to prevent rounding drift.
 */
export function computeAggregateStats(ws: Workspace, nowMs = Date.now()): AggregateStats {
  const config = resolveEffectiveConfig(ws.settings);
  const sessions = ws.sessions || [];
  const totalAnswers = sessions.reduce((n, s) => n + (s.totalCount || 0), 0);
  const correctAnswers = sessions.reduce((n, s) => n + (s.correctCount || 0), 0);
  const totalDurationMs = sessions.reduce((n, s) => n + (s.activeDurationMs || 0), 0);
  const todayKey = localDateKey(new Date(nowMs));
  const todayDurationMs = sessions
    .filter((s) => s.localDateKey === todayKey)
    .reduce((n, s) => n + (s.activeDurationMs || 0), 0);

  const stageCounts: Record<MasteryStage, number> = {
    unseen: 0,
    learning: 0,
    consolidating: 0,
    mastered: 0,
    due: 0,
  };
  const realStageCounts: Record<MasteryStage, number> = {
    unseen: 0,
    learning: 0,
    consolidating: 0,
    mastered: 0,
    due: 0,
  };
  let leechCount = 0;
  let recoveredCount = 0;
  let skippedCount = 0;
  for (const q of ws.questions) {
    const importance = getScopeImportance(ws.topicMeta, q.chapter, q.topic);
    if (importance === 'skip') {
      skippedCount += 1;
      continue;
    }
    const stage = getEffectiveStage(q.progress, config, nowMs, {
      importance,
      confidenceEnabled: ws.settings.confidenceEnabled,
    });
    stageCounts[stage] += 1;
    if (q.progress.recoveredFlag) {
      recoveredCount += 1;
    } else {
      realStageCounts[stage] += 1;
    }
    if (q.progress.leechFlag && stage !== 'mastered') leechCount += 1;
  }

  return {
    sessionCount: sessions.length,
    totalAnswers,
    correctAnswers,
    accuracyPct: totalAnswers > 0 ? Math.round((correctAnswers / totalAnswers) * 100) : 0,
    totalDurationMs,
    todayDurationMs,
    stageCounts,
    realStageCounts,
    recoveredCount,
    skippedCount,
    leechCount,
    streak: computeStreakStats(sessions),
  };
}

export function computeTopicStats(ws: Workspace, nowMs = Date.now()): TopicStatsRow[] {
  const config = resolveEffectiveConfig(ws.settings);
  const groups = new Map<string, { chapter: string; topic: string; items: Question[] }>();
  for (const q of ws.questions) {
    const chapter = q.chapter || 'Unsorted';
    const topic = q.topic || 'General';
    const key = topicCompositeKey(chapter, topic);
    if (!groups.has(key)) groups.set(key, { chapter, topic, items: [] });
    groups.get(key)!.items.push(q);
  }

  // Fallback global avg seconds per answer from real sessions only
  const realSessions = ws.sessions || [];
  const globalAns = realSessions.reduce((n, s) => n + s.totalCount, 0);
  const globalMs = realSessions.reduce((n, s) => n + s.activeDurationMs, 0);
  const globalFallbackSec = globalAns > 0 ? clamp(globalMs / globalAns / 1000, 5, 120) : 25;

  const rows: TopicStatsRow[] = [];
  for (const [key, g] of groups) {
    const counts: Record<MasteryStage, number> = {
      unseen: 0,
      learning: 0,
      consolidating: 0,
      mastered: 0,
      due: 0,
    };
    let rSum = 0;
    let dSum = 0;
    let leechCount = 0;
    let totalLapses = 0;
    let onePassCount = 0;

    const realTimed = g.items.filter((q) => !q.progress.recoveredFlag && q.progress.avgActiveSeconds > 0);
    const avgActiveSeconds = realTimed.length
      ? realTimed.reduce((n, q) => n + q.progress.avgActiveSeconds, 0) / realTimed.length
      : globalFallbackSec;

    const learned = g.items.filter(
      (q) => !q.progress.recoveredFlag && q.progress.attemptsToMastery && q.progress.attemptsToMastery > 0
    );
    const avgAttemptsToMaster = learned.length
      ? learned.reduce((n, q) => n + (q.progress.attemptsToMastery || 0), 0) / learned.length
      : null;
    const avgSecondsToFirstMaster = learned.length
      ? learned.reduce((n, q) => n + (q.progress.secondsToMastery || 0), 0) / learned.length
      : null;

    const rowImportance = getScopeImportance(ws.topicMeta, g.chapter, g.topic);
    for (const q of g.items) {
      const stage = getEffectiveStage(q.progress, config, nowMs, {
        importance: rowImportance,
        confidenceEnabled: ws.settings.confidenceEnabled,
      });
      counts[stage] += 1;
      if (stage !== 'mastered' && q.progress.consecutiveCorrect >= 1) {
        onePassCount += 1;
      }
      rSum += computeRetrievability(q.progress, nowMs);
      dSum += q.progress.difficulty;
      totalLapses += q.progress.lapses;
      if (q.progress.leechFlag && stage !== 'mastered') leechCount += 1;
    }

    const pending = g.items.length - counts.mastered;
    const estAttempts = avgAttemptsToMaster ?? config.passesToMaster;
    const importance = getScopeImportance(ws.topicMeta, g.chapter, g.topic);
    rows.push({
      key,
      chapter: g.chapter,
      topic: g.topic,
      importance,
      total: g.items.length,
      unseen: counts.unseen,
      learning: counts.learning,
      consolidating: counts.consolidating,
      mastered: counts.mastered,
      due: counts.due,
      onePassCount,
      leechCount,
      avgRetrievability: g.items.length ? rSum / g.items.length : 0,
      avgDifficulty: g.items.length ? dSum / g.items.length : 5,
      avgAttemptsToMaster,
      avgActiveSeconds,
      estSecondsToMaster: Math.max(0, pending * avgActiveSeconds * estAttempts),
      avgSecondsToFirstMaster,
      totalLapses,
    });
  }

  return rows.sort((a, b) => a.avgRetrievability - b.avgRetrievability || a.chapter.localeCompare(b.chapter));
}

export function computeAchievements(ws: Workspace): AchievementDef[] {
  const stats = computeAggregateStats(ws);
  const topicsPracticed = new Set(
    ws.questions
      .filter((q) => q.progress.seen > 0 && !q.progress.recoveredFlag)
      .map((q) => topicCompositeKey(q.chapter, q.topic))
  );
  const hasCleanSweep = ws.sessions.some((s) => s.totalCount >= 5 && s.correctCount === s.totalCount);

  return [
    {
      id: 'first-session',
      name: 'First session',
      detail: 'Complete your first real practice session.',
      progress: Math.min(1, stats.sessionCount / 1),
      earned: stats.sessionCount >= 1,
    },
    {
      id: 'hundred-answers',
      name: 'A hundred reps',
      detail: 'Answer 100 questions across completed sessions.',
      progress: Math.min(1, stats.totalAnswers / 100),
      earned: stats.totalAnswers >= 100,
    },
    {
      id: 'quarter-thousand',
      name: 'Deep practice',
      detail: 'Answer 250 questions across completed sessions.',
      progress: Math.min(1, stats.totalAnswers / 250),
      earned: stats.totalAnswers >= 250,
    },
    {
      id: 'master-ten',
      name: 'Ten mastered',
      detail: 'Reach Mastered stage on 10 real-practice questions.',
      progress: Math.min(1, stats.realStageCounts.mastered / 10),
      earned: stats.realStageCounts.mastered >= 10,
    },
    {
      id: 'master-fifty',
      name: 'Fifty foundations',
      detail: 'Reach Mastered stage on 50 real-practice questions.',
      progress: Math.min(1, stats.realStageCounts.mastered / 50),
      earned: stats.realStageCounts.mastered >= 50,
    },
    {
      id: 'hour-of-study',
      name: 'One hour in',
      detail: 'Log 60 minutes of active study time.',
      progress: Math.min(1, stats.totalDurationMs / 3_600_000),
      earned: stats.totalDurationMs >= 3_600_000,
    },
    {
      id: 'week-streak',
      name: '7-day streak',
      detail: 'Study on 7 consecutive days.',
      progress: Math.min(1, stats.streak.best / 7),
      earned: stats.streak.best >= 7,
    },
    {
      id: 'perfect-session',
      name: 'Perfect session',
      detail: 'Score 100% on a session of 5 or more questions.',
      progress: hasCleanSweep ? 1 : 0,
      earned: hasCleanSweep,
    },
    {
      id: 'topic-explorer',
      name: 'Wide explorer',
      detail: 'Practice questions across 10 distinct topics.',
      progress: Math.min(1, topicsPracticed.size / 10),
      earned: topicsPracticed.size >= 10,
    },
  ];
}

export function buildCheckpoint(
  ws: Workspace,
  kind: 'quiz' | 'manual',
  sessionSummary: Checkpoint['sessionSummary'] = null
): Checkpoint {
  const prev = ws.checkpoints[ws.checkpoints.length - 1];
  const prevByKey = new Map<string, CheckpointTopic>(
    (prev?.topics || []).map((t) => [topicCompositeKey(t.chapter, t.topic), t])
  );
  const rows = computeTopicStats(ws);
  const topics: CheckpointTopic[] = rows.map((row) => {
    const prior = prevByKey.get(row.key);
    return {
      chapter: row.chapter,
      topic: row.topic,
      total: row.total,
      unseen: row.unseen,
      learning: row.learning,
      consolidating: row.consolidating,
      mastered: row.mastered,
      due: row.due,
      avgRetrievability: Number(row.avgRetrievability.toFixed(4)),
      avgDifficulty: Number(row.avgDifficulty.toFixed(2)),
      leechCount: row.leechCount,
      deltaMastered: prior ? row.mastered - prior.mastered : null,
      deltaRetrievability: prior ? Number((row.avgRetrievability - prior.avgRetrievability).toFixed(4)) : null,
    };
  });

  const total = ws.questions.length;
  const mastered = rows.reduce((n, r) => n + r.mastered, 0);
  const exposed = rows.reduce((n, r) => n + (r.total - r.unseen), 0);

  return {
    id: `cp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: new Date().toISOString(),
    kind,
    total,
    mastered,
    exposed,
    masteryPct: total > 0 ? Math.round((mastered / total) * 100) : 0,
    masteredDelta: prev ? mastered - prev.mastered : null,
    sessionSummary,
    topics,
  };
}

export interface ExamDailyGoal {
  examDate: string;
  daysToExam: number;
  bufferDays: number;
  studyDaysLeft: number; // Days until 1 week before exam (min 1 when exam is upcoming)
  totalQuestions: number;
  masteredQuestions: number;
  remainingQuestions: number;
  passesToMaster: number;
  remainingPasses: number;
  dailyTarget: number; // Question reviews needed per day to finish 1 week before exam
  doneToday: number;
  progressPct: number; // 0-100
  inBufferWeek: boolean;
  pastExam: boolean;
}

/**
 * Calculates a daily study target divided so the learner finishes all material
 * 1 week (7 days) before their target exam date, accounting for passesToMaster.
 */
export function computeExamDailyGoal(
  ws: Workspace,
  nowMs = Date.now(),
  bufferDays = 7
): ExamDailyGoal | null {
  const examDate = ws.settings.targetExamDate || ws.settings.examDate || null;
  if (!examDate) return null;
  const examMs = Date.parse(`${examDate}T23:59:59Z`);
  if (!Number.isFinite(examMs)) return null;

  const daysToExam = Math.ceil((examMs - nowMs) / DAY_MS);
  const pastExam = daysToExam < 0;
  const inBufferWeek = daysToExam >= 0 && daysToExam <= bufferDays;
  const studyDaysLeft = Math.max(1, daysToExam - bufferDays);

  const eff = resolveEffectiveConfig(ws.settings);
  const passesToMaster = Math.max(1, eff.passesToMaster);
  const activeQuestions = ws.questions.filter(
    (q) => getScopeImportance(ws.topicMeta, q.chapter, q.topic) !== 'skip'
  );
  const totalQuestions = activeQuestions.length;

  let masteredQuestions = 0;
  let remainingPasses = 0;
  for (const q of activeQuestions) {
    const stage = getEffectiveStage(q.progress, eff, nowMs, {
      importance: getScopeImportance(ws.topicMeta, q.chapter, q.topic),
      confidenceEnabled: ws.settings.confidenceEnabled,
    });
    if (stage === 'mastered') {
      masteredQuestions += 1;
    } else {
      const done = Math.min(passesToMaster, Math.max(0, q.progress.consecutiveCorrect || 0));
      remainingPasses += Math.max(1, passesToMaster - done);
    }
  }

  const remainingQuestions = Math.max(0, totalQuestions - masteredQuestions);
  const rawDaily =
    remainingPasses > 0 ? Math.ceil(remainingPasses / studyDaysLeft) : 0;
  const dailyTarget = Math.max(0, rawDaily);

  const todayKey = localDateKey(new Date(nowMs));
  const doneToday =
    ws.sessions
      .filter((s) => s.localDateKey === todayKey)
      .reduce((sum, s) => sum + (s.totalCount || 0), 0) +
    (ws.activeDraft?.results.length || 0);

  const progressPct =
    dailyTarget > 0
      ? Math.min(100, Math.round((doneToday / dailyTarget) * 100))
      : remainingQuestions === 0
      ? 100
      : 0;

  return {
    examDate,
    daysToExam,
    bufferDays,
    studyDaysLeft,
    totalQuestions,
    masteredQuestions,
    remainingQuestions,
    passesToMaster,
    remainingPasses,
    dailyTarget,
    doneToday,
    progressPct,
    inBufferWeek,
    pastExam,
  };
}

export const ALL_STUDY_MODES: StudyContentMode[] = ['cards', 'mcq', 'frq'];

export const STUDY_MODE_META: Record<
  StudyContentMode,
  { label: string; shortLabel: string; description: string }
> = {
  cards: {
    label: 'Key-point Cards',
    shortLabel: 'Cards',
    description: 'Quick concept summaries to review first.',
  },
  mcq: {
    label: 'Multiple Choice',
    shortLabel: 'MCQ',
    description: 'Active-recall questions with spaced repetition.',
  },
  frq: {
    label: 'Free Response',
    shortLabel: 'FRQ',
    description: 'Written synthesis prompts with rubric grading.',
  },
};

/**
 * Returns the workspace's enabled study modes in canonical progression order:
 * Cards -> MCQ -> FRQ. Falls back cleanly for legacy workspaces.
 */
export function getEnabledModes(settings: WorkspaceSettings): StudyContentMode[] {
  if (Array.isArray(settings.enabledModes) && settings.enabledModes.length > 0) {
    return ALL_STUDY_MODES.filter((m) => settings.enabledModes!.includes(m));
  }
  const modes: StudyContentMode[] = ['cards'];
  if (settings.questionFormat === 'frq') {
    if (settings.frqEnabled !== false) modes.push('frq');
  } else if (settings.questionFormat === 'mcq') {
    modes.push('mcq');
  } else {
    modes.push('mcq');
    if (settings.frqEnabled !== false) modes.push('frq');
  }
  return modes.length > 0 ? modes : ['mcq'];
}

export function isModeEnabled(settings: WorkspaceSettings, mode: StudyContentMode): boolean {
  return getEnabledModes(settings).includes(mode);
}

export function modesToSettingsPatch(modes: StudyContentMode[]): Partial<WorkspaceSettings> {
  const ordered = ALL_STUDY_MODES.filter((m) => modes.includes(m));
  const safe = ordered.length > 0 ? ordered : (['mcq'] as StudyContentMode[]);
  const hasMcq = safe.includes('mcq');
  const hasFrq = safe.includes('frq');
  const questionFormat: 'both' | 'mcq' | 'frq' =
    hasMcq && hasFrq ? 'both' : hasFrq ? 'frq' : 'mcq';
  return {
    enabledModes: safe,
    frqEnabled: hasFrq,
    questionFormat,
  };
}

export const CHAPTER_FLOW_STORAGE_KEY = 'osmosis:chapterFlow';

export interface ChapterFlowState {
  chapter: string;
  steps: StudyContentMode[];
  currentStep: StudyContentMode;
}

export function writeChapterFlow(flow: ChapterFlowState | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!flow) {
      window.sessionStorage.removeItem(CHAPTER_FLOW_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(CHAPTER_FLOW_STORAGE_KEY, JSON.stringify(flow));
    }
  } catch {
    // ignore storage errors
  }
}

export function readChapterFlow(): ChapterFlowState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(CHAPTER_FLOW_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ChapterFlowState>;
    if (!parsed || typeof parsed.chapter !== 'string' || !Array.isArray(parsed.steps)) return null;
    const steps = ALL_STUDY_MODES.filter((m) => parsed.steps!.includes(m));
    if (!steps.length || !parsed.currentStep || !steps.includes(parsed.currentStep)) return null;
    return {
      chapter: parsed.chapter,
      steps,
      currentStep: parsed.currentStep,
    };
  } catch {
    return null;
  }
}

export function getNextChapterFlowStep(
  flow: ChapterFlowState | null,
  fromStep: StudyContentMode
): StudyContentMode | null {
  if (!flow) return null;
  const idx = flow.steps.indexOf(fromStep);
  if (idx < 0 || idx >= flow.steps.length - 1) return null;
  return flow.steps[idx + 1];
}

export function isChapterCompleted(ws: Workspace, chapter: string): boolean {
  const modes = getEnabledModes(ws.settings);
  const cards = modes.includes('cards')
    ? ws.cards.filter((c) => (c.chapter || 'Unsorted') === chapter)
    : [];
  const mcqs = modes.includes('mcq')
    ? ws.questions.filter(
        (q) =>
          (q.chapter || 'Unsorted') === chapter &&
          getScopeImportance(ws.topicMeta, chapter, q.topic) !== 'skip'
      )
    : [];
  const frqs = modes.includes('frq')
    ? (ws.frqPrompts || []).filter((p) => (p.chapter || 'Unsorted') === chapter)
    : [];

  const totalUnits = cards.length + mcqs.length + frqs.length;
  if (totalUnits === 0) return false;

  const cardsDone = cards.every((c) => Boolean(c.reviewedAt));
  const mcqsDone = mcqs.every((q) => q.progress.stage === 'mastered');
  const frqsDone = frqs.every((p) => p.attempts.length > 0);
  return cardsDone && mcqsDone && frqsDone;
}

