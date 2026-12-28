import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, ChevronDown, Trash2 } from 'lucide-react';
import type { RunCountOption, RunMode } from '../core/types';
import { getScopeImportance, resolveEffectiveConfig, RUN_COUNT_OPTIONS } from '../core/engine';
import { useOsmosis } from '../context/OsmosisContext';
import { Modal } from './ui/Modal';
import { AnchoredPopover } from './ui/AnchoredPopover';
import { PromptDialog } from './ui/PromptDialog';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { Z_POPOVER } from './ui/Portal';

type QuestionOrder = 'targeted' | 'comprehensive';

export function RunSetupModal() {
  const {
    runSetupOpen,
    runSetupSeed,
    closeRunSetup,
    activeWorkspace,
    startRun,
    saveRunPreset,
    deleteRunPreset,
    setView,
  } = useOsmosis();

  const [order, setOrder] = useState<QuestionOrder>('targeted');
  const [count, setCount] = useState<RunCountOption>(activeWorkspace.settings.defaultCount);
  const [timed, setTimed] = useState(false);
  const [loopUntilTimeout, setLoopUntilTimeout] = useState(false);
  const [minutes, setMinutes] = useState(10);
  const [selectedChapters, setSelectedChapters] = useState<string[]>([]);
  const [topic, setTopic] = useState('');
  const [blindRecall, setBlindRecall] = useState(Boolean(activeWorkspace.settings.blindRecallDefault));

  const [chapterPickerOpen, setChapterPickerOpen] = useState(false);
  const chapterBtnRef = useRef<HTMLButtonElement>(null);

  const [savePromptOpen, setSavePromptOpen] = useState(false);
  const [deletePresetTarget, setDeletePresetTarget] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    if (!runSetupOpen) return;
    const seededTimeboxed = runSetupSeed?.mode === 'timeboxed';
    setOrder(runSetupSeed?.mode === 'comprehensive' ? 'comprehensive' : 'targeted');
    setCount(runSetupSeed?.count ?? activeWorkspace.settings.defaultCount);
    setTimed(Boolean(runSetupSeed?.timed || seededTimeboxed));
    setLoopUntilTimeout(seededTimeboxed);
    setMinutes(runSetupSeed?.minutes || 10);
    setSelectedChapters(runSetupSeed?.chapters || []);
    setTopic(runSetupSeed?.topic || '');
    setBlindRecall(runSetupSeed?.blindRecall ?? Boolean(activeWorkspace.settings.blindRecallDefault));
    setChapterPickerOpen(false);
  }, [
    runSetupOpen,
    runSetupSeed,
    activeWorkspace.settings.defaultCount,
    activeWorkspace.settings.blindRecallDefault,
  ]);

  const effectiveConfig = useMemo(
    () => resolveEffectiveConfig(activeWorkspace.settings),
    [activeWorkspace.settings]
  );

  const chapters = useMemo(() => {
    return Array.from(new Set(activeWorkspace.questions.map((q) => q.chapter || 'Unsorted'))).sort();
  }, [activeWorkspace.questions]);

  const topicsInScope = useMemo(() => {
    const filtered = selectedChapters.length
      ? activeWorkspace.questions.filter((q) => selectedChapters.includes(q.chapter || 'Unsorted'))
      : activeWorkspace.questions;
    return Array.from(new Set(filtered.map((q) => q.topic || 'General'))).sort();
  }, [activeWorkspace.questions, selectedChapters]);

  const matchCount = useMemo(() => {
    return activeWorkspace.questions.filter((q) => {
      const ch = q.chapter || 'Unsorted';
      const tp = q.topic || 'General';
      if (selectedChapters.length && !selectedChapters.includes(ch)) return false;
      if (topic && tp !== topic) return false;
      if (getScopeImportance(activeWorkspace.topicMeta, ch, tp) === 'skip') return false;
      return true;
    }).length;
  }, [activeWorkspace.questions, activeWorkspace.topicMeta, selectedChapters, topic]);

  const targetExamDate = activeWorkspace.settings.targetExamDate || activeWorkspace.settings.examDate || null;
  const daysToExam = useMemo(() => {
    if (!targetExamDate) return null;
    const ms = Date.parse(`${targetExamDate}T23:59:59Z`) - Date.now();
    return Number.isFinite(ms) ? Math.ceil(ms / 86_400_000) : null;
  }, [targetExamDate]);

  const toggleChapter = (ch: string) => {
    setSelectedChapters((prev) =>
      prev.includes(ch) ? prev.filter((x) => x !== ch) : [...prev, ch]
    );
    setTopic('');
  };

  const resolvedMode: RunMode = timed && loopUntilTimeout ? 'timeboxed' : order;

  const handleStart = () => {
    startRun({
      mode: resolvedMode,
      count: resolvedMode === 'timeboxed' ? 'all' : count,
      timed,
      minutes,
      chapters: selectedChapters,
      topic,
      blindRecall,
    });
  };

  const chapterSummary =
    selectedChapters.length === 0
      ? `All chapters (${chapters.length})`
      : selectedChapters.length === 1
      ? selectedChapters[0]
      : `${selectedChapters.length} chapters selected`;

  return (
    <>
      <Modal
        open={runSetupOpen}
        onClose={closeRunSetup}
        title="Start a review session"
        description={`${matchCount} question${matchCount === 1 ? '' : 's'} in scope${
          daysToExam !== null && daysToExam >= 0 ? ` · Exam in ${daysToExam}d` : ''
        }`}
        size="md"
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setSavePromptOpen(true)}
              className="btn-glass inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 px-3 py-2 text-xs font-medium text-[var(--text-secondary)]"
            >
              <Bookmark className="h-3.5 w-3.5" />
              Save preset
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={closeRunSetup}
                className="btn-glass whitespace-nowrap shrink-0 px-3.5 py-2 text-sm font-medium text-[var(--text-secondary)]"
              >
                Cancel
              </button>
              <button
                type="button"
                data-autofocus
                disabled={matchCount === 0}
                onClick={handleStart}
                className="btn-primary whitespace-nowrap shrink-0 px-4 py-2 text-sm"
              >
                Begin session
              </button>
            </div>
          </div>
        }
      >
        <div className="space-y-5">
          {activeWorkspace.presets.length > 0 && (
            <div>
              <div className="mb-2 text-xs font-medium text-[var(--text-muted)]">Saved presets</div>
              <div className="flex flex-wrap gap-2">
                {activeWorkspace.presets.map((p) => (
                  <div
                    key={p.id}
                    className="inline-flex items-center rounded-lg border border-[var(--glass-line)] bg-[var(--bg-elevated)] text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        const isLoop = p.mode === 'timeboxed';
                        setOrder(p.mode === 'comprehensive' ? 'comprehensive' : 'targeted');
                        setCount(p.count);
                        setTimed(p.timed || isLoop);
                        setLoopUntilTimeout(isLoop);
                        setMinutes(p.minutes);
                        setSelectedChapters(p.chapters);
                        setTopic(p.topic);
                      }}
                      className="px-2.5 py-1.5 font-medium text-[var(--text-primary)] hover:opacity-80 whitespace-nowrap"
                    >
                      {p.name}
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete preset ${p.name}`}
                      onClick={() => setDeletePresetTarget({ id: p.id, name: p.name })}
                      className="border-l border-[var(--glass-line)] px-1.5 py-1.5 text-[var(--text-muted)] hover:text-[var(--state-due)]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Question ordering: 2 genuinely distinct choices */}
          <div>
            <div className="mb-2 text-xs font-medium text-[var(--text-muted)]">Question order</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {([
                {
                  id: 'targeted',
                  title: 'Smart mix',
                  desc: `Due and learning items first, plus a light mix of mastered cards (${activeWorkspace.settings.knownMixPct}%).`,
                },
                {
                  id: 'comprehensive',
                  title: 'Weakest first',
                  desc: 'Strictly lowest recall and highest-risk questions across your scope—no mastered filler.',
                },
              ] as Array<{ id: QuestionOrder; title: string; desc: string }>).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setOrder(item.id)}
                  aria-pressed={order === item.id}
                  className={`rounded-lg border p-3.5 text-left transition-colors ${
                    order === item.id
                      ? 'border-[var(--stripe-accent)]/60 bg-[var(--accent-soft)]'
                      : 'border-[var(--glass-line)] bg-[var(--bg-elevated)]/70 hover:border-[var(--glass-line-hover)]'
                  }`}
                >
                  <div className="text-sm font-medium text-[var(--text-primary)]">{item.title}</div>
                  <div className="mt-1 text-xs leading-relaxed text-[var(--text-muted)]">{item.desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Length + always-available time modifier */}
          <div className="space-y-3">
            <div>
              <div className="mb-2 text-xs font-medium text-[var(--text-muted)]">Questions</div>
              <div
                className={`tactile-track grid grid-cols-5 gap-1 p-1 ${
                  timed && loopUntilTimeout ? 'opacity-50' : ''
                }`}
                role="group"
                aria-label="Number of questions"
              >
                {RUN_COUNT_OPTIONS.map((opt) => {
                  const active = count === opt.value && !(timed && loopUntilTimeout);
                  const shortLabel = opt.value === 'all' ? 'All' : String(opt.value);
                  return (
                    <button
                      key={String(opt.value)}
                      type="button"
                      disabled={timed && loopUntilTimeout}
                      aria-pressed={active}
                      onClick={() => setCount(opt.value)}
                      className={`py-1.5 text-xs font-medium tabular-nums transition-colors whitespace-nowrap ${
                        active
                          ? 'tactile-thumb-accent'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {shortLabel}
                    </button>
                  );
                })}
              </div>
              {timed && loopUntilTimeout && (
                <p className="mt-1.5 text-xs text-[var(--text-muted)] tabular-nums">
                  Pulling all {matchCount} question{matchCount === 1 ? '' : 's'} in scope and looping until time expires.
                </p>
              )}
            </div>

            <div className="rounded-lg border border-[var(--glass-line)] bg-[var(--bg-elevated)]/40 px-3.5 py-3">
              <label className="flex cursor-pointer items-center justify-between gap-3">
                <div>
                  <span className="text-sm font-medium text-[var(--text-primary)]">Time limit</span>
                  <span className="ml-2 text-xs text-[var(--text-muted)]">Optional countdown for any session</span>
                </div>
                <input
                  type="checkbox"
                  checked={timed}
                  onChange={(e) => {
                    setTimed(e.target.checked);
                    if (!e.target.checked) setLoopUntilTimeout(false);
                  }}
                  className="h-4 w-4 shrink-0 accent-[var(--stripe-accent)]"
                />
              </label>

              {timed && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--glass-line)] pt-3">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
                    <span>Minutes</span>
                    <input
                      type="number"
                      min={1}
                      max={180}
                      value={minutes}
                      onChange={(e) => setMinutes(Math.max(1, Math.min(180, Number(e.target.value) || 10)))}
                      className="glass-input w-20 px-2.5 py-1 text-sm font-mono tabular-nums"
                    />
                  </label>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
                    <input
                      type="checkbox"
                      checked={loopUntilTimeout}
                      onChange={(e) => setLoopUntilTimeout(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[var(--stripe-accent)]"
                    />
                    <span>Loop questions until time runs out</span>
                  </label>
                </div>
              )}
            </div>
          </div>

          {/* Scope filters */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <span className="block text-xs font-medium text-[var(--text-muted)]">Chapters</span>
              <button
                ref={chapterBtnRef}
                type="button"
                aria-expanded={chapterPickerOpen}
                onClick={() => setChapterPickerOpen((o) => !o)}
                className="glass-input mt-1.5 flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm"
              >
                <span className="truncate">{chapterSummary}</span>
                <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
              </button>
              <AnchoredPopover
                open={chapterPickerOpen}
                onClose={() => setChapterPickerOpen(false)}
                anchorRef={chapterBtnRef}
                matchWidth
                maxHeight={240}
                zIndex={Z_POPOVER + 35}
              >
                <div className="p-1.5 space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedChapters([]);
                      setTopic('');
                    }}
                    className="flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  >
                    <span>All chapters</span>
                    {selectedChapters.length === 0 && <span className="text-[var(--text-muted)]">Selected</span>}
                  </button>
                  <div className="my-1 border-t border-[var(--glass-line)]" />
                  {chapters.map((ch) => {
                    const imp = getScopeImportance(activeWorkspace.topicMeta, ch);
                    return (
                      <label
                        key={ch}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-sm hover:bg-[var(--bg-subtle)]"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <input
                            type="checkbox"
                            checked={selectedChapters.includes(ch)}
                            onChange={() => toggleChapter(ch)}
                            className="h-4 w-4 accent-[var(--stripe-accent)]"
                          />
                          <span className={`truncate ${imp === 'skip' ? 'line-through opacity-60' : ''}`}>{ch}</span>
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)] capitalize">
                          {imp === 'core' ? 'Focus' : imp === 'glue' ? 'Light' : 'Hidden'}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </AnchoredPopover>
            </div>

            <label className="block text-xs font-medium text-[var(--text-muted)]">
              Topic (optional)
              <select
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="glass-input mt-1.5 w-full px-3 py-2 text-sm font-normal text-[var(--text-primary)]"
              >
                <option value="">All topics in scope</option>
                {topicsInScope.map((tp) => (
                  <option key={tp} value={tp}>
                    {tp}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Blind Recall option */}
          <label
            className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-[var(--glass-line)] px-3.5 py-2.5 text-sm text-[var(--text-secondary)]"
            title="Hides choices until you press R on each question. Locked for the full run once started."
          >
            <div>
              <span className="font-medium text-[var(--text-primary)]">Blind Recall</span>
              <span className="ml-2 text-xs text-[var(--text-muted)]">Hide choices until you press R</span>
            </div>
            <input
              type="checkbox"
              checked={blindRecall}
              onChange={(e) => setBlindRecall(e.target.checked)}
              className="h-4 w-4 shrink-0 accent-[var(--stripe-accent)]"
            />
          </label>

          {/* Quiet context footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--glass-line)] pt-3 text-xs text-[var(--text-muted)]">
            <span className="tabular-nums">
              Review pace: {effectiveConfig.label} ({Math.round(effectiveConfig.targetRetention * 100)}% target recall){' '}
              <button
                type="button"
                onClick={() => {
                  closeRunSetup();
                  setView('settings');
                }}
                className="font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline"
              >
                Adjust in Settings
              </button>
            </span>
            {activeWorkspace.settings.frqEnabled !== false && (
              <button
                type="button"
                onClick={() => {
                  closeRunSetup();
                  setView('frq');
                }}
                className="font-medium text-[var(--accent-text)] hover:underline whitespace-nowrap"
              >
                Open FRQ Practice →
              </button>
            )}
          </div>
        </div>
      </Modal>

      <PromptDialog
        open={savePromptOpen}
        title="Save run preset"
        label="Preset name"
        placeholder="e.g. Exam sprint (20 Q)"
        confirmLabel="Save preset"
        onConfirm={(name) => {
          saveRunPreset({
            name,
            mode: resolvedMode,
            count: resolvedMode === 'timeboxed' ? 'all' : count,
            timed,
            minutes,
            chapters: selectedChapters,
            topic,
          });
          setSavePromptOpen(false);
        }}
        onCancel={() => setSavePromptOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(deletePresetTarget)}
        title="Delete saved preset"
        message={`Remove "${deletePresetTarget?.name || ''}" from this workspace?`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          if (deletePresetTarget) deleteRunPreset(deletePresetTarget.id);
          setDeletePresetTarget(null);
        }}
        onCancel={() => setDeletePresetTarget(null)}
      />
    </>
  );
}
