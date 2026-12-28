import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Layers,
  Play,
  RotateCcw,
  Search,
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
  { key: 'consolidating', colorVar: 'var(--state-consolidating)' },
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
        <div className="flex items-baseline justify-between gap-2 text-[11px] text-[var(--text-muted)]">
          <span className="font-medium text-[var(--text-secondary)]">Daily key points</span>
          <span className="flex items-center gap-2 font-mono tabular-nums">
            {activeCapture && cards.length > 1 && (
              <span className="text-[10px] text-[var(--accent-text)]">← → Space</span>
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
          className="group my-3 min-w-0 flex-1 text-left"
          title="Open this chapter deck in Key-Point Cards"
        >
          <div className="truncate text-[11px] text-[var(--text-muted)]">
            {active.chapter} · {active.topic}
          </div>
          {displayBullets ? (
            <ul className="mt-1.5 space-y-1 text-[13px] leading-snug text-[var(--text-primary)] group-hover:text-[var(--accent-text)] transition-colors list-disc pl-4">
              {displayBullets.slice(0, 3).map((b, i) => (
                <li key={i} className="line-clamp-1">{b}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-1.5 text-[13.5px] font-medium leading-relaxed text-[var(--text-primary)] group-hover:text-[var(--accent-text)] transition-colors line-clamp-3">
              {active.point}
            </p>
          )}
        </button>

        <div className="flex items-center justify-between gap-2 border-t border-[var(--glass-line)] pt-2.5">
          <button
            type="button"
            onClick={() => onToggleLearned(active)}
            className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium transition-colors ${
              active.reviewedAt
                ? 'text-[var(--state-mastered)]'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>{active.reviewedAt ? 'Learned' : 'Mark learned'}</span>
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => step(-1)}
              aria-label="Previous daily key point"
              className="btn-glass inline-flex h-7 w-7 items-center justify-center text-[var(--text-secondary)]"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => step(1)}
              aria-label="Next daily key point"
              className="btn-glass inline-flex h-7 w-7 items-center justify-center text-[var(--text-secondary)]"
            >
              <ChevronRight className="h-3.5 w-3.5" />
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

  const recentSessions = useMemo(
    () => [...activeWorkspace.sessions].reverse().slice(0, 6),
    [activeWorkspace.sessions]
  );

  const readinessHeadline =
    totalQ === 0
      ? 'Load a deck to start building memory'
      : stats.stageCounts.due > 0
      ? `${stats.stageCounts.due} concept${stats.stageCounts.due === 1 ? '' : 's'} slipping past threshold`
      : stats.stageCounts.unseen > 0
      ? `${stats.stageCounts.unseen} fresh question${stats.stageCounts.unseen === 1 ? '' : 's'} waiting to absorb`
      : 'Everything is in equilibrium';

  const targetExamDate = activeWorkspace.settings.targetExamDate || activeWorkspace.settings.examDate || null;
  const daysToExam = useMemo(() => {
    if (!targetExamDate) return null;
    const ms = Date.parse(`${targetExamDate}T23:59:59Z`) - Date.now();
    if (!Number.isFinite(ms)) return null;
    return Math.ceil(ms / 86_400_000);
  }, [targetExamDate]);

  const readinessSubline =
    totalQ === 0
      ? 'Import JSON or add cards to map your first study membrane.'
      : stats.stageCounts.due > 0
      ? `Review overdue items before recall fades further${daysToExam !== null && daysToExam >= 0 ? ` · ${daysToExam}d to exam` : ''}${stats.skippedCount > 0 ? ` · ${stats.skippedCount} skipped` : ''}.`
      : `${totalQ} questions across ${chapters.length} chapter${chapters.length === 1 ? '' : 's'} · ${Math.round(effectiveConfig.targetRetention * 100)}% target retention${daysToExam !== null && daysToExam >= 0 ? ` · ${daysToExam}d to exam` : ''}${stats.skippedCount > 0 ? ` · ${stats.skippedCount} skipped` : ''}`;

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
                <>
                  <button
                    type="button"
                    data-tour="start-review"
                    onClick={() => openRunSetup()}
                    className="btn-primary inline-flex items-center gap-2 px-4 py-2.5 text-[13.5px] whitespace-nowrap shrink-0"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Start review
                  </button>
                  <button
                    type="button"
                    onClick={() => setView('flashcards')}
                    className="btn-glass inline-flex items-center gap-2 px-4 py-2.5 text-[13.5px] font-medium text-[var(--text-primary)] whitespace-nowrap shrink-0"
                  >
                    <Layers className="h-4 w-4" />
                    Key-point cards
                  </button>
                </>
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

      {/* Architectural Hairline Metrics Ribbon (replaces 4 generic floating shadcn KPI cards) */}
      <section className="glass-panel grid grid-cols-2 overflow-hidden rounded-[14px] lg:grid-cols-4 divide-y divide-[var(--glass-line)] lg:divide-y-0 lg:divide-x">
        <button
          type="button"
          onClick={() => setView('insights')}
          className="flex flex-col justify-between p-4 sm:p-5 text-left transition-colors hover:bg-[var(--bg-hover)]/45 border-r border-[var(--glass-line)] lg:border-r-0"
        >
          <span className="text-[12px] text-[var(--text-muted)]">Due for recall</span>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-display text-3xl font-semibold tracking-[-0.03em] tabular-nums text-[var(--state-due)]">
              {stats.stageCounts.due}
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">items</span>
          </div>
          <span className="mt-1.5 text-[11.5px] text-[var(--text-muted)]">
            {stats.todayDurationMs > 0 ? `${formatDuration(stats.todayDurationMs)} today` : 'No runs yet today'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setView('statistics')}
          className="flex flex-col justify-between p-4 sm:p-5 text-left transition-colors hover:bg-[var(--bg-hover)]/45"
        >
          <span className="text-[12px] text-[var(--text-muted)]">In motion</span>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-display text-3xl font-semibold tracking-[-0.03em] tabular-nums text-[var(--state-learning)]">
              {stats.stageCounts.learning + stats.stageCounts.consolidating}
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">active</span>
          </div>
          <span className="mt-1.5 text-[11.5px] text-[var(--text-muted)]">
            Learning &amp; consolidating
          </span>
        </button>

        <button
          type="button"
          onClick={() => setView('statistics')}
          className="flex flex-col justify-between p-4 sm:p-5 text-left transition-colors hover:bg-[var(--bg-hover)]/45 border-r border-[var(--glass-line)] lg:border-r-0"
        >
          <span className="text-[12px] text-[var(--text-muted)]">Mastered</span>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-display text-3xl font-semibold tracking-[-0.03em] tabular-nums text-[var(--state-mastered)]">
              {stats.stageCounts.mastered}
            </span>
            <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
              / {totalQ}
            </span>
          </div>
          <span className="mt-1.5 text-[11.5px] text-[var(--text-muted)]">
            {stats.accuracyPct}% overall accuracy
          </span>
        </button>

        <button
          type="button"
          onClick={() => setView('insights')}
          className="flex items-center justify-between gap-3 p-4 sm:p-5 text-left transition-colors hover:bg-[var(--bg-hover)]/45"
        >
          <div className="min-w-0">
            <span className="text-[12px] text-[var(--text-muted)]">Equilibrium</span>
            <div className="mt-2 font-display text-3xl font-semibold tracking-[-0.03em] tabular-nums text-[var(--text-primary)]">
              {masteredPct}%
            </div>
            <span className="mt-1.5 block text-[11.5px] text-[var(--text-muted)] truncate">
              Open knowledge map →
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

      {/* Main Split: Generous Deck Structure + Compact Study Rhythm */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.95fr)_minmax(276px,0.8fr)] lg:items-start">
        {/* Chapter / Topic Accordions */}
        <section className="glass-panel rounded-[14px] overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-[var(--glass-line)] px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h3 className="font-display text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                Deck structure
              </h3>
              <p className="text-xs text-[var(--text-muted)] tabular-nums">
                {chapters.length} chapter{chapters.length === 1 ? '' : 's'} · {topicRows.length} topic{topicRows.length === 1 ? '' : 's'}
              </p>
            </div>
            <label className="relative block w-full sm:w-60">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Filter topics..."
                aria-label="Filter chapters or topics"
                className="glass-input w-full py-1.5 pl-8 pr-3 text-sm"
              />
            </label>
          </div>

          {chapters.length === 0 ? (
            <div className="p-10 text-center text-sm text-[var(--text-muted)]">No matching topics found.</div>
          ) : (
            <div className="divide-y divide-[var(--glass-line)]">
              {chapters.map(([chapter, rows]) => {
                const isOpen = expandedChapters.has(chapter) || query.trim().length > 0;
                const chTotal = rows.reduce((n, r) => n + r.total, 0);
                const chMastered = rows.reduce((n, r) => n + r.mastered, 0);
                const chDue = rows.reduce((n, r) => n + r.due, 0);
                const chPct = chTotal > 0 ? Math.round((chMastered / chTotal) * 100) : 0;
                const chImportance = getScopeImportance(activeWorkspace.topicMeta, chapter);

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
                          <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                        )}
                        <span className="truncate text-[14px] font-medium text-[var(--text-primary)]">{chapter}</span>
                        <span className="hidden text-xs text-[var(--text-muted)] sm:inline tabular-nums">
                          {chMastered}/{chTotal}{chDue > 0 ? ` · ${chDue} due` : ''}
                        </span>
                      </button>
                      <div className="flex items-center gap-2 shrink-0">
                        <div
                          className="tactile-track hidden sm:inline-flex items-center gap-0.5 p-0.5 text-[10.5px]"
                          role="group"
                          aria-label={`Importance for ${chapter}`}
                        >
                          {(['core', 'glue', 'skip'] as ScopeImportance[]).map((imp) => (
                            <button
                              key={imp}
                              type="button"
                              aria-pressed={chImportance === imp}
                              onClick={() => setScopeImportance('chapter', chapter, imp)}
                              className={`px-2 py-0.5 capitalize transition-colors ${
                                chImportance === imp
                                  ? imp === 'skip'
                                    ? 'tactile-thumb font-medium'
                                    : imp === 'glue'
                                    ? 'tactile-thumb-learning font-medium'
                                    : 'tactile-thumb-accent font-medium'
                                  : 'border border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                              }`}
                            >
                              {SCOPE_IMPORTANCE_LABELS[imp]}
                            </button>
                          ))}
                        </div>
                        <div className="tactile-track hidden h-2 w-16 overflow-hidden md:block">
                          <div
                            className="h-full bg-[var(--state-mastered)]"
                            style={{ width: `${chPct}%` }}
                          />
                        </div>
                        <span className="w-9 text-right font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                          {chPct}%
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openRunSetup({
                              chapters: [chapter],
                              label: chapter,
                            });
                          }}
                          className="btn-glass px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] whitespace-nowrap shrink-0"
                        >
                          Drill
                        </button>
                      </div>
                    </div>

                    {isOpen && (
                      <div className="divide-y divide-[var(--glass-line)] border-t border-[var(--glass-line)] bg-[var(--bg-canvas)]/40">
                        <div className="flex items-center justify-between gap-3 py-2 pl-12 pr-5 text-xs text-[var(--text-muted)]">
                          <span>{rows.length} topic{rows.length === 1 ? '' : 's'} in this chapter</span>
                        </div>
                        {rows.map((row) => {
                          const rowMasterPct = row.total > 0 ? Math.round((row.mastered / row.total) * 100) : 0;
                          const rowExpPct = row.total > 0 ? Math.round(((row.total - row.unseen) / row.total) * 100) : 0;
                          return (
                            <div
                              key={row.key}
                              className="flex flex-wrap items-center justify-between gap-3 py-3 pl-12 pr-5 text-sm"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="font-medium text-[var(--text-primary)]">{row.topic}</div>
                                <div className="mt-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                                  {row.total} Q · {row.mastered} mastered · {Math.round(row.avgRetrievability * 100)}% recall
                                  {row.leechCount > 0 ? ` · ${row.leechCount} leech` : ''}
                                </div>
                                <div className="tactile-track relative mt-2 h-1.5 w-full max-w-[240px] overflow-hidden">
                                  <div
                                    className="absolute inset-y-0 left-0 bg-[var(--state-due)]/80"
                                    style={{ width: `${rowExpPct}%` }}
                                  />
                                  <div
                                    className="absolute inset-y-0 left-0 bg-[var(--state-mastered)]"
                                    style={{ width: `${rowMasterPct}%` }}
                                  />
                                </div>
                              </div>
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <div
                                  className="tactile-track inline-flex items-center gap-0.5 p-0.5 text-[10.5px]"
                                  role="group"
                                  aria-label={`Importance for ${row.topic}`}
                                >
                                  {(['core', 'glue', 'skip'] as ScopeImportance[]).map((imp) => (
                                    <button
                                      key={imp}
                                      type="button"
                                      aria-pressed={row.importance === imp}
                                      onClick={() => setScopeImportance('topic', row.key, imp)}
                                      className={`px-2 py-0.5 capitalize transition-colors ${
                                        row.importance === imp
                                          ? imp === 'skip'
                                            ? 'tactile-thumb font-medium'
                                            : imp === 'glue'
                                            ? 'tactile-thumb-learning font-medium'
                                            : 'tactile-thumb-accent font-medium'
                                          : 'border border-transparent text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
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
                                    className="px-2 py-1 text-xs font-medium text-[var(--wrong)] hover:bg-[var(--state-due-soft)]"
                                  >
                                    Review card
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
                                      label: row.topic,
                                    })
                                  }
                                  className="btn-glass px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
                                >
                                  Drill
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
          <section className="glass-panel rounded-[14px] p-5">
            <div className="mb-2 flex items-baseline justify-between">
              <h3 className="font-display text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                Study rhythm
              </h3>
              <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                {stats.streak.studyDays}d total
              </span>
            </div>
            <CalendarWidget sessions={activeWorkspace.sessions} compact />
            {stats.leechCount > 0 && (
              <div className="mt-4 flex items-center gap-2 border-t border-[var(--glass-line)] pt-3 text-xs text-[var(--state-due)]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span className="tabular-nums">
                  {stats.leechCount} recurring leech question{stats.leechCount === 1 ? '' : 's'} flagged.
                </span>
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Recent Real Sessions */}
      <section className="glass-panel rounded-[14px] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--glass-line)] px-5 py-3.5">
          <h3 className="font-display text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
            Recent sessions
          </h3>
          <button
            type="button"
            onClick={() => setView('statistics')}
            className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            View statistics →
          </button>
        </div>
        {recentSessions.length === 0 ? (
          <div className="p-8 text-center text-sm text-[var(--text-muted)]">
            Completed study runs will appear here with active time and accuracy.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--glass-line)] text-xs text-[var(--text-muted)]">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Date</th>
                  <th className="px-5 py-2.5 font-medium">Focus</th>
                  <th className="px-5 py-2.5 font-medium text-right">Score</th>
                  <th className="px-5 py-2.5 font-medium text-right">Active time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--glass-line)]">
                {recentSessions.map((s) => {
                  const pct = s.totalCount > 0 ? Math.round((s.correctCount / s.totalCount) * 100) : 0;
                  return (
                    <tr key={s.id} className="hover:bg-[var(--bg-subtle)]/40 transition-colors">
                      <td className="whitespace-nowrap px-5 py-2.5 font-mono text-xs tabular-nums text-[var(--text-muted)]">
                        {s.localDateKey}
                      </td>
                      <td className="px-5 py-2.5 text-[var(--text-primary)]">{s.mode}</td>
                      <td className="whitespace-nowrap px-5 py-2.5 text-right font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                        {s.correctCount}/{s.totalCount} ({pct}%)
                      </td>
                      <td className="whitespace-nowrap px-5 py-2.5 text-right font-mono text-xs tabular-nums text-[var(--text-muted)]">
                        {formatDuration(s.activeDurationMs)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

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
