import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyConceptReview,
  applyFrqConceptReview,
  applyQuestionOverride,
  applyReview,
  computeAchievements,
  computeAggregateStats,
  computeFrqAttemptRatio,
  computeLatencyLogRatio,
  computeRetrievability,
  computeWordCount,
  compressIntervalForExamDate,
  DEFAULT_WORKSPACE_SETTINGS,
  ensureProgress,
  getEffectiveStage,
  getEffectiveTargetRetention,
  getMasteryStabilityFloor,
  intervalForRetention,
  overrideKey,
  resolveEffectiveConfig,
  sampleStratified,
  selectQuestionsForRun,
  shouldPromptConfidence,
  STRICTNESS_PRESETS,
  updateBaselineWpm,
} from '../src/core/engine';
import {
  computeGuardedAccent,
  contrastRatio,
  LOGO_PALETTE,
  SURFACE_HEX,
  verifyThemeContrast,
} from '../src/core/contrast';
import type { ConceptMasteryRecord, MasteryStage, Question, Workspace } from '../src/core/types';

function makeQuestion(id: string, overrides: Partial<Question> = {}): Question {
  return {
    id,
    chapter: 'Chapter 1',
    topic: 'Membranes',
    keywords: [],
    question: 'Which organelle synthesizes ATP via oxidative phosphorylation?',
    options: ['Mitochondrion', 'Golgi apparatus', 'Lysosome', 'Ribosome'],
    answer: 0,
    explanation: 'Mitochondria house the ETC and ATP synthase.',
    variants: [
      {
        question: 'Where does oxidative phosphorylation occur in eukaryotes?',
        options: ['Inner mitochondrial membrane', 'Cytosol', 'Nucleolus', 'Peroxisome'],
        answer: 0,
        explanation: 'Proton gradient drives ATP synthase across the inner membrane.',
      },
    ],
    progress: ensureProgress(undefined),
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeWorkspace(questions: Question[]): Workspace {
  return {
    id: 'ws-test',
    name: 'Test Workspace',
    settings: { ...DEFAULT_WORKSPACE_SETTINGS },
    presets: [],
    activeDraft: null,
    achievements: {},
    questions,
    cards: [],
    sessions: [],
    checkpoints: [],
    recoveryEvents: [],
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('FSRS engine math & review rules', () => {
  it('computes retrievability bounds and exact intervalForRetention', () => {
    const now = Date.now();
    const unseen = ensureProgress(undefined);
    assert.equal(computeRetrievability(unseen, now), 0);

    const stability = 10;
    const dueProg = ensureProgress({
      seen: 2,
      reps: 2,
      consecutiveCorrect: 2,
      stability,
      lastReviewedAt: new Date(now).toISOString(),
    });
    assert.ok(computeRetrievability(dueProg, now) >= 0.98);

    const daysAt90 = intervalForRetention(stability, 0.9);
    const later = ensureProgress({
      ...dueProg,
      lastReviewedAt: new Date(now - daysAt90 * 86_400_000).toISOString(),
    });
    const r = computeRetrievability(later, now);
    assert.ok(r > 0.88 && r < 0.92, `Expected ~0.90 retrievability, got ${r}`);
  });

  it('penalizes high-confidence misses harder than normal misses', () => {
    const cfg = STRICTNESS_PRESETS.standard;
    const base = ensureProgress({
      seen: 3,
      reps: 3,
      consecutiveCorrect: 2,
      stability: 12,
      difficulty: 4,
      stage: 'consolidating',
    });
    const now = new Date('2026-06-01T12:00:00.000Z');
    const normalMiss = applyReview(base, false, 8, 'unsure', cfg, now);
    const overconfMiss = applyReview(base, false, 8, 'sure', cfg, now);

    assert.ok(overconfMiss.progress.stability < normalMiss.progress.stability);
    assert.ok(overconfMiss.progress.difficulty > normalMiss.progress.difficulty);
    assert.equal(overconfMiss.progress.highConfMisses, 1);
    assert.equal(normalMiss.progress.highConfMisses, 0);
  });

  it('suppresses mastery streak increment on guesses in strict exam mode', () => {
    const strict = STRICTNESS_PRESETS.strict;
    const base = ensureProgress({ seen: 1, reps: 1, consecutiveCorrect: 1, stability: 2 });
    const guessPass = applyReview(base, true, 5, 'guess', strict, new Date('2026-06-01T12:00:00.000Z'));
    assert.equal(guessPass.progress.consecutiveCorrect, 1);
    const surePass = applyReview(guessPass.progress, true, 5, 'sure', strict, new Date('2026-06-02T12:00:00.000Z'));
    assert.equal(surePass.progress.consecutiveCorrect, 2);
  });

  it('triggers leech flag at threshold and clears on mastery recovery', () => {
    const cfg = resolveEffectiveConfig({ ...DEFAULT_WORKSPACE_SETTINGS, leechThresholdOverride: 3 });
    let prog = ensureProgress(undefined);
    const t0 = Date.parse('2026-06-01T12:00:00.000Z');
    for (let i = 0; i < 3; i++) {
      prog = applyReview(prog, false, 6, 'unsure', cfg, new Date(t0 + i * 3600_000)).progress;
    }
    assert.equal(prog.leechFlag, true);
    for (let i = 0; i < cfg.passesToMaster + 1; i++) {
      prog = applyReview(prog, true, 5, 'sure', cfg, new Date(t0 + (i + 10) * 86_400_000)).progress;
    }
    assert.equal(prog.leechFlag, false);
  });
});

describe('Sampling, recovery isolation & scoping', () => {
  it('sampleStratified preserves at least one item from every non-empty stage', () => {
    const items: Array<{ id: string; stage: MasteryStage }> = [];
    for (let i = 0; i < 100; i++) items.push({ id: `u-${i}`, stage: 'unseen' });
    items.push({ id: 'd-0', stage: 'due' });
    items.push({ id: 'l-0', stage: 'learning' });
    items.push({ id: 'c-0', stage: 'consolidating' });
    items.push({ id: 'm-0', stage: 'mastered' });

    const sampled = sampleStratified(items, 64);
    assert.equal(sampled.length, 64);
    const stages = new Set(sampled.map((x) => x.stage));
    assert.equal(stages.size, 5);
  });

  it('excludes recovery_events / recoveredFlag items from real mastered counts and achievements', () => {
    const recoveredQ = makeQuestion('rec-1', {
      progress: ensureProgress({
        stage: 'mastered',
        recoveredFlag: true,
        seen: 0,
        reps: 2,
        stability: 20,
        lastReviewedAt: new Date().toISOString(),
        dueAt: new Date(Date.now() + 86_400_000 * 10).toISOString(),
      }),
    });
    const realQ = makeQuestion('real-1', {
      progress: ensureProgress({
        stage: 'mastered',
        recoveredFlag: false,
        seen: 3,
        reps: 3,
        consecutiveCorrect: 3,
        stability: 20,
        lastReviewedAt: new Date().toISOString(),
        dueAt: new Date(Date.now() + 86_400_000 * 10).toISOString(),
      }),
    });
    const ws = makeWorkspace([recoveredQ, realQ]);
    const stats = computeAggregateStats(ws);
    assert.equal(stats.recoveredCount, 1);
    assert.equal(stats.realStageCounts.mastered, 1);
    const ach = computeAchievements(ws);
    const masterAch = ach.find((a) => a.id === 'master-10' || a.id.includes('master'));
    assert.ok(masterAch);
    assert.ok(masterAch.progress <= 1 / 10 || masterAch.progress < 0.25);
  });

  it('excludes Skip scope topics and caps Glue share in selectQuestionsForRun', () => {
    const coreQs = Array.from({ length: 10 }, (_, i) =>
      makeQuestion(`core-${i}`, { chapter: 'Ch1', topic: 'CoreTopic' })
    );
    const glueQs = Array.from({ length: 10 }, (_, i) =>
      makeQuestion(`glue-${i}`, { chapter: 'Ch1', topic: 'GlueTopic' })
    );
    const skipQs = Array.from({ length: 5 }, (_, i) =>
      makeQuestion(`skip-${i}`, { chapter: 'Ch2', topic: 'SkipTopic' })
    );
    const selected = selectQuestionsForRun([...coreQs, ...glueQs, ...skipQs], DEFAULT_WORKSPACE_SETTINGS, {
      mode: 'targeted',
      count: 10,
      topicMeta: {
        Ch2: { scopeKey: 'Ch2', scopeLevel: 'chapter', importance: 'skip', updatedAt: '2026-01-01T00:00:00Z' },
        'Ch1::GlueTopic': {
          scopeKey: 'Ch1::GlueTopic',
          scopeLevel: 'topic',
          importance: 'glue',
          updatedAt: '2026-01-01T00:00:00Z',
        },
      },
    });
    assert.ok(selected.every((q) => q.chapter !== 'Ch2'));
    const glueCount = selected.filter((q) => q.topic === 'GlueTopic').length;
    assert.ok(glueCount <= 2, `Expected Glue capped around 15%, got ${glueCount}`);
  });
});

describe('Latency, exam compression, smart confidence, overrides & concept rollup', () => {
  it('normalizes word-count latency log-ratio and updates WPM smoothly', () => {
    const wc = computeWordCount('One two three four five', ['six seven', 'eight nine']);
    assert.equal(wc, 9);
    const ratio = computeLatencyLogRatio(12, 40, 220);
    assert.ok(Number.isFinite(ratio));
    const fastRatio = computeLatencyLogRatio(3, 40, 220);
    assert.ok(fastRatio < ratio);
    const nextWpm = updateBaselineWpm(220, 44, 6);
    assert.ok(nextWpm >= 80 && nextWpm <= 500);
  });

  it('compresses interval before targetExamDate', () => {
    const now = Date.parse('2026-06-01T00:00:00.000Z');
    const compressed = compressIntervalForExamDate(30, '2026-06-08', now);
    assert.ok(compressed <= 7 && compressed >= 1);
  });

  it('computes smart confidence fade-out accurately', () => {
    const cfg = STRICTNESS_PRESETS.standard;
    const settings = { ...DEFAULT_WORKSPACE_SETTINGS, confidenceEnabled: true, smartConfidenceFade: true };
    assert.equal(shouldPromptConfidence(ensureProgress(undefined), true, cfg, settings, 0), true);
    const routine = ensureProgress({ seen: 2, reps: 1, consecutiveCorrect: 0, stability: 1, stage: 'learning' });
    assert.equal(shouldPromptConfidence(routine, true, cfg, settings, 0.1), false);
    assert.equal(shouldPromptConfidence(routine, true, cfg, settings, 0.9), true);
  });

  it('applies non-destructive question overrides without mutating base bank', () => {
    const q = makeQuestion('ov-1');
    const key = overrideKey('ov-1', -1);
    const resolved = applyQuestionOverride(q, {
      [key]: {
        questionId: 'ov-1',
        variantIndex: -1,
        question: 'Edited stem?',
        answer: 1,
        flagged: true,
        status: 'active',
        updatedAt: '2026-06-01T00:00:00Z',
      },
    });
    assert.equal(resolved.question, 'Edited stem?');
    assert.equal(resolved.answer, 1);
    assert.equal(q.question, 'Which organelle synthesizes ATP via oxidative phosphorylation?');
  });

  it('rolls up MCQ and partial-credit FRQ reviews into concept_id mastery', () => {
    const cfg = STRICTNESS_PRESETS.standard;
    const c1 = applyConceptReview(undefined, {
      conceptId: 'cell:atp',
      chapter: 'Ch1',
      topic: 'ATP',
      correct: true,
      confidence: 'sure',
      latencyLogRatio: 0.05,
      config: cfg,
    });
    const ratio = computeFrqAttemptRatio({
      id: 'a1',
      createdAt: '2026-06-01T00:00:00Z',
      responseText: 'answer',
      mode: 'self',
      earnedWeight: 2,
      totalWeight: 4,
      claimResults: [],
    });
    assert.equal(ratio, 0.5);
    const c2 = applyFrqConceptReview(c1, {
      conceptId: 'cell:atp',
      chapter: 'Ch1',
      topic: 'ATP',
      earnedRatio: ratio,
      config: cfg,
    });
    assert.ok(c2.reps >= 1);
    assert.ok(c2.stability > 0);
  });
});

describe('WCAG contrast guard across Dark Slate and Warm Lab Paper themes', () => {
  it('ensures guarded accents meet >= 4.5:1 on both dark and light surfaces', () => {
    const dark = computeGuardedAccent('#1e293b', true);
    assert.ok(contrastRatio(dark.accentText, SURFACE_HEX.dark.surface) >= 4.5);
    const light = computeGuardedAccent('#fef08a', false);
    assert.ok(contrastRatio(light.accentText, SURFACE_HEX.light.surface) >= 4.5);
  });

  it('passes WCAG AA for all locked Dark Slate and Warm Lab Paper token pairs and logo-extracted accents', () => {
    const results = verifyThemeContrast();
    const failures = results.filter((r) => !r.pass);
    assert.equal(
      failures.length,
      0,
      `Contrast failures: ${failures.map((f) => `${f.theme} ${f.pair} (${f.ratio}:1 < ${f.minRatio}:1)`).join(', ')}`
    );
    assert.ok(contrastRatio(LOGO_PALETTE.accentLight, SURFACE_HEX.light.surface) >= 4.5);
    assert.ok(contrastRatio(LOGO_PALETTE.accentDark, SURFACE_HEX.dark.surface) >= 4.5);
  });
});

describe('Engine audit hardening regressions', () => {
  it('preserves lastConfidence on null in Strict mode and allows mastery when confidence is disabled', () => {
    const strict = STRICTNESS_PRESETS.strict;
    const mastered = ensureProgress({
      seen: 4,
      reps: 4,
      consecutiveCorrect: 3,
      stability: 8,
      difficulty: 4,
      lastConfidence: 'sure',
      lastReviewedAt: new Date('2026-06-01T12:00:00.000Z').toISOString(),
      dueAt: new Date('2026-06-10T12:00:00.000Z').toISOString(),
      stage: 'mastered',
    });
    const skipped = applyReview(
      mastered,
      true,
      4,
      null,
      strict,
      new Date('2026-06-03T12:00:00.000Z'),
      { wordCount: 20, baselineWpm: 220, confidenceEnabled: true }
    );
    assert.equal(skipped.progress.lastConfidence, 'sure');
    assert.equal(skipped.progress.stage, 'mastered');

    const confOff = ensureProgress({
      seen: 3,
      reps: 3,
      consecutiveCorrect: 3,
      stability: 5,
      lastConfidence: null,
      lastReviewedAt: new Date('2026-06-01T12:00:00.000Z').toISOString(),
      dueAt: new Date('2026-06-10T12:00:00.000Z').toISOString(),
    });
    assert.equal(
      getEffectiveStage(confOff, strict, Date.parse('2026-06-02T12:00:00.000Z'), {
        confidenceEnabled: false,
      }),
      'mastered'
    );
  });

  it('keeps mastery stability floor monotonic across presets', () => {
    assert.ok(getMasteryStabilityFloor(STRICTNESS_PRESETS.strict) > getMasteryStabilityFloor(STRICTNESS_PRESETS.standard));
    assert.ok(getMasteryStabilityFloor(STRICTNESS_PRESETS.standard) > getMasteryStabilityFloor(STRICTNESS_PRESETS.refresh));
  });

  it('caps overdue spacingBonus so stale lucky guesses cannot explode stability', () => {
    const cfg = STRICTNESS_PRESETS.standard;
    const stale = ensureProgress({
      seen: 2,
      reps: 2,
      consecutiveCorrect: 2,
      stability: 4,
      difficulty: 5,
      lastReviewedAt: new Date('2026-01-01T00:00:00.000Z').toISOString(),
    });
    const guessHit = applyReview(stale, true, 5, 'guess', cfg, new Date('2026-06-01T00:00:00.000Z'));
    assert.ok(guessHit.progress.stability < 7, `Expected capped guess growth, got ${guessHit.progress.stability}`);

    const sureHit = applyReview(stale, true, 5, 'sure', cfg, new Date('2026-06-01T00:00:00.000Z'));
    assert.ok(sureHit.progress.stability <= 4 * 3.5, `Expected bounded overdue growth, got ${sureHit.progress.stability}`);
  });

  it('aligns glue retention target between dueAt and getEffectiveStage', () => {
    const cfg = STRICTNESS_PRESETS.standard;
    const now = new Date('2026-06-01T00:00:00.000Z');
    const base = ensureProgress({
      seen: 3,
      reps: 3,
      consecutiveCorrect: 2,
      stability: 10,
      lastConfidence: 'sure',
      lastReviewedAt: new Date(now.getTime() - 2 * 86_400_000).toISOString(),
    });
    const glueRes = applyReview(base, true, 5, 'sure', cfg, now, { importance: 'glue' });
    const dueMs = Date.parse(glueRes.progress.dueAt!);
    const coreRetention = getEffectiveTargetRetention(cfg, 'core');
    const glueRetention = getEffectiveTargetRetention(cfg, 'glue');
    assert.ok(glueRetention < coreRetention);
    // Half-hour before dueAt, glue item must still be mastered (not prematurely due)
    assert.equal(
      getEffectiveStage(glueRes.progress, cfg, dueMs - 1_800_000, { importance: 'glue' }),
      'mastered'
    );
  });

  it('only updates baselineWpm on clean, unpaused, correct reads', () => {
    assert.equal(updateBaselineWpm(220, 44, 6, { correct: false }), 220);
    assert.equal(updateBaselineWpm(220, 44, 6, { correct: true, paused: true }), 220);
    assert.equal(updateBaselineWpm(220, 44, 75, { correct: true }), 220);
    assert.equal(updateBaselineWpm(220, 44, 6, { correct: true, latencyLogRatio: 1.2 }), 220);
    const updated = updateBaselineWpm(220, 44, 6, { correct: true, latencyLogRatio: -0.1 });
    assert.notEqual(updated, 220);
  });

  it('does not record a lapse on partial FRQ credit (0.26-0.69)', () => {
    const cfg = STRICTNESS_PRESETS.standard;
    const c1 = applyConceptReview(undefined, {
      conceptId: 'bio:gradient',
      chapter: 'Ch1',
      topic: 'Gradient',
      correct: true,
      confidence: 'sure',
      latencyLogRatio: 0.0,
      config: cfg,
    });
    assert.equal(c1.lapses, 0);
    const partial = applyFrqConceptReview(c1, {
      conceptId: 'bio:gradient',
      chapter: 'Ch1',
      topic: 'Gradient',
      earnedRatio: 0.5,
      config: cfg,
    });
    assert.equal(partial.lapses, 0);
    assert.ok(partial.stability > 0 && partial.stability < c1.stability);

    const miss = applyFrqConceptReview(partial, {
      conceptId: 'bio:gradient',
      chapter: 'Ch1',
      topic: 'Gradient',
      earnedRatio: 0.1,
      config: cfg,
    });
    assert.equal(miss.lapses, 1);
  });

  it('prioritizes risky concepts from conceptMastery and spreads same-concept items apart', () => {
    const nowIso = new Date().toISOString();
    const qs = [
      makeQuestion('low-1', { conceptId: 'c-low', chapter: 'Ch1', topic: 'Low' }),
      makeQuestion('low-2', { conceptId: 'c-low', chapter: 'Ch1', topic: 'Low' }),
      makeQuestion('risk-1', { conceptId: 'c-risk', chapter: 'Ch1', topic: 'Risk' }),
      makeQuestion('risk-2', { conceptId: 'c-risk', chapter: 'Ch1', topic: 'Risk' }),
    ];
    const conceptMastery: Record<string, ConceptMasteryRecord> = {
      'c-low': {
        conceptId: 'c-low',
        chapter: 'Ch1',
        topic: 'Low',
        stability: 20,
        difficulty: 3,
        retrievabilityCache: 0.98,
        reps: 4,
        lapses: 0,
        highConfMisses: 0,
        cueDependenceScore: 0,
        avgLatencyLogRatio: -0.1,
        lastReviewedAt: nowIso,
        dueAt: new Date(Date.now() + 20 * 86_400_000).toISOString(),
        updatedAt: nowIso,
      },
      'c-risk': {
        conceptId: 'c-risk',
        chapter: 'Ch1',
        topic: 'Risk',
        stability: 0.5,
        difficulty: 8,
        retrievabilityCache: 0.3,
        reps: 1,
        lapses: 3,
        highConfMisses: 2,
        cueDependenceScore: 0.8,
        avgLatencyLogRatio: 0.75,
        lastReviewedAt: new Date(Date.now() - 5 * 86_400_000).toISOString(),
        dueAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
        updatedAt: nowIso,
      },
    };
    const picked = selectQuestionsForRun(qs, DEFAULT_WORKSPACE_SETTINGS, {
      mode: 'targeted',
      count: 'all',
      conceptMastery,
    });
    assert.equal(picked[0].conceptId, 'c-risk');
    // No two adjacent questions share the same conceptId
    for (let i = 1; i < picked.length; i++) {
      assert.notEqual(picked[i].conceptId, picked[i - 1].conceptId);
    }
  });
});

