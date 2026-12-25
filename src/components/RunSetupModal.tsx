import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, ChevronDown, Trash2 } from 'lucide-react';
import type { RunCountOption, RunMode, StrictnessPresetId } from '../core/types';
import { getScopeImportance, RUN_COUNT_OPTIONS, STRICTNESS_PRESETS } from '../core/engine';
import { useOsmosis } from '../context/OsmosisContext';
import { Modal } from './ui/Modal';
import { AnchoredPopover } from './ui/AnchoredPopover';
import { PromptDialog } from './ui/PromptDialog';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { Z_POPOVER } from './ui/Portal';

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

  const [mode, setMode] = useState<RunMode>('targeted');
  const [count, setCount] = useState<RunCountOption>(activeWorkspace.settings.defaultCount);
  const [timed, setTimed] = useState(false);
  const [minutes, setMinutes] = useState(10);
  const [selectedChapters, setSelectedChapters] = useState<string[]>([]);
  const [topic, setTopic] = useState('');
  const [presetOverride, setPresetOverride] = useState<StrictnessPresetId>(activeWorkspace.settings.strictnessPreset);
  const [blindRecall, setBlindRecall] = useState(Boolean(activeWorkspace.settings.blindRecallDefault));

  const [chapterPickerOpen, setChapterPickerOpen] = useState(false);
  const chapterBtnRef = useRef<HTMLButtonElement>(null);

  const [savePromptOpen, setSavePromptOpen] = useState(false);
  const [deletePresetTarget, setDeletePresetTarget] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    if (!runSetupOpen) return;
    setMode(runSetupSeed?.mode || 'targeted');
    setCount(runSetupSeed?.count ?? activeWorkspace.settings.defaultCount);
    setTimed(Boolean(runSetupSeed?.timed || runSetupSeed?.mode === 'timeboxed'));
    setMinutes(runSetupSeed?.minutes || 10);
    setSelectedChapters(runSetupSeed?.chapters || []);
    setTopic(runSetupSeed?.topic || '');
    setPresetOverride(runSetupSeed?.presetOverride || activeWorkspace.settings.strictnessPreset);
    setBlindRecall(runSetupSeed?.blindRecall ?? Boolean(activeWorkspace.settings.blindRecallDefault));
    setChapterPickerOpen(false);
  }, [
    runSetupOpen,
    runSetupSeed,
    activeWorkspace.settings.defaultCount,
    activeWorkspace.settings.strictnessPreset,
    activeWorkspace.settings.blindRecallDefault,
  ]);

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

  const handleStart = () => {
    startRun({
      mode,
      count,
      timed: mode === 'timeboxed' ? true : timed,
      minutes,
      chapters: selectedChapters,
      topic,
      presetOverride,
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
        title="Configure study session"
        description={`${matchCount} question${matchCount === 1 ? '' : 's'} currently in scope.`}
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
                        setMode(p.mode);
                        setCount(p.count);
                        setTimed(p.timed);
                        setMinutes(p.minutes);
                        setSelectedChapters(p.chapters);
                        setTopic(p.topic);
                        if (p.strictnessPreset) setPresetOverride(p.strictnessPreset);
                      }}
                      className="px-2.5 py-1.5 font-medium text-[var(--text-primary)] hover:opacity-80"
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

          <div>
            <div className="mb-2 text-xs font-medium text-[var(--text-muted)]">Session mode</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {([
                { id: 'targeted', title: 'Targeted', desc: 'Prioritizes due & weak items' },
                { id: 'comprehensive', title: 'Comprehensive', desc: 'Lowest retrievability first' },
                { id: 'timeboxed', title: 'Timed Focus', desc: 'Loops until time runs out' },
              ] as Array<{ id: RunMode; title: string; desc: string }>).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setMode(item.id);
                    if (item.id === 'timeboxed') setTimed(true);
                  }}
                  aria-pressed={mode === item.id}
                  className={`rounded-lg border p-3 text-left transition-colors ${
                    mode === item.id
                      ? 'border-[var(--stripe-accent)]/60 bg-[var(--accent-soft)]'
                      : 'border-[var(--glass-line)] bg-[var(--bg-elevated)]/70 hover:border-[var(--glass-line-hover)]'
                  }`}
                >
                  <div className="text-sm font-medium text-[var(--text-primary)]">{item.title}</div>
                  <div className="mt-0.5 text-xs text-[var(--text-muted)]">{item.desc}</div>
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {mode !== 'timeboxed' ? (
              <label className="block text-sm font-medium text-[var(--text-secondary)]">
                Question count
                <select
                  value={String(count)}
                  onChange={(e) => {
                    const v = e.target.value;
                    setCount(v === 'all' ? 'all' : (Number(v) as RunCountOption));
                  }}
                  className="glass-input mt-1.5 w-full px-3 py-2 text-sm"
                >
                  {RUN_COUNT_OPTIONS.map((opt) => (
                    <option key={String(opt.value)} value={String(opt.value)}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="block text-sm font-medium text-[var(--text-secondary)]">
                Duration (minutes)
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={minutes}
                  onChange={(e) => setMinutes(Math.max(1, Math.min(180, Number(e.target.value) || 10)))}
                  className="glass-input mt-1.5 w-full px-3 py-2 text-sm font-mono tabular-nums"
                />
              </label>
            )}

            <label className="block text-sm font-medium text-[var(--text-secondary)]">
              Mastery strictness
              <select
                value={presetOverride}
                onChange={(e) => setPresetOverride(e.target.value as StrictnessPresetId)}
                className="glass-input mt-1.5 w-full px-3 py-2 text-sm"
              >
                {Object.values(STRICTNESS_PRESETS).map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.label} ({Math.round(preset.targetRetention * 100)}% retention)
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              {mode !== 'timeboxed' && (
                <>
                  <label className="inline-flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                    <input
                      type="checkbox"
                      checked={timed}
                      onChange={(e) => setTimed(e.target.checked)}
                      className="h-4 w-4 accent-[var(--stripe-accent)]"
                    />
                    Time limit
                  </label>
                  {timed && (
                    <label className="inline-flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                      <span>Min</span>
                      <input
                        type="number"
                        min={1}
                        max={180}
                        value={minutes}
                        onChange={(e) => setMinutes(Math.max(1, Math.min(180, Number(e.target.value) || 10)))}
                        className="glass-input w-20 px-2.5 py-1 text-sm font-mono tabular-nums"
                      />
                    </label>
                  )}
                </>
              )}
              <label
                className="inline-flex items-center gap-2 text-sm text-[var(--text-secondary)]"
                title="Hides choices until you press R on each question. Locked for the full run once started."
              >
                <input
                  type="checkbox"
                  checked={blindRecall}
                  onChange={(e) => setBlindRecall(e.target.checked)}
                  className="h-4 w-4 accent-[var(--stripe-accent)]"
                />
                <span>
                  Blind Recall
                  <span className="ml-1.5 text-xs text-[var(--text-muted)]">(press R per question)</span>
                </span>
              </label>
            </div>
            {daysToExam !== null && daysToExam >= 0 && (
              <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                Exam in {daysToExam}d · intervals capped
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <span className="block text-sm font-medium text-[var(--text-secondary)]">Chapters</span>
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
                        <span className="text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                          {imp}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </AnchoredPopover>
            </div>

            <label className="block text-sm font-medium text-[var(--text-secondary)]">
              Topic (optional)
              <select
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                className="glass-input mt-1.5 w-full px-3 py-2 text-sm"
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

          {activeWorkspace.settings.frqEnabled !== false && (
            <div className="flex items-center justify-between border-t border-[var(--glass-line)] pt-3 text-xs text-[var(--text-muted)]">
              <span>Want free-response synthesis practice instead?</span>
              <button
                type="button"
                onClick={() => {
                  closeRunSetup();
                  setView('frq');
                }}
                className="font-medium text-[var(--accent-text)] hover:underline"
              >
                Open FRQ Synthesis →
              </button>
            </div>
          )}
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
            mode,
            count,
            timed,
            minutes,
            chapters: selectedChapters,
            topic,
            strictnessPreset: presetOverride,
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
