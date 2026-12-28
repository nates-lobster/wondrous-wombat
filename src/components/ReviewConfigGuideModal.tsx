import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  RotateCcw,
  Timer,
} from 'lucide-react';
import type {
  RunCountOption,
  StrictnessPresetId,
  WorkspaceSettings,
} from '../core/types';
import { STRICTNESS_PRESETS, resolveEffectiveConfig } from '../core/engine';
import { Modal } from './ui/Modal';

interface ReviewConfigGuideModalProps {
  open: boolean;
  onClose: () => void;
  settings: WorkspaceSettings;
  workspaceName: string;
  onApply: (patch: Partial<WorkspaceSettings>) => void;
}

const CALIBRATION_PASSAGE = `Spaced repetition works because memory fades along a predictable curve instead of disappearing all at once. Each time you successfully pull a concept out of memory right before it slips away, the brain reinforces the retrieval pathway and slows down the next drop. That is why cramming ten identical drills in a single evening feels productive in the moment yet fades within days, while a handful of shorter, well-timed reviews can hold the same material steady for months. Good practice questions accelerate this loop by forcing you to discriminate between similar ideas rather than passively recognizing a highlighted sentence.`;

const PASSAGE_WORDS = CALIBRATION_PASSAGE.trim().split(/\s+/).length;

const STEP_LABELS = ['Study goal', 'Reading speed', 'Recall & mastery', 'Session aids', 'Review & save'];

export function ReviewConfigGuideModal({
  open,
  onClose,
  settings,
  workspaceName,
  onApply,
}: ReviewConfigGuideModalProps) {
  const effective = useMemo(() => resolveEffectiveConfig(settings), [settings]);

  const [step, setStep] = useState(0);

  // Draft values inside the guided wizard
  const [preset, setPreset] = useState<StrictnessPresetId>(settings.strictnessPreset);
  const [targetRetention, setTargetRetention] = useState(
    Math.round(effective.targetRetention * 100)
  );
  const [passesToMaster, setPassesToMaster] = useState(effective.passesToMaster);
  const [leechThreshold, setLeechThreshold] = useState(effective.leechThreshold);
  const [knownMixPct, setKnownMixPct] = useState(settings.knownMixPct);
  const [defaultCount, setDefaultCount] = useState<RunCountOption>(settings.defaultCount);
  const [idleTimeoutSec, setIdleTimeoutSec] = useState(settings.idleTimeoutSec);
  const [baselineWpm, setBaselineWpm] = useState(settings.baselineWpm ?? 220);
  const [confidenceEnabled, setConfidenceEnabled] = useState(settings.confidenceEnabled);
  const [smartConfidenceFade, setSmartConfidenceFade] = useState(
    settings.smartConfidenceFade !== false
  );
  const [blindRecallDefault, setBlindRecallDefault] = useState(
    Boolean(settings.blindRecallDefault)
  );
  const [frqEnabled, setFrqEnabled] = useState(settings.frqEnabled !== false);
  const [shuffleOptions, setShuffleOptions] = useState(settings.shuffleOptions);
  const [rotateVariants, setRotateVariants] = useState(settings.rotateVariants);
  const [examDate, setExamDate] = useState(settings.targetExamDate || settings.examDate || '');

  // Reading speed timer state
  const [timerPhase, setTimerPhase] = useState<'idle' | 'running' | 'done'>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [measuredWpm, setMeasuredWpm] = useState<number | null>(null);
  const startTimeRef = useRef<number>(0);

  // Re-sync draft whenever modal opens
  useEffect(() => {
    if (!open) return;
    const eff = resolveEffectiveConfig(settings);
    setStep(0);
    setPreset(settings.strictnessPreset);
    setTargetRetention(Math.round(eff.targetRetention * 100));
    setPassesToMaster(eff.passesToMaster);
    setLeechThreshold(eff.leechThreshold);
    setKnownMixPct(settings.knownMixPct);
    setDefaultCount(settings.defaultCount);
    setIdleTimeoutSec(settings.idleTimeoutSec);
    setBaselineWpm(settings.baselineWpm ?? 220);
    setConfidenceEnabled(settings.confidenceEnabled);
    setSmartConfidenceFade(settings.smartConfidenceFade !== false);
    setBlindRecallDefault(Boolean(settings.blindRecallDefault));
    setFrqEnabled(settings.frqEnabled !== false);
    setShuffleOptions(settings.shuffleOptions);
    setRotateVariants(settings.rotateVariants);
    setExamDate(settings.targetExamDate || settings.examDate || '');
    setTimerPhase('idle');
    setElapsedMs(0);
    setMeasuredWpm(null);
  }, [open, settings]);

  // Live timer tick while reading calibration passage
  useEffect(() => {
    if (!open || timerPhase !== 'running') return;
    const id = window.setInterval(() => {
      setElapsedMs(Date.now() - startTimeRef.current);
    }, 100);
    return () => window.clearInterval(id);
  }, [open, timerPhase]);

  const handleStartReading = () => {
    startTimeRef.current = Date.now();
    setElapsedMs(0);
    setMeasuredWpm(null);
    setTimerPhase('running');
  };

  const handleFinishReading = () => {
    const ms = Math.max(2500, Date.now() - startTimeRef.current);
    setElapsedMs(ms);
    const rawWpm = Math.round((PASSAGE_WORDS / (ms / 1000)) * 60);
    const clamped = Math.max(80, Math.min(500, rawWpm));
    setMeasuredWpm(clamped);
    setBaselineWpm(clamped);
    setTimerPhase('done');
  };

  const handlePickPreset = (id: StrictnessPresetId) => {
    const meta = STRICTNESS_PRESETS[id];
    setPreset(id);
    if (meta) {
      setTargetRetention(Math.round(meta.targetRetention * 100));
      setPassesToMaster(meta.passesToMaster);
      setLeechThreshold(meta.leechThreshold);
    }
  };

  const handleCommit = () => {
    const presetMeta = STRICTNESS_PRESETS[preset];
    const presetTargetPct = presetMeta ? Math.round(presetMeta.targetRetention * 100) : null;
    onApply({
      strictnessPreset: preset,
      targetRetentionOverride: targetRetention === presetTargetPct ? null : targetRetention / 100,
      passesToMasterOverride:
        presetMeta && passesToMaster === presetMeta.passesToMaster ? null : passesToMaster,
      leechThresholdOverride:
        presetMeta && leechThreshold === presetMeta.leechThreshold ? null : leechThreshold,
      knownMixPct,
      defaultCount,
      idleTimeoutSec,
      baselineWpm,
      confidenceEnabled,
      smartConfidenceFade,
      blindRecallDefault,
      frqEnabled,
      shuffleOptions,
      rotateVariants,
      targetExamDate: examDate || null,
      examDate: examDate || null,
    });
    onClose();
  };

  const elapsedSec = (elapsedMs / 1000).toFixed(1);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Guided review setup"
      description={`Step ${step + 1} of ${STEP_LABELS.length} · ${STEP_LABELS[step]} for ${workspaceName}`}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => (step === 0 ? onClose() : setStep((s) => s - 1))}
            className="btn-glass inline-flex h-9 items-center gap-1.5 px-3.5 text-xs font-medium"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {step === 0 ? 'Cancel' : 'Back'}
          </button>

          <div className="hidden sm:flex items-center gap-1">
            {STEP_LABELS.map((label, idx) => (
              <button
                key={label}
                type="button"
                onClick={() => setStep(idx)}
                aria-label={`Jump to ${label}`}
                className={`h-1.5 w-6 transition-colors ${
                  idx === step
                    ? 'bg-[var(--accent)]'
                    : idx < step
                    ? 'bg-[var(--accent)]/45'
                    : 'bg-[var(--border-strong)]'
                }`}
              />
            ))}
          </div>

          {step < STEP_LABELS.length - 1 ? (
            <button
              type="button"
              onClick={() => setStep((s) => s + 1)}
              className="btn-primary inline-flex h-9 items-center gap-1.5 px-4 text-xs font-medium"
            >
              Next
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleCommit}
              className="btn-primary inline-flex h-9 items-center gap-1.5 px-4 text-xs font-medium"
            >
              <Check className="h-3.5 w-3.5" />
              Apply settings
            </button>
          )}
        </div>
      }
    >
      {/* STEP 1: Goal preset */}
      {step === 0 && (
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
            Start with the pace that fits your situation right now. You can fine-tune every individual rule on the next steps.
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {Object.values(STRICTNESS_PRESETS).map((item) => {
              const selected = preset === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handlePickPreset(item.id as StrictnessPresetId)}
                  className={`flex flex-col justify-between p-4 text-left transition-colors ${
                    selected ? 'tactile-thumb-accent' : 'glass-interactive'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{item.label}</span>
                      {selected && <Check className="h-4 w-4 shrink-0" />}
                    </div>
                    <div className="mt-1 font-mono text-[11px] tabular-nums opacity-80">
                      {Math.round(item.targetRetention * 100)}% recall · {item.passesToMaster} pass
                      {item.passesToMaster === 1 ? '' : 'es'}
                    </div>
                  </div>
                  <p className="mt-3 text-xs leading-relaxed opacity-85">{item.description}</p>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* STEP 2: Interactive reading speed calibration */}
      {step === 1 && (
        <div className="space-y-5">
          <div className="space-y-1.5">
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">
              Find your natural reading speed
            </h3>
            <p className="text-xs leading-relaxed text-[var(--text-muted)]">
              Osmosis compares your answer speed against how fast you actually read, so longer question stems never falsely count as hesitation. Read the passage below at a normal, comfortable pace.
            </p>
          </div>

          <div className="border border-[var(--border-strong)] bg-[var(--bg-elevated)] p-5 space-y-4 shadow-[var(--tactile-shadow-sm)]">
            <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
              <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                <Timer className="h-3.5 w-3.5" />
                {PASSAGE_WORDS} words
              </span>
              <span className="font-mono tabular-nums">
                {timerPhase === 'idle'
                  ? 'Ready'
                  : timerPhase === 'running'
                  ? `${elapsedSec}s`
                  : `Finished in ${elapsedSec}s`}
              </span>
            </div>

            <p
              className={`text-sm leading-relaxed text-[var(--text-primary)] transition-opacity ${
                timerPhase === 'idle' ? 'opacity-65 select-none' : 'opacity-100'
              }`}
            >
              {CALIBRATION_PASSAGE}
            </p>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-3">
              {timerPhase === 'idle' && (
                <button
                  type="button"
                  onClick={handleStartReading}
                  className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-medium"
                >
                  <Clock className="h-3.5 w-3.5" />
                  Start reading
                </button>
              )}
              {timerPhase === 'running' && (
                <button
                  type="button"
                  onClick={handleFinishReading}
                  className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-medium"
                >
                  <Check className="h-3.5 w-3.5" />
                  I finished reading
                </button>
              )}
              {timerPhase === 'done' && (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-mono text-sm font-semibold tabular-nums text-[var(--state-mastered)]">
                    Measured: {measuredWpm} WPM
                  </span>
                  <button
                    type="button"
                    onClick={handleStartReading}
                    className="btn-glass inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Read again
                  </button>
                </div>
              )}

              <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                Using: {baselineWpm} WPM
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-medium text-[var(--text-secondary)]">
              Or pick a starting pace directly
            </div>
            <div className="tactile-track grid grid-cols-2 gap-1 p-1 sm:grid-cols-4">
              {[
                { label: 'Careful', value: 160, hint: '160 WPM' },
                { label: 'Average', value: 220, hint: '220 WPM' },
                { label: 'Brisk', value: 280, hint: '280 WPM' },
                { label: 'Fast', value: 350, hint: '350 WPM' },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setBaselineWpm(opt.value)}
                  className={`px-2 py-2 text-center transition-colors ${
                    baselineWpm === opt.value
                      ? 'tactile-thumb-accent'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <div className="text-xs font-medium">{opt.label}</div>
                  <div className="font-mono text-[10px] tabular-nums opacity-80">{opt.hint}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* STEP 3: Target recall & mastery strictness */}
      {step === 2 && (
        <div className="space-y-5">
          <div className="space-y-2">
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              How often should questions come back?
            </div>
            <p className="text-xs leading-relaxed text-[var(--text-muted)]">
              Target recall sets the odds that you still remember an item right when it returns. Higher values bring cards back sooner and create more daily reviews.
            </p>
            <div className="tactile-track grid grid-cols-2 gap-1 p-1 sm:grid-cols-4">
              {[
                { label: 'Relaxed', value: 80, note: 'Lightest load' },
                { label: 'Balanced', value: 88, note: 'Recommended' },
                { label: 'Exam-ready', value: 93, note: 'Tighter gaps' },
                { label: 'Intensive', value: 96, note: 'Frequent drills' },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setTargetRetention(opt.value)}
                  className={`px-2 py-2.5 text-center transition-colors ${
                    targetRetention === opt.value
                      ? 'tactile-thumb-accent'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <div className="font-mono text-xs font-semibold tabular-nums">{opt.value}%</div>
                  <div className="text-[11px] font-medium">{opt.label}</div>
                  <div className="text-[10px] opacity-75">{opt.note}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              Successful passes needed to mark Mastered
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              More passes prevents lucky guesses from hiding weak spots.
            </p>
            <div className="tactile-track grid grid-cols-4 gap-1 p-1">
              {[
                { value: 1, label: '1 pass', hint: 'Fast' },
                { value: 2, label: '2 passes', hint: 'Balanced' },
                { value: 3, label: '3 passes', hint: 'Strict' },
                { value: 4, label: '4 passes', hint: 'Thorough' },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setPassesToMaster(opt.value)}
                  className={`px-2 py-2 text-center transition-colors ${
                    passesToMaster === opt.value
                      ? 'tactile-thumb-accent'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <div className="text-xs font-medium">{opt.label}</div>
                  <div className="text-[10px] opacity-75">{opt.hint}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-sm font-semibold text-[var(--text-primary)]">
              When should Osmosis flag a stubborn miss ("leech")?
            </div>
            <div className="tactile-track grid grid-cols-3 gap-1 p-1">
              {[
                { value: 3, label: '3 misses', hint: 'Flag early' },
                { value: 4, label: '4 misses', hint: 'Default' },
                { value: 6, label: '6 misses', hint: 'Relaxed' },
              ].map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setLeechThreshold(opt.value)}
                  className={`px-2 py-2 text-center transition-colors ${
                    leechThreshold === opt.value
                      ? 'tactile-thumb-accent'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <div className="text-xs font-medium">{opt.label}</div>
                  <div className="text-[10px] opacity-75">{opt.hint}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* STEP 4: Session aids & flow */}
      {step === 3 && (
        <div className="divide-y divide-[var(--border-hairline)] border border-[var(--border-base)] bg-[var(--bg-surface)]">
          {[
            {
              title: 'Default run length',
              desc: 'Questions queued when you click Start.',
              control: (
                <div className="tactile-track inline-flex p-0.5 gap-0.5">
                  {([10, 20, 30, 'all'] as RunCountOption[]).map((v) => (
                    <button
                      key={String(v)}
                      type="button"
                      onClick={() => setDefaultCount(v)}
                      className={`px-2.5 py-1 text-xs font-mono tabular-nums ${
                        defaultCount === v ? 'tactile-thumb-accent' : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {v === 'all' ? 'All' : v}
                    </button>
                  ))}
                </div>
              ),
            },
            {
              title: 'Confidence rating',
              desc: 'Ask "Guess / Unsure / Sure" right before revealing.',
              control: (
                <div className="tactile-track inline-flex p-0.5 gap-0.5">
                  {[false, true].map((val) => (
                    <button
                      key={String(val)}
                      type="button"
                      onClick={() => setConfidenceEnabled(val)}
                      className={`px-3 py-1 text-xs font-medium ${
                        confidenceEnabled === val
                          ? 'tactile-thumb-accent'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {val ? 'On' : 'Off'}
                    </button>
                  ))}
                </div>
              ),
            },
            {
              title: 'Blind Recall by default',
              desc: 'Hide choices until you try recalling the answer yourself.',
              control: (
                <div className="tactile-track inline-flex p-0.5 gap-0.5">
                  {[false, true].map((val) => (
                    <button
                      key={String(val)}
                      type="button"
                      onClick={() => setBlindRecallDefault(val)}
                      className={`px-3 py-1 text-xs font-medium ${
                        blindRecallDefault === val
                          ? 'tactile-thumb-accent'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {val ? 'On' : 'Off'}
                    </button>
                  ))}
                </div>
              ),
            },
            {
              title: 'Shuffle answer options',
              desc: 'Prevents memorizing option letters instead of concepts.',
              control: (
                <div className="tactile-track inline-flex p-0.5 gap-0.5">
                  {[false, true].map((val) => (
                    <button
                      key={String(val)}
                      type="button"
                      onClick={() => setShuffleOptions(val)}
                      className={`px-3 py-1 text-xs font-medium ${
                        shuffleOptions === val
                          ? 'tactile-thumb-accent'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {val ? 'On' : 'Off'}
                    </button>
                  ))}
                </div>
              ),
            },
            {
              title: 'Rotate question variants',
              desc: 'Swap in alternate phrasings when a question returns.',
              control: (
                <div className="tactile-track inline-flex p-0.5 gap-0.5">
                  {[false, true].map((val) => (
                    <button
                      key={String(val)}
                      type="button"
                      onClick={() => setRotateVariants(val)}
                      className={`px-3 py-1 text-xs font-medium ${
                        rotateVariants === val
                          ? 'tactile-thumb-accent'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {val ? 'On' : 'Off'}
                    </button>
                  ))}
                </div>
              ),
            },
            {
              title: 'Known-question mix',
              desc: 'Share of already-mastered items sprinkled into Smart mix.',
              control: (
                <div className="tactile-track inline-flex p-0.5 gap-0.5">
                  {[0, 10, 20, 35].map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setKnownMixPct(v)}
                      className={`px-2 py-1 text-xs font-mono tabular-nums ${
                        knownMixPct === v ? 'tactile-thumb-accent' : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {v}%
                    </button>
                  ))}
                </div>
              ),
            },
          ].map((row) => (
            <div
              key={row.title}
              className="flex flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-[var(--text-primary)]">{row.title}</div>
                <div className="text-[11px] text-[var(--text-muted)]">{row.desc}</div>
              </div>
              <div className="shrink-0">{row.control}</div>
            </div>
          ))}
        </div>
      )}

      {/* STEP 5: Exam date & summary */}
      {step === 4 && (
        <div className="space-y-5">
          <div className="flex flex-col gap-2.5 border border-[var(--border-base)] bg-[var(--bg-surface)] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-xs font-medium text-[var(--text-primary)]">
                Target exam date (optional)
              </div>
              <div className="text-[11px] text-[var(--text-muted)]">
                Adds a countdown so review pacing stays anchored to test day.
              </div>
            </div>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={examDate}
                onChange={(e) => setExamDate(e.target.value)}
                className="glass-input h-8 px-2.5 font-mono text-xs"
              />
              {examDate && (
                <button
                  type="button"
                  onClick={() => setExamDate('')}
                  className="btn-glass h-8 px-2.5 text-[11px]"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <div className="border border-[var(--border-base)] bg-[var(--bg-elevated)] p-4 space-y-3">
            <div className="text-xs font-semibold text-[var(--text-primary)]">
              Summary to apply
            </div>
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2.5 text-xs sm:grid-cols-3">
              {[
                ['Preset', STRICTNESS_PRESETS[preset]?.label || preset],
                ['Reading speed', `${baselineWpm} WPM`],
                ['Target recall', `${targetRetention}%`],
                ['Passes to master', String(passesToMaster)],
                ['Leech threshold', `${leechThreshold} misses`],
                ['Default run', defaultCount === 'all' ? 'All' : `${defaultCount} Q`],
                ['Confidence rating', confidenceEnabled ? 'On' : 'Off'],
                ['Blind Recall', blindRecallDefault ? 'On' : 'Off'],
                ['Known mix', `${knownMixPct}%`],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[11px] text-[var(--text-muted)]">{k}</dt>
                  <dd className="font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
                    {v}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </Modal>
  );
}
