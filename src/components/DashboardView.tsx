import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Play,
  RotateCcw,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import { useOsmosis } from '../context/OsmosisContext';
import {
  computeAggregateStats,
  computeTopicStats,
  formatDuration,
  getScopeImportance,
  localDateKey,
  resolveEffectiveConfig,
  SCOPE_IMPORTANCE_LABELS,
} from '../core/engine';
import type { KeyPointCard, MasteryStage, ScopeImportance } from '../core/types';
import { CalendarWidget } from './ui/CalendarWidget';
import { ConfirmDialog } from './ui/ConfirmDialog';

const STAGE_META: Array<{ key: MasteryStage; colorVar: string }> = [
  { key: 'mastered', colorVar: 'var(--state-mastered)' },
  { key: 'consolidating', colorVar: 'var(--state-learning)' },
  { key: 'learning', colorVar: 'var(--state-learning)' },
  { key: 'due', colorVar: 'var(--state-due)' },
  { key: 'unseen', colorVar: 'var(--state-unseen)' },
];

/**
 * Interactive Daily Key Points flashcard stack seated directly inside the Overview hero.
 * Lets learners cycle through today's highest-priority takeaways right on arrival.
 */
function DailyKeyPointsDeck({
  cards,
  totalCards,
  onToggleLearned,
  onOpenDeck,
  onOpenAll,
}: {
  cards: KeyPointCard[];
  totalCards: number;
  onToggleLearned: (card: KeyPointCard) => void;
  onOpenDeck: (chapter: string, topic: string) => void;
  onOpenAll: () => void;
}) {
  const [index, setIndex] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [isFocused, setIsFocused] = useState(false);
  const [slideDir, setSlideDir] = useState<'none' | 'left' | 'right'>('none');
  const safeIndex = cards.length > 0 ? index % cards.length : 0;
  const active = cards[safeIndex] || null;

  const step = useCallback(
    (delta: number) => {
      if (!cards.length) return;
      setSlideDir(delta > 0 ? 'right' : 'left');
      window.setTimeout(() => {
        setIndex((cur) => (cur + delta + cards.length) % cards.length);
        setSlideDir('none');
      }, 110);
    },
    [cards.length]
  );

  // Mouse-hover & focus capture: ArrowLeft, ArrowRight, Space cycle cards like the full UI
  useEffect(() => {
    if ((!isHovered && !isFocused) || cards.length < 2) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === 'ArrowRight' || e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        step(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        step(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isHovered, isFocused, cards.length, step]);

  if (!active) {
    return (
      <div
        data-tour="daily-deck"
        className="tactile-track flex flex-col justify-between p-4"
      >
        <div className="flex items-baseline justify-between gap-2 text-[11px] text-[var(--text-muted)]">
          <span>Daily key points</span>
          <span className="font-mono tabular-nums">0 cards</span>
        </div>
        <div className="my-5 text-xs leading-relaxed text-[var(--text-muted)]">
          No key-point cards yet. Add takeaways in Key-Point Cards to cycle through them here each day.
        </div>
        <button
          type="button"
          onClick={onOpenAll}
          className="btn-glass self-start px-3 py-1.5 text-xs font-medium text-[var(--text-primary)]"
        >
          Open Key-Point Cards
        </button>
      </div>
    );
  }

  const displayBullets = active.bullets && active.bullets.length > 0 ? active.bullets : null;
  const activeCapture = isHovered || isFocused;

  return (
    <div
      data-tour="daily-deck"
      className="relative flex flex-col justify-between outline-none"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onFocusCapture={() => setIsFocused(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsFocused(false);
        }
      }}
    >
      {/* Stacked back cards for physical deck depth */}
      {cards.length > 1 && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-1.5 left-2 right-0 top-2 border border-[var(--border-base)] bg-[var(--bg-subtle)]"
          />
          {cards.length > 2 && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-3 left-4 -right-1 top-4 border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
            />
          )}
        </>
      )}

      <div
        className={`relative flex min-h-[188px] flex-col justify-between border bg-[var(--bg-elevated)] p-4 shadow-[var(--tactile-shadow)] transition-all duration-150 ${
          activeCapture ? 'border-[var(--accent-border)]' : 'border-[var(--border-strong)]'
        } ${
          slideDir === 'right'
            ? 'translate-x-5 opacity-45'
            : slideDir === 'left'
            ? '-translate-x-5 opacity-45'
            : 'translate-x-0 opacity-100'
        }`}
      >
        <div className="flex items-baseline justify-between gap-2 text-[11.5px] text-[var(--text-secondary)]">
          <span className="font-medium text-[var(--text-primary)]">Daily key points</span>
          <span className="flex items-center gap-2 font-mono tabular-nums text-[var(--text-secondary)]">
            {activeCapture && cards.length > 1 && (
              <span className="text-[10.5px] text-[var(--accent-text)]">← → Space</span>
            )}
            <span>
              {safeIndex + 1} / {cards.length}
              {totalCards > cards.length ? ` (${totalCards} total)` : ''}
            </span>
          </span>
        </div>

        <button
          type="button"
          onClick={() => onOpenDeck(active.chapter, active.topic)}
          className="group my-3 min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)]"
          title="Open this deck in Key-Point Cards"
        >
          <div className="truncate text-[11.5px] text-[var(--text-muted)]">
            {active.chapter} · {active.topic}
          </div>
          {displayBullets ? (
            <ul className="mt-2 space-y-1 text-[13.5px] leading-snug text-[var(--text-primary)] group-hover:text-[var(--accent-text)] transition-colors list-disc pl-4">
              {displayBullets.slice(0, 3).map((b, i) => (
                <li key={i} className="line-clamp-1">{b}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-[14px] font-medium leading-relaxed text-[var(--text-primary)] group-hover:text-[var(--accent-text)] transition-colors line-clamp-3">
              {active.point}
            </p>
          )}
        </button>

        <div className="flex items-center justify-between gap-2 border-t border-[var(--glass-line)] pt-2.5">
          <button
            type="button"
            onClick={() => onToggleLearned(active)}
            className={`inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium transition-colors ${
              active.reviewedAt
                ? 'text-[var(--state-mastered)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>{active.reviewedAt ? 'Learned' : 'Mark learned'}</span>
          </button>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => step(-1)}
              aria-label="Previous daily key point"
              className="btn-glass inline-flex h-8 w-8 items-center justify-center text-[var(--text-primary)]"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => step(1)}
              aria-label="Next daily key point"
              className="btn-glass inline-flex h-8 w-8 items-center justify-center text-[var(--text-primary)]"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function DashboardView() {
  const {
    activeWorkspace,
    openRunSetup,
    startRun,
    resumeDraft,
    discardDraft,
    openCardsForTopic,
    setScopeImportance,
    mutateActiveWorkspace,
    setView,
  } = useOsmosis();

  const [query, setQuery] = useState('');
  const [chaptersMode, setChaptersMode] = useState<'mcq' | 'frq'>('mcq');
  const [expandedChapters, setExpandedChapters] = useState<Set<string>>(() => new Set());
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);

  const stats = useMemo(() => computeAggregateStats(activeWorkspace), [activeWorkspace]);
  const topicRows = useMemo(() => computeTopicStats(activeWorkspace), [activeWorkspace]);
  const effectiveConfig = useMemo(
    () => resolveEffectiveConfig(activeWorkspace.settings),
    [activeWorkspace.settings]
  );

  const totalQ = activeWorkspace.questions.length;
  const masteredPct = totalQ > 0 ? Math.round((stats.stageCounts.mastered / totalQ) * 100) : 0;

  const dailyCards = useMemo(() => {
    const cards = activeWorkspace.cards;
    if (!cards.length) return [];
    const todayOrd = Math.floor(Date.parse(`${localDateKey()}T00:00:00Z`) / 86_400_000);
    const start = Math.abs(todayOrd) % cards.length;
    const count = Math.min(5, cards.length);
    return Array.from({ length: count }, (_, i) => cards[(start + i) % cards.length]);
  }, [activeWorkspace.cards]);

  const toggleDailyCardLearned = (card: KeyPointCard) => {
    const nextStamp = card.reviewedAt ? null : new Date().toISOString();
    mutateActiveWorkspace((ws) => ({
      ...ws,
      cards: ws.cards.map((c) => (c.id === card.id ? { ...c, reviewedAt: nextStamp, updatedAt: new Date().toISOString() } : c)),
    }));
  };

  const chapters = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<string, typeof topicRows>();
    for (const row of topicRows) {
      if (q && !`${row.chapter} ${row.topic}`.toLowerCase().includes(q)) continue;
      if (!map.has(row.chapter)) map.set(row.chapter, []);
      map.get(row.chapter)!.push(row);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [topicRows, query]);

  const frqPrompts = activeWorkspace.frqPrompts || [];
  const showFrqSection = activeWorkspace.settings.frqEnabled !== false || frqPrompts.length > 0;

  const frqCountByChapter = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of frqPrompts) {
      const ch = p.chapter || 'Unsorted';
      map.set(ch, (map.get(ch) || 0) + 1);
    }
    return map;
  }, [frqPrompts]);

  const frqChapters = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<string, typeof frqPrompts>();
    for (const p of frqPrompts) {
      const ch = p.chapter || 'Unsorted';
      if (q && !`${ch} ${p.topic} ${p.prompt}`.toLowerCase().includes(q)) continue;
      if (!map.has(ch)) map.set(ch, []);
      map.get(ch)!.push(p);
    }
    return Array.from(map.entries())
      .map(([chapter, items]) => ({
        chapter,
        items,
        attempted: items.filter((p) => p.attempts.length > 0).length,
      }))
      .sort((a, b) => a.chapter.localeCompare(b.chapter));
  }, [frqPrompts, query]);

  const launchFrqChapter = (chapter: string) => {
    try {
      window.sessionStorage.setItem(
        'osmosis:frqLaunch',
        JSON.stringify({ chapters: [chapter], count: 'all' })
      );
    } catch {
      // ignore storage errors
    }
    setView('frq');
  };

  const toggleChapter = (ch: string) => {
    setExpandedChapters((prev) => {
      const next = new Set(prev);
      if (next.has(ch)) next.delete(ch);
      else next.add(ch);
      return next;
    });
  };

  const ringSegments = useMemo(() => {
    if (totalQ === 0) return [];
    const r = 28;
    const circ = 2 * Math.PI * r;
    let offset = 0;
    return STAGE_META.map(({ key, colorVar }) => {
      const count = stats.stageCounts[key];
      const len = (count / totalQ) * circ;
      const seg = { key, colorVar, len, offset, count };
      offset += len;
      return seg;
    }).filter((s) => s.count > 0);
  }, [stats.stageCounts, totalQ]);

  const readinessHeadline =
    totalQ === 0
      ? 'Add questions to start studying'
      : stats.stageCounts.due > 0
      ? `${stats.stageCounts.due} due for review`
      : stats.stageCounts.unseen > 0
      ? `${stats.stageCounts.unseen} new question${stats.stageCounts.unseen === 1 ? '' : 's'} ready`
      : 'All caught up';

  const targetExamDate = activeWorkspace.settings.targetExamDate || activeWorkspace.settings.examDate || null;
  const daysToExam = useMemo(() => {
    if (!targetExamDate) return null;
    const ms = Date.parse(`${targetExamDate}T23:59:59Z`) - Date.now();
    if (!Number.isFinite(ms)) return null;
    return Math.ceil(ms / 86_400_000);
  }, [targetExamDate]);

  const readinessSubline =
    totalQ === 0
      ? 'Import a deck or add questions to get started.'
      : stats.stageCounts.due > 0
      ? `Review these before you forget them${daysToExam !== null && daysToExam >= 0 ? ` · ${daysToExam}d to exam` : ''}${stats.skippedCount > 0 ? ` · ${stats.skippedCount} hidden` : ''}.`
      : `${totalQ} questions across ${chapters.length} chapter${chapters.length === 1 ? '' : 's'} · ${effectiveConfig.passesToMaster} pass${effectiveConfig.passesToMaster === 1 ? '' : 'es'} to master${daysToExam !== null && daysToExam >= 0 ? ` · ${daysToExam}d to exam` : ''}${stats.skippedCount > 0 ? ` · ${stats.skippedCount} hidden` : ''}`;

  const activeDraft = activeWorkspace.activeDraft;

  return (
    <div className="animate-osmosis-in mx-auto max-w-[1220px] space-y-5 p-4 sm:p-6 lg:p-8">
      {/* Signature Hero with Daily Key Points Flashcard Stack */}
      <section className="raycast-hero rounded-[16px] p-5 sm:p-7">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(290px,0.95fr)] lg:items-stretch">
          <div className="flex flex-col justify-between min-w-0">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-[var(--text-secondary)]">
                <span>{activeWorkspace.name}</span>
                <span aria-hidden="true" className="opacity-50">·</span>
                <span>{effectiveConfig.label} schedule</span>
                <span aria-hidden="true" className="opacity-50">·</span>
                <span className="font-mono tabular-nums">{stats.streak.current}d streak</span>
              </div>
              <h2 className="font-display text-2xl font-semibold tracking-[-0.03em] text-[var(--text-primary)] sm:text-[34px] sm:leading-[1.1] text-balance">
                {activeDraft
                  ? `Paused: ${activeDraft.label}`
                  : readinessHeadline}
              </h2>
              <p className="max-w-lg text-[14px] leading-relaxed text-[var(--text-secondary)] tabular-nums">
                {activeDraft
                  ? `${activeDraft.results.length} of ${activeDraft.items.length} answered · ${formatDuration(activeDraft.activeDurationMs)} active`
                  : readinessSubline}
              </p>
            </div>

            <div className="mt-7 flex flex-wrap items-center gap-2.5">
              {activeDraft ? (
                <>
                  <button
                    type="button"
                    data-tour="start-review"
                    onClick={resumeDraft}
                    className="btn-primary inline-flex items-center gap-2 px-4 py-2.5 text-[13.5px] whitespace-nowrap shrink-0"
                  >
                    <ArrowRight className="h-4 w-4" />
                    Resume session
                  </button>
                  <button
                    type="button"
                    onClick={() => openRunSetup()}
                    className="btn-glass inline-flex items-center gap-2 px-4 py-2.5 text-[13.5px] font-medium text-[var(--text-primary)] whitespace-nowrap shrink-0"
                  >
                    New session
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiscardConfirmOpen(true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Discard
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  data-tour="start-review"
                  onClick={() => openRunSetup()}
                  className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-[13.5px] whitespace-nowrap shrink-0"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Start session
                </button>
              )}
            </div>
          </div>

          <DailyKeyPointsDeck
            cards={dailyCards}
            totalCards={activeWorkspace.cards.length}
            onToggleLearned={toggleDailyCardLearned}
            onOpenDeck={(chapter, topic) => openCardsForTopic(chapter, topic)}
            onOpenAll={() => setView('flashcards')}
          />
        </div>
      </section>

      {/* Hairline Metrics Ribbon */}
      <section className="glass-panel grid grid-cols-2 overflow-hidden lg:grid-cols-4 divide-y divide-[var(--glass-line)] lg:divide-y-0 lg:divide-x">
        <button
          type="button"
          onClick={() =>
            stats.stageCounts.due > 0
              ? startRun({
                  mode: 'targeted',
                  count: 'all',
                  prioritizeUnmastered: true,
                  label: 'Due review',
                })
              : openRunSetup()
          }
          className="flex flex-col justify-between p-4 sm:p-5 text-left transition-colors hover:bg-[var(--bg-hover)]/45 border-r border-[var(--glass-line)] lg:border-r-0"
        >
          <span className="text-xs font-medium text-[var(--text-secondary)]">Due now</span>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-display text-3xl font-semibold tracking-[-0.03em] tabular-nums text-[var(--state-due)]">
              {stats.stageCounts.due}
            </span>
            <span className="text-xs text-[var(--text-muted)]">items</span>
          </div>
          <span className="mt-1.5 text-xs text-[var(--text-muted)]">
            {stats.todayDurationMs > 0 ? `${formatDuration(stats.todayDurationMs)} today` : 'No sessions today'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setView('statistics')}
          className="flex flex-col justify-between p-4 sm:p-5 text-left transition-colors hover:bg-[var(--bg-hover)]/45"
        >
          <span className="text-xs font-medium text-[var(--text-secondary)]">In progress</span>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-display text-3xl font-semibold tracking-[-0.03em] tabular-nums text-[var(--state-learning)]">
              {stats.stageCounts.learning + stats.stageCounts.consolidating}
            </span>
            <span className="text-xs text-[var(--text-muted)]">active</span>
          </div>
          <span className="mt-1.5 text-xs text-[var(--text-muted)]">
            Learning &amp; almost there
          </span>
        </button>

        <button
          type="button"
          onClick={() => setView('statistics')}
          className="flex flex-col justify-between p-4 sm:p-5 text-left transition-colors hover:bg-[var(--bg-hover)]/45 border-r border-[var(--glass-line)] lg:border-r-0"
        >
          <span className="text-xs font-medium text-[var(--text-secondary)]">Mastered</span>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-display text-3xl font-semibold tracking-[-0.03em] tabular-nums text-[var(--state-mastered)]">
              {stats.stageCounts.mastered}
            </span>
            <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
              / {totalQ}
            </span>
          </div>
          <span className="mt-1.5 text-xs text-[var(--text-muted)]">
            {stats.accuracyPct}% overall accuracy
          </span>
        </button>

        <button
          type="button"
          onClick={() => setView('statistics')}
          className="flex items-center justify-between gap-3 p-4 sm:p-5 text-left transition-colors hover:bg-[var(--bg-hover)]/45"
        >
          <div className="min-w-0">
            <span className="text-xs font-medium text-[var(--text-secondary)]">Progress</span>
            <div className="mt-2 font-display text-3xl font-semibold tracking-[-0.03em] tabular-nums text-[var(--text-primary)]">
              {masteredPct}%
            </div>
            <span className="mt-1.5 block text-xs text-[var(--text-muted)] truncate">
              View statistics →
            </span>
          </div>
          <div className="relative h-[68px] w-[68px] shrink-0">
            <svg viewBox="0 0 68 68" className="h-full w-full -rotate-90" aria-hidden="true">
              <circle cx="34" cy="34" r="28" fill="none" stroke="var(--border-hairline)" strokeWidth="6" />
              {ringSegments.map((seg) => (
                <circle
                  key={seg.key}
                  cx="34"
                  cy="34"
                  r="28"
                  fill="none"
                  stroke={seg.colorVar}
                  strokeWidth="6"
                  strokeDasharray={`${seg.len} ${2 * Math.PI * 28 - seg.len}`}
                  strokeDashoffset={-seg.offset}
                />
              ))}
            </svg>
          </div>
        </button>
      </section>

      {/* Main Split: Generous Chapters & Topics + Compact Study Streak */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.95fr)_minmax(276px,0.8fr)] lg:items-start">
        {/* Chapter / Topic Accordions */}
        <section className="glass-panel overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-[var(--glass-line)] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-3">
              <div>
                <h3 className="font-display text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                  Chapters &amp; topics
                </h3>
                <p className="text-xs text-[var(--text-muted)] tabular-nums">
                  {chaptersMode === 'mcq'
                    ? `${chapters.length} chapter${chapters.length === 1 ? '' : 's'} · ${topicRows.length} topic${topicRows.length === 1 ? '' : 's'}`
                    : `${frqChapters.length} chapter${frqChapters.length === 1 ? '' : 's'} · ${frqPrompts.length} prompt${frqPrompts.length === 1 ? '' : 's'}`}
                </p>
              </div>
              {showFrqSection && (
                <div
                  className="tactile-track inline-flex items-center gap-0.5 p-0.5 text-[11px]"
                  role="group"
                  aria-label="Chapter content type"
                >
                  <button
                    type="button"
                    aria-pressed={chaptersMode === 'mcq'}
                    onClick={() => setChaptersMode('mcq')}
                    className={`px-2.5 py-1 leading-none transition-colors whitespace-nowrap ${
                      chaptersMode === 'mcq'
                        ? 'tactile-thumb-accent font-medium'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Multiple choice
                  </button>
                  <button
                    type="button"
                    aria-pressed={chaptersMode === 'frq'}
                    onClick={() => setChaptersMode('frq')}
                    className={`px-2.5 py-1 leading-none transition-colors whitespace-nowrap ${
                      chaptersMode === 'frq'
                        ? 'tactile-thumb-accent font-medium'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    Free Response{frqPrompts.length > 0 ? ` (${frqPrompts.length})` : ''}
                  </button>
                </div>
              )}
            </div>
            <label className="relative block w-full sm:w-56">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={chaptersMode === 'mcq' ? 'Filter topics...' : 'Filter prompts...'}
                aria-label="Filter chapters or topics"
                className="glass-input w-full py-1.5 pl-8 pr-3 text-sm"
              />
            </label>
          </div>

          {chaptersMode === 'frq' ? (
            frqChapters.length === 0 ? (
              <div className="p-10 text-center space-y-3 text-sm text-[var(--text-muted)]">
                <p>No free-response prompts yet.</p>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      window.sessionStorage.setItem('osmosis:libraryTab', 'frq');
                    } catch {
                      // ignore storage errors
                    }
                    setView('library');
                  }}
                  className="btn-glass px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)]"
                >
                  Add in Question Bank
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[var(--glass-line)]">
                {frqChapters.map(({ chapter, items, attempted }) => {
                  const pct = items.length > 0 ? Math.round((attempted / items.length) * 100) : 0;
                  return (
                    <div
                      key={chapter}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 hover:bg-[var(--bg-subtle)]/40 transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[14px] font-medium text-[var(--text-primary)]">
                          {chapter}
                        </div>
                        <div className="mt-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                          {attempted}/{items.length} attempted
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="tactile-track hidden h-2.5 w-20 overflow-hidden md:flex">
                          {pct > 0 && (
                            <div
                              className="h-full bg-[var(--state-mastered)]"
                              style={{ width: `${pct}%` }}
                            />
                          )}
                        </div>
                        <span className="w-9 text-right font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                          {pct}%
                        </span>
                        <button
                          type="button"
                          onClick={() => launchFrqChapter(chapter)}
                          className="btn-glass px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] whitespace-nowrap"
                        >
                          Practice
                        </button>
                        <button
                          type="button"
                          aria-label={`Session options for ${chapter}`}
                          title="Session options"
                          onClick={() =>
                            openRunSetup({
                              sessionType: 'frq',
                              chapters: [chapter],
                              label: chapter,
                            })
                          }
                          className="btn-glass inline-flex h-8 w-8 items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : chapters.length === 0 ? (
            <div className="p-10 text-center text-sm text-[var(--text-muted)]">No matching topics found.</div>
          ) : (
            <div className="divide-y divide-[var(--glass-line)]">
              {chapters.map(([chapter, rows]) => {
                const isOpen = expandedChapters.has(chapter) || query.trim().length > 0;
                const chTotal = rows.reduce((n, r) => n + r.total, 0);
                const chMastered = rows.reduce((n, r) => n + r.mastered, 0);
                const chLearning = rows.reduce((n, r) => n + r.learning + r.consolidating, 0);
                const chDue = rows.reduce((n, r) => n + r.due, 0);
                const chPct = chTotal > 0 ? Math.round((chMastered / chTotal) * 100) : 0;
                const chLearningPct = chTotal > 0 ? Math.round((chLearning / chTotal) * 100) : 0;
                const chDuePct = chTotal > 0 ? Math.round((chDue / chTotal) * 100) : 0;
                const chImportance = getScopeImportance(activeWorkspace.topicMeta, chapter);
                const chFrqCount = frqCountByChapter.get(chapter) || 0;

                return (
                  <div key={chapter} className={chImportance === 'skip' ? 'opacity-60' : ''}>
                    <div className="flex flex-wrap items-center gap-3 px-5 py-3.5 hover:bg-[var(--bg-subtle)]/40 transition-colors">
                      <button
                        type="button"
                        onClick={() => toggleChapter(chapter)}
                        aria-expanded={isOpen}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        {isOpen ? (
                          <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-secondary)]" />
                        )}
                        <span className="truncate text-[14px] font-medium text-[var(--text-primary)]">{chapter}</span>
                        <span className="hidden text-xs text-[var(--text-muted)] sm:inline tabular-nums whitespace-nowrap">
                          {chMastered}/{chTotal}{chDue > 0 ? ` · ${chDue} due` : ''}{chFrqCount > 0 ? ` · ${chFrqCount} FRQ` : ''}
                        </span>
                      </button>
                      <div className="flex items-center gap-2 shrink-0">
                        {/* Tactile 3D scope control */}
                        <div
                          className="tactile-track hidden sm:inline-flex items-center gap-0.5 p-0.5 text-[11px]"
                          role="group"
                          aria-label={`Priority for ${chapter}`}
                        >
                          {(['core', 'glue', 'skip'] as ScopeImportance[]).map((imp) => (
                            <button
                              key={imp}
                              type="button"
                              aria-pressed={chImportance === imp}
                              onClick={() => setScopeImportance('chapter', chapter, imp)}
                              className={`px-2 py-1 leading-none transition-colors whitespace-nowrap ${
                                chImportance === imp
                                  ? imp === 'skip'
                                    ? 'tactile-thumb font-medium'
                                    : imp === 'glue'
                                    ? 'tactile-thumb-learning font-medium'
                                    : 'tactile-thumb-accent font-medium'
                                  : 'border border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {SCOPE_IMPORTANCE_LABELS[imp]}
                            </button>
                          ))}
                        </div>
                        {/* High-contrast multi-segment chapter bar: green mastered, yellow in progress, red due */}
                        <div
                          className="tactile-track hidden h-2.5 w-20 overflow-hidden md:flex"
                          title={`${chMastered} mastered · ${chLearning} in progress · ${chDue} due`}
                        >
                          {chPct > 0 && (
                            <div className="h-full bg-[var(--state-mastered)]" style={{ width: `${chPct}%` }} />
                          )}
                          {chLearningPct > 0 && (
                            <div className="h-full bg-[var(--state-learning)]" style={{ width: `${chLearningPct}%` }} />
                          )}
                          {chDuePct > 0 && (
                            <div className="h-full bg-[var(--state-due)]" style={{ width: `${chDuePct}%` }} />
                          )}
                        </div>
                        <span className="w-9 text-right font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                          {chPct}%
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            startRun({
                              mode: 'targeted',
                              count: 'all',
                              chapters: [chapter],
                              prioritizeUnmastered: true,
                              label: chapter,
                            });
                          }}
                          className="btn-glass px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] whitespace-nowrap shrink-0"
                        >
                          {chDue > 0 ? 'Review' : 'Practice'}
                        </button>
                        <button
                          type="button"
                          aria-label={`Session options for ${chapter}`}
                          title="Session options"
                          onClick={(e) => {
                            e.stopPropagation();
                            openRunSetup({
                              chapters: [chapter],
                              label: chapter,
                            });
                          }}
                          className="btn-glass inline-flex h-8 w-8 items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {isOpen && (
                      <div className="divide-y divide-[var(--glass-line)] border-t border-[var(--glass-line)] bg-[var(--bg-canvas)]/45">
                        <div className="flex items-center justify-between gap-3 py-2 pl-12 pr-5 text-xs text-[var(--text-muted)]">
                          <span>{rows.length} topic{rows.length === 1 ? '' : 's'}</span>
                          <span>{effectiveConfig.passesToMaster} pass{effectiveConfig.passesToMaster === 1 ? '' : 'es'} to master</span>
                        </div>
                        {rows.map((row) => {
                          const total = Math.max(1, row.total);
                          const masterPct = (row.mastered / total) * 100;
                          const almostPct = (row.consolidating / total) * 100;
                          const learningPct = (row.learning / total) * 100;
                          const duePct = (row.due / total) * 100;

                          const stageParts: string[] = [`${row.mastered}/${row.total} mastered`];
                          if (row.consolidating > 0) {
                            stageParts.push(
                              `${row.consolidating} at 1/${effectiveConfig.passesToMaster}`
                            );
                          }
                          if (row.learning > 0) stageParts.push(`${row.learning} learning`);
                          if (row.due > 0) stageParts.push(`${row.due} due`);
                          if (row.unseen > 0) stageParts.push(`${row.unseen} new`);
                          if (row.leechCount > 0) stageParts.push(`${row.leechCount} missed often`);

                          return (
                            <div
                              key={row.key}
                              className="flex flex-wrap items-center justify-between gap-3 py-3 pl-12 pr-5 text-sm"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="font-medium text-[var(--text-primary)]">{row.topic}</div>
                                <div className="mt-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                                  {stageParts.join(' · ')}
                                </div>
                                {/* High-contrast multi-segment stage bar: green mastered, yellow in progress, red due */}
                                <div
                                  className="tactile-track mt-2 flex h-2 w-full max-w-[260px] overflow-hidden"
                                  role="img"
                                  aria-label={stageParts.join(', ')}
                                >
                                  {masterPct > 0 && (
                                    <div className="h-full bg-[var(--state-mastered)]" style={{ width: `${masterPct}%` }} />
                                  )}
                                  {almostPct + learningPct > 0 && (
                                    <div
                                      className="h-full bg-[var(--state-learning)]"
                                      style={{ width: `${almostPct + learningPct}%` }}
                                    />
                                  )}
                                  {duePct > 0 && (
                                    <div className="h-full bg-[var(--state-due)]" style={{ width: `${duePct}%` }} />
                                  )}
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                {/* Tactile 3D priority toggle */}
                                <div
                                  className="tactile-track inline-flex items-center gap-0.5 p-0.5 text-[11px]"
                                  role="group"
                                  aria-label={`Priority for ${row.topic}`}
                                >
                                  {(['core', 'glue', 'skip'] as ScopeImportance[]).map((imp) => (
                                    <button
                                      key={imp}
                                      type="button"
                                      aria-pressed={row.importance === imp}
                                      onClick={() => setScopeImportance('topic', row.key, imp)}
                                      className={`px-2 py-1 leading-none transition-colors whitespace-nowrap ${
                                        row.importance === imp
                                          ? imp === 'skip'
                                            ? 'tactile-thumb font-medium'
                                            : imp === 'glue'
                                            ? 'tactile-thumb-learning font-medium'
                                            : 'tactile-thumb-accent font-medium'
                                          : 'border border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                                      }`}
                                    >
                                      {SCOPE_IMPORTANCE_LABELS[imp]}
                                    </button>
                                  ))}
                                </div>
                                {row.leechCount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => openCardsForTopic(row.chapter, row.topic)}
                                    className="px-2 py-1.5 text-xs font-medium text-[var(--wrong)] hover:bg-[var(--state-due-soft)] whitespace-nowrap"
                                  >
                                    Study cards
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    startRun({
                                      mode: 'targeted',
                                      count: 'all',
                                      chapters: [row.chapter],
                                      topic: row.topic,
                                      prioritizeUnmastered: true,
                                      label: row.topic,
                                    })
                                  }
                                  className="btn-glass px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] whitespace-nowrap"
                                >
                                  {row.due > 0 ? 'Review' : 'Practice'}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Side Rail */}
        <div className="space-y-5">
          <section className="glass-panel p-5">
            <div className="mb-3 flex items-baseline justify-between">
              <h3 className="font-display text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                Study streak
              </h3>
              <span className="font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                {stats.streak.studyDays}d total
              </span>
            </div>
            <CalendarWidget sessions={activeWorkspace.sessions} compact />
            {stats.leechCount > 0 && (
              <div className="mt-4 flex items-center gap-2 border-t border-[var(--glass-line)] pt-3 text-xs text-[var(--state-due)]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span className="tabular-nums">
                  {stats.leechCount} frequently missed question{stats.leechCount === 1 ? '' : 's'}.
                </span>
              </div>
            )}
          </section>
        </div>
      </div>

      <ConfirmDialog
        open={discardConfirmOpen}
        title="Discard active draft"
        message="This stops the current unfinished run. Questions you already answered will keep their updated review history."
        confirmLabel="Discard draft"
        destructive
        onConfirm={() => {
          discardDraft();
          setDiscardConfirmOpen(false);
        }}
        onCancel={() => setDiscardConfirmOpen(false)}
      />
    </div>
  );
}
