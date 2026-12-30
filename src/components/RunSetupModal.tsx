import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, ChevronDown, ChevronRight, Trash2 } from 'lucide-react';
import type { RunCountOption, RunMode } from '../core/types';
import { getEffectiveStage, getScopeImportance, resolveEffectiveConfig } from '../core/engine';
import { useOsmosis } from '../context/OsmosisContext';
import { Modal } from './ui/Modal';
import { AnchoredPopover } from './ui/AnchoredPopover';
import { PromptDialog } from './ui/PromptDialog';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { Z_POPOVER } from './ui/Portal';

type SessionType = 'mcq' | 'frq' | 'cards';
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

  const [sessionType, setSessionType] = useState<SessionType>('mcq');
  const [order, setOrder] = useState<QuestionOrder>('targeted');
  const [count, setCount] = useState<RunCountOption>(activeWorkspace.settings.defaultCount);
  const [timed, setTimed] = useState(false);
  const [loopUntilTimeout, setLoopUntilTimeout] = useState(false);
  const [minutes, setMinutes] = useState(10);
  const [selectedChapters, setSelectedChapters] = useState<string[]>([]);
  const [topic, setTopic] = useState('');
  const [blindRecall, setBlindRecall] = useState(Boolean(activeWorkspace.settings.blindRecallDefault));
  const [unlearnedOnly, setUnlearnedOnly] = useState(false);
  const [editingScope, setEditingScope] = useState(true);
  const [moreOpen, setMoreOpen] = useState(false);

  const [chapterPickerOpen, setChapterPickerOpen] = useState(false);
  const chapterBtnRef = useRef<HTMLButtonElement>(null);

  const [savePromptOpen, setSavePromptOpen] = useState(false);
  const [deletePresetTarget, setDeletePresetTarget] = useState<{ id: string; name: string } | null>(null);

  const frqList = activeWorkspace.frqPrompts || [];
  const cardList = activeWorkspace.cards || [];
  const showFrqOption = activeWorkspace.settings.frqEnabled !== false || frqList.length > 0;

  useEffect(() => {
    if (!runSetupOpen) return;
    const seededTimeboxed = runSetupSeed?.mode === 'timeboxed';
    const hasSeedScope = Boolean((runSetupSeed?.chapters && runSetupSeed.chapters.length > 0) || runSetupSeed?.topic);
    const hasNonDefaultOptions =
      runSetupSeed?.mode === 'comprehensive' ||
      Boolean(runSetupSeed?.timed || seededTimeboxed) ||
      Boolean(runSetupSeed?.blindRecall);

    const defaultType: SessionType =
      runSetupSeed?.sessionType ??
      (activeWorkspace.questions.length > 0
        ? 'mcq'
        : frqList.length > 0
        ? 'frq'
        : cardList.length > 0
        ? 'cards'
        : 'mcq');

    setSessionType(defaultType);
    setOrder(runSetupSeed?.mode === 'comprehensive' ? 'comprehensive' : 'targeted');
    setCount(runSetupSeed?.count ?? activeWorkspace.settings.defaultCount);
    setTimed(Boolean(runSetupSeed?.timed || seededTimeboxed));
    setLoopUntilTimeout(seededTimeboxed);
    setMinutes(runSetupSeed?.minutes || 10);
    setSelectedChapters(runSetupSeed?.chapters || []);
    setTopic(runSetupSeed?.topic || '');
    setBlindRecall(runSetupSeed?.blindRecall ?? Boolean(activeWorkspace.settings.blindRecallDefault));
    setUnlearnedOnly(false);
    setEditingScope(!hasSeedScope);
    setMoreOpen(hasNonDefaultOptions);
    setChapterPickerOpen(false);
  }, [
    runSetupOpen,
    runSetupSeed,
    activeWorkspace.questions.length,
    activeWorkspace.settings.defaultCount,
    activeWorkspace.settings.blindRecallDefault,
    frqList.length,
    cardList.length,
  ]);

  const effectiveConfig = useMemo(
    () => resolveEffectiveConfig(activeWorkspace.settings),
    [activeWorkspace.settings]
  );

  const chapters = useMemo(() => {
    const source =
      sessionType === 'mcq'
        ? activeWorkspace.questions.map((q) => q.chapter || 'Unsorted')
        : sessionType === 'frq'
        ? frqList.map((f) => f.chapter || 'Unsorted')
        : cardList.map((c) => c.chapter || 'Unsorted');
    return Array.from(new Set(source)).sort();
  }, [sessionType, activeWorkspace.questions, frqList, cardList]);

  const topicsInScope = useMemo(() => {
    const items =
      sessionType === 'mcq'
        ? activeWorkspace.questions
        : sessionType === 'frq'
        ? frqList
        : cardList;
    const filtered = selectedChapters.length
      ? items.filter((item) => selectedChapters.includes(item.chapter || 'Unsorted'))
      : items;
    return Array.from(new Set(filtered.map((item) => item.topic || 'General'))).sort();
  }, [sessionType, activeWorkspace.questions, frqList, cardList, selectedChapters]);

  const scopeStats = useMemo(() => {
    if (sessionType === 'frq') {
      let total = 0;
      let unseen = 0;
      for (const f of frqList) {
        const ch = f.chapter || 'Unsorted';
        const tp = f.topic || 'General';
        if (selectedChapters.length && !selectedChapters.includes(ch)) continue;
        if (topic && tp !== topic) continue;
        if (getScopeImportance(activeWorkspace.topicMeta, ch, tp) === 'skip') continue;
        total += 1;
        if (f.attempts.length === 0) unseen += 1;
      }
      return { total, due: 0, unseen };
    }

    if (sessionType === 'cards') {
      let total = 0;
      let unseen = 0;
      for (const c of cardList) {
        const ch = c.chapter || 'Unsorted';
        const tp = c.topic || 'General';
        if (selectedChapters.length && !selectedChapters.includes(ch)) continue;
        if (topic && tp !== topic) continue;
        if (unlearnedOnly && c.reviewedAt) continue;
        total += 1;
        if (!c.reviewedAt) unseen += 1;
      }
      return { total, due: 0, unseen };
    }

    const now = Date.now();
    let total = 0;
    let due = 0;
    let unseen = 0;
    for (const q of activeWorkspace.questions) {
      const ch = q.chapter || 'Unsorted';
      const tp = q.topic || 'General';
      if (selectedChapters.length && !selectedChapters.includes(ch)) continue;
      if (topic && tp !== topic) continue;
      const imp = getScopeImportance(activeWorkspace.topicMeta, ch, tp);
      if (imp === 'skip') continue;
      total += 1;
      const stage = getEffectiveStage(q.progress, effectiveConfig, now, {
        importance: imp,
        confidenceEnabled: activeWorkspace.settings.confidenceEnabled,
      });
      if (stage === 'due') due += 1;
      else if (stage === 'unseen') unseen += 1;
    }
    return { total, due, unseen };
  }, [
    sessionType,
    activeWorkspace.questions,
    activeWorkspace.topicMeta,
    activeWorkspace.settings.confidenceEnabled,
    frqList,
    cardList,
    unlearnedOnly,
    effectiveConfig,
    selectedChapters,
    topic,
  ]);

  const countOptions = useMemo<Array<{ value: RunCountOption; label: string }>>(() => {
    const base: Array<{ value: RunCountOption; label: string }> = [
      { value: 5, label: '5' },
      { value: 10, label: '10' },
      { value: 20, label: '20' },
    ];
    if (scopeStats.total > 50 || count === 50) {
      base.push({ value: 50, label: '50' });
    }
    base.push({ value: 'all', label: 'All' });
    return base;
  }, [scopeStats.total, count]);

  const toggleChapter = (ch: string) => {
    setSelectedChapters((prev) =>
      prev.includes(ch) ? prev.filter((x) => x !== ch) : [...prev, ch]
    );
    setTopic('');
  };

  const resolvedMode: RunMode = timed && loopUntilTimeout ? 'timeboxed' : order;

  const handleStart = () => {
    if (sessionType === 'frq') {
      try {
        window.sessionStorage.setItem(
          'osmosis:frqLaunch',
          JSON.stringify({
            chapters: selectedChapters,
            topic,
            count,
          })
        );
      } catch {
        // ignore storage errors
      }
      closeRunSetup();
      setView('frq');
      return;
    }

    if (sessionType === 'cards') {
      try {
        window.sessionStorage.setItem(
          'osmosis:cardsLaunch',
          JSON.stringify({
            chapters: selectedChapters,
            topic,
            count,
            unlearnedOnly,
          })
        );
      } catch {
        // ignore storage errors
      }
      closeRunSetup();
      setView('flashcards');
      return;
    }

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
      : `${selectedChapters.length} chapters`;

  const lockedScopeLabel = topic
    ? topic
    : selectedChapters.length === 1
    ? selectedChapters[0]
    : `${selectedChapters.length} chapters`;

  const itemNoun =
    sessionType === 'mcq' ? 'questions' : sessionType === 'frq' ? 'prompts' : 'cards';

  const subtitleParts: string[] = [];
  if (scopeStats.due > 0) subtitleParts.push(`${scopeStats.due} due`);
  if (scopeStats.unseen > 0) subtitleParts.push(`${scopeStats.unseen} new`);
  if (subtitleParts.length === 0) subtitleParts.push(`${scopeStats.total} ready`);

  const activeExtraCount =
    (order === 'comprehensive' ? 1 : 0) + (timed ? 1 : 0) + (blindRecall ? 1 : 0);

  const typeOptions: Array<{ id: SessionType; label: string; count: number }> = [
    { id: 'mcq', label: 'Multiple choice', count: activeWorkspace.questions.length },
    ...(showFrqOption
      ? [{ id: 'frq' as SessionType, label: 'Free Response', count: frqList.length }]
      : []),
    { id: 'cards', label: 'Cards', count: cardList.length },
  ];

  return (
    <>
      <Modal
        open={runSetupOpen}
        onClose={closeRunSetup}
        title="Start session"
        description={`${subtitleParts.join(' · ')} · ${scopeStats.total} ${itemNoun} in scope`}
        size="md"
        footer={
          <div className="flex w-full items-center justify-end gap-2">
            <button
              type="button"
              onClick={closeRunSetup}
              className="btn-glass whitespace-nowrap shrink-0 px-4 py-2 text-sm font-medium text-[var(--text-secondary)]"
            >
              Cancel
            </button>
            <button
              type="button"
              data-autofocus
              disabled={scopeStats.total === 0}
              onClick={handleStart}
              className="btn-primary whitespace-nowrap shrink-0 px-5 py-2 text-sm"
            >
              Start
            </button>
          </div>
        }
      >
        <div className="space-y-5">
          {/* Unified Study Type Switcher */}
          <div>
            <div className="mb-1.5 text-xs font-medium text-[var(--text-muted)]">Type</div>
            <div
              className={`tactile-track grid gap-1 p-1 ${
                typeOptions.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
              }`}
              role="group"
              aria-label="Study session type"
            >
              {typeOptions.map((opt) => {
                const active = sessionType === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setSessionType(opt.id);
                      setTopic('');
                    }}
                    className={`flex items-center justify-center gap-1.5 py-2 px-2 text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'tactile-thumb-accent'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <span>{opt.label}</span>
                    <span className="font-mono text-[11px] tabular-nums opacity-75">{opt.count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Saved presets (MCQ only, shown once user has presets) */}
          {sessionType === 'mcq' && activeWorkspace.presets.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-medium text-[var(--text-muted)]">Saved presets</div>
              <div className="flex flex-wrap gap-2">
                {activeWorkspace.presets.map((p) => (
                  <div
                    key={p.id}
                    className="inline-flex items-center border border-[var(--glass-line)] bg-[var(--bg-elevated)] text-xs"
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
                        setEditingScope(true);
                        if (isLoop || p.timed || p.mode === 'comprehensive') setMoreOpen(true);
                      }}
                      className="px-2.5 py-1.5 font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] whitespace-nowrap"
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

          {/* Scope: locked to selected chapter when launched from a chapter row */}
          {!editingScope && (selectedChapters.length > 0 || topic) ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3 border border-[var(--glass-line)] bg-[var(--bg-elevated)]/60 px-3.5 py-2.5">
                <div className="min-w-0 text-sm text-[var(--text-primary)]">
                  <span className="text-xs text-[var(--text-muted)] mr-2">Chapter</span>
                  <span className="font-medium truncate">{lockedScopeLabel}</span>
                </div>
                <span className="text-xs font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                  {scopeStats.total} {itemNoun}
                </span>
              </div>
              {selectedChapters.length === 1 && topicsInScope.length > 1 && (
                <label className="block text-xs font-medium text-[var(--text-muted)]">
                  Topic (optional)
                  <select
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    className="glass-input mt-1.5 w-full px-3 py-2 text-sm font-normal text-[var(--text-primary)]"
                  >
                    <option value="">All topics in {selectedChapters[0]}</option>
                    {topicsInScope.map((tp) => (
                      <option key={tp} value={tp}>
                        {tp}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
                      className="flex w-full items-center justify-between px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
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
                          className="flex cursor-pointer items-center justify-between gap-2 px-2.5 py-1.5 text-sm hover:bg-[var(--bg-subtle)]"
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
                          <span className="text-[11px] text-[var(--text-muted)]">
                            {imp === 'core' ? 'Focus' : imp === 'glue' ? 'Light' : 'Hidden'}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </AnchoredPopover>
              </div>

              <label className="block text-xs font-medium text-[var(--text-muted)]">
                Topic
                <select
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  className="glass-input mt-1.5 w-full px-3 py-2 text-sm font-normal text-[var(--text-primary)]"
                >
                  <option value="">All topics</option>
                  {topicsInScope.map((tp) => (
                    <option key={tp} value={tp}>
                      {tp}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}

          {/* Count */}
          <div>
            <div className="mb-1.5 text-xs font-medium text-[var(--text-muted)] capitalize">
              {itemNoun}
            </div>
            <div
              className={`tactile-track grid gap-1 p-1 ${
                countOptions.length === 5 ? 'grid-cols-5' : 'grid-cols-4'
              } ${sessionType === 'mcq' && timed && loopUntilTimeout ? 'opacity-50' : ''}`}
              role="group"
              aria-label={`Number of ${itemNoun}`}
            >
              {countOptions.map((opt) => {
                const active =
                  count === opt.value && !(sessionType === 'mcq' && timed && loopUntilTimeout);
                return (
                  <button
                    key={String(opt.value)}
                    type="button"
                    disabled={sessionType === 'mcq' && timed && loopUntilTimeout}
                    aria-pressed={active}
                    onClick={() => setCount(opt.value)}
                    className={`py-2 text-xs font-medium tabular-nums transition-colors whitespace-nowrap ${
                      active
                        ? 'tactile-thumb-accent'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
            {sessionType === 'mcq' && timed && loopUntilTimeout && (
              <p className="mt-1.5 text-xs text-[var(--text-muted)] tabular-nums">
                Repeats all {scopeStats.total} question{scopeStats.total === 1 ? '' : 's'} until time runs out.
              </p>
            )}
          </div>

          {/* Cards-specific filter */}
          {sessionType === 'cards' && (
            <label className="flex cursor-pointer items-center justify-between gap-3 border border-[var(--glass-line)] px-3.5 py-2.5 text-xs">
              <span className="font-medium text-[var(--text-primary)]">Unlearned cards only</span>
              <input
                type="checkbox"
                checked={unlearnedOnly}
                onChange={(e) => setUnlearnedOnly(e.target.checked)}
                className="h-4 w-4 shrink-0 accent-[var(--stripe-accent)]"
              />
            </label>
          )}

          {/* Progressive disclosure for MCQ options */}
          {sessionType === 'mcq' && (
            <div className="border-t border-[var(--glass-line)] pt-3">
              <button
                type="button"
                aria-expanded={moreOpen}
                onClick={() => setMoreOpen((o) => !o)}
                className="flex w-full items-center justify-between py-1 text-left text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <span className="inline-flex items-center gap-1.5">
                  {moreOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                  <span>More options</span>
                  {activeExtraCount > 0 && (
                    <span className="font-mono text-[11px] text-[var(--accent-text)]">
                      · {activeExtraCount} active
                    </span>
                  )}
                </span>
                <span className="text-[11px] font-normal text-[var(--text-muted)]">
                  Timer · order · hide choices
                </span>
              </button>

              {moreOpen && (
                <div className="mt-3 space-y-4 border-t border-[var(--border-hairline)] pt-3">
                  <div>
                    <div className="mb-1.5 text-xs font-medium text-[var(--text-muted)]">Question order</div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {([
                        {
                          id: 'targeted',
                          title: 'Recommended',
                          desc: 'Due and missed items first, plus light review.',
                        },
                        {
                          id: 'comprehensive',
                          title: 'Missed & weakest',
                          desc: 'Only lowest-scoring questions first.',
                        },
                      ] as Array<{ id: QuestionOrder; title: string; desc: string }>).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setOrder(item.id)}
                          aria-pressed={order === item.id}
                          className={`border p-3 text-left transition-colors ${
                            order === item.id
                              ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
                              : 'border-[var(--glass-line)] bg-[var(--bg-elevated)]/60 hover:border-[var(--glass-line-hover)]'
                          }`}
                        >
                          <div className="text-xs font-semibold text-[var(--text-primary)]">{item.title}</div>
                          <div className="mt-0.5 text-[11px] leading-snug text-[var(--text-muted)]">{item.desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="border border-[var(--glass-line)] bg-[var(--bg-elevated)]/40 px-3.5 py-2.5">
                    <label className="flex cursor-pointer items-center justify-between gap-3">
                      <span className="text-xs font-medium text-[var(--text-primary)]">Time limit</span>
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
                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--glass-line)] pt-2.5">
                        <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)]">
                          <span>Minutes</span>
                          <input
                            type="number"
                            min={1}
                            max={180}
                            value={minutes}
                            onChange={(e) => setMinutes(Math.max(1, Math.min(180, Number(e.target.value) || 10)))}
                            className="glass-input w-20 px-2.5 py-1 text-xs font-mono tabular-nums"
                          />
                        </label>
                        <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
                          <input
                            type="checkbox"
                            checked={loopUntilTimeout}
                            onChange={(e) => setLoopUntilTimeout(e.target.checked)}
                            className="h-3.5 w-3.5 accent-[var(--stripe-accent)]"
                          />
                          <span>Repeat until time runs out</span>
                        </label>
                      </div>
                    )}
                  </div>

                  <label className="flex cursor-pointer items-center justify-between gap-3 border border-[var(--glass-line)] px-3.5 py-2.5 text-xs">
                    <div>
                      <span className="font-medium text-[var(--text-primary)]">Hide choices first</span>
                      <span className="ml-2 text-[var(--text-muted)]">Press R to reveal options</span>
                    </div>
                    <input
                      type="checkbox"
                      checked={blindRecall}
                      onChange={(e) => setBlindRecall(e.target.checked)}
                      className="h-4 w-4 shrink-0 accent-[var(--stripe-accent)]"
                    />
                  </label>

                  <div className="flex items-center justify-end">
                    <button
                      type="button"
                      onClick={() => setSavePromptOpen(true)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      <Bookmark className="h-3.5 w-3.5" />
                      Save current setup as preset
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      <PromptDialog
        open={savePromptOpen}
        title="Save preset"
        label="Preset name"
        placeholder="e.g. 15 min sprint"
        confirmLabel="Save"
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
        title="Delete preset"
        message={`Remove "${deletePresetTarget?.name || ''}"?`}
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
