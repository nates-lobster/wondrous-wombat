import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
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
  getEffectiveStage,
  getScopeImportance,
  localDateKey,
  resolveEffectiveConfig,
  sampleStratified,
  SCOPE_IMPORTANCE_LABELS,
} from '../core/engine';
import type { MasteryStage, ScopeImportance } from '../core/types';
import { CalendarWidget } from './ui/CalendarWidget';
import { ConfirmDialog } from './ui/ConfirmDialog';

const STAGE_META: Array<{ key: MasteryStage; colorVar: string }> = [
  { key: 'mastered', colorVar: 'var(--state-mastered)' },
  { key: 'consolidating', colorVar: 'var(--state-consolidating)' },
  { key: 'learning', colorVar: 'var(--state-learning)' },
  { key: 'due', colorVar: 'var(--state-due)' },
  { key: 'unseen', colorVar: 'var(--state-unseen)' },
];

function deterministicHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

/**
 * Live data-driven Osmosis diffusion membrane illustration:
 * each question in the active deck sits on the left (unseen / due / learning)
 * and diffuses across the curved semi-permeable membrane to the right as it
 * moves into consolidating and mastered stages.
 */
function MembraneEquilibrium({
  stageList,
  masteredPct,
}: {
  stageList: Array<{ id: string; stage: MasteryStage }>;
  masteredPct: number;
}) {
  const sample = useMemo(() => sampleStratified(stageList, 64), [stageList]);
  const particles = useMemo(() => {
    return sample.map((item, idx) => {
      const seedA = deterministicHash(`${item.id}-a`);
      const seedB = deterministicHash(`${item.id}-b`);
      const y = 18 + seedB * 116;
      const curveX = 110 + Math.sin((y / 152) * Math.PI) * 18;
      let x = 24;
      let color = 'var(--state-unseen)';
      let r = 2.6;
      if (item.stage === 'unseen') {
        x = 14 + seedA * 48;
        color = 'var(--state-unseen)';
        r = 2.2;
      } else if (item.stage === 'due') {
        x = curveX - 38 + seedA * 24;
        color = 'var(--state-due)';
        r = 3.2;
      } else if (item.stage === 'learning') {
        x = curveX - 18 + seedA * 20;
        color = 'var(--state-learning)';
        r = 3;
      } else if (item.stage === 'consolidating') {
        x = curveX + 12 + seedA * 28;
        color = 'var(--state-consolidating)';
        r = 3;
      } else {
        x = curveX + 36 + seedA * (96 - (curveX - 110));
        color = 'var(--state-mastered)';
        r = 3.3;
      }
      return { id: item.id, x, y, color, r, idx };
    });
  }, [sample]);

  return (
    <div className="relative flex flex-col justify-between rounded-[12px] border border-[var(--glass-line)] bg-[var(--bg-canvas)]/45 p-3.5 backdrop-blur-md">
      <div className="flex items-baseline justify-between gap-3 text-[11px] text-[var(--text-muted)]">
        <span>Diffusion field</span>
        <span className="font-mono tabular-nums text-[var(--text-secondary)]">
          {masteredPct}% equilibrated
        </span>
      </div>
      <svg
        viewBox="0 0 240 152"
        className="mt-1 h-[126px] w-full"
        role="img"
        aria-label={`Diffusion diagram showing ${masteredPct}% of questions equilibrated across the mastery membrane`}
      >
        {/* Subtle chamber zones */}
        <text x="12" y="14" fill="var(--text-muted)" fontSize="9.5" opacity="0.72">
          Recall queue
        </text>
        <text x="228" y="14" textAnchor="end" fill="var(--state-mastered)" fontSize="9.5" opacity="0.85">
          Retained
        </text>

        {/* Curved semi-permeable membrane */}
        <path
          d="M 110 18 Q 146 76 110 138"
          fill="none"
          stroke="var(--glass-line-hover)"
          strokeWidth="1.5"
          strokeDasharray="3 4"
        />
        <path
          d="M 110 18 Q 146 76 110 138"
          fill="none"
          stroke="var(--stripe-accent)"
          strokeOpacity="0.4"
          strokeWidth="5"
          filter="blur(6px)"
        />

        {/* Particles mapped from real question states */}
        {particles.map((p) => (
          <circle
            key={p.id}
            cx={p.x}
            cy={p.y}
            r={p.r}
            fill={p.color}
            fillOpacity={p.color === 'var(--state-unseen)' ? 0.55 : 0.92}
          />
        ))}
        {sample.length === 0 && (
          <text
            x="120"
            y="82"
            textAnchor="middle"
            fill="var(--text-muted)"
            fontSize="11"
          >
            Add questions to populate
          </text>
        )}
      </svg>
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

  const stageList = useMemo(
    () =>
      activeWorkspace.questions.map((q) => ({
        id: q.id,
        stage: getEffectiveStage(q.progress, effectiveConfig),
      })),
    [activeWorkspace.questions, effectiveConfig]
  );

  const totalQ = activeWorkspace.questions.length;
  const masteredPct = totalQ > 0 ? Math.round((stats.stageCounts.mastered / totalQ) * 100) : 0;

  const dailyCards = useMemo(() => {
    const cards = activeWorkspace.cards;
    if (!cards.length) return [];
    const todayOrd = Math.floor(Date.parse(`${localDateKey()}T00:00:00Z`) / 86_400_000);
    const start = Math.abs(todayOrd) % cards.length;
    const count = Math.min(3, cards.length);
    return Array.from({ length: count }, (_, i) => cards[(start + i) % cards.length]);
  }, [activeWorkspace.cards]);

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

  return (
    <div className="animate-osmosis-in mx-auto max-w-[1220px] space-y-5 p-4 sm:p-6 lg:p-8">
      {/* Resumable draft banner */}
      {activeWorkspace.activeDraft && (
        <div className="glass-panel flex flex-col gap-3 rounded-[14px] border-[var(--accent-border)] p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="text-sm font-medium text-[var(--text-primary)]">
              Paused run · {activeWorkspace.activeDraft.label}
            </div>
            <div className="mt-0.5 text-xs text-[var(--text-muted)] tabular-nums">
              {activeWorkspace.activeDraft.results.length} of{' '}
              {activeWorkspace.activeDraft.items.length} answered ·{' '}
              {formatDuration(activeWorkspace.activeDraft.activeDurationMs)} active
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setDiscardConfirmOpen(true)}
              className="btn-glass inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Discard
            </button>
            <button
              type="button"
              onClick={resumeDraft}
              className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs"
            >
              Resume run
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Signature Diffusion Stage Hero */}
      <section className="raycast-hero rounded-[16px] p-5 sm:p-7">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(240px,0.85fr)] lg:items-stretch">
          <div className="flex flex-col justify-between min-w-0">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-x-2 text-xs text-[var(--text-secondary)]">
                <span>{activeWorkspace.name}</span>
                <span aria-hidden="true" className="opacity-50">·</span>
                <span>{effectiveConfig.label} preset</span>
                <span aria-hidden="true" className="opacity-50">·</span>
                <span className="font-mono tabular-nums">{stats.streak.current}d streak</span>
              </div>
              <h2 className="font-display text-2xl font-semibold tracking-[-0.03em] text-[var(--text-primary)] sm:text-[34px] sm:leading-[1.1] text-balance">
                {readinessHeadline}
              </h2>
              <p className="max-w-lg text-[14px] leading-relaxed text-[var(--text-secondary)] tabular-nums">
                {readinessSubline}
              </p>
            </div>

            <div className="mt-7 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => openRunSetup()}
                className="btn-primary inline-flex items-center gap-2 px-4 py-2.5 text-[13.5px]"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Start review
              </button>
              <button
                type="button"
                onClick={() => setView('flashcards')}
                className="btn-glass inline-flex items-center gap-2 px-4 py-2.5 text-[13.5px] font-medium text-[var(--text-primary)]"
              >
                <Layers className="h-4 w-4" />
                Key-point cards
              </button>
            </div>
          </div>

          <MembraneEquilibrium stageList={stageList} masteredPct={masteredPct} />
        </div>
      </section>

      {/* Architectural Hairline Metrics Ribbon (replaces 4 generic floating shadcn KPI cards) */}
      <section className="glass-panel grid grid-cols-2 overflow-hidden rounded-[14px] lg:grid-cols-4 divide-y divide-[var(--glass-line)] lg:divide-y-0 lg:divide-x">
        <button
          type="button"
          onClick={() => openRunSetup({ mode: 'targeted' })}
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

      {/* Main Split: Chapters / Topics Directory + Side Rail (Key Points + Calendar) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(296px,0.9fr)] lg:items-start">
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
                      <div className="flex items-center gap-2.5 shrink-0">
                        <div
                          className="hidden sm:inline-flex items-center rounded-md border border-[var(--glass-line)] bg-[var(--bg-canvas)]/50 p-0.5 text-[10.5px]"
                          role="group"
                          aria-label={`Importance for ${chapter}`}
                        >
                          {(['core', 'glue', 'skip'] as ScopeImportance[]).map((imp) => (
                            <button
                              key={imp}
                              type="button"
                              aria-pressed={chImportance === imp}
                              onClick={() => setScopeImportance('chapter', chapter, imp)}
                              className={`rounded px-1.5 py-0.5 capitalize transition-colors ${
                                chImportance === imp
                                  ? imp === 'skip'
                                    ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                                    : imp === 'glue'
                                    ? 'bg-[var(--state-learning-soft)] text-[var(--state-learning)]'
                                    : 'bg-[var(--accent-soft)] text-[var(--text-primary)]'
                                  : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
                              }`}
                            >
                              {SCOPE_IMPORTANCE_LABELS[imp]}
                            </button>
                          ))}
                        </div>
                        <div className="hidden h-1 w-16 overflow-hidden rounded-full bg-[var(--border-hairline)] md:block">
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
                          onClick={() =>
                            startRun({
                              mode: 'targeted',
                              count: activeWorkspace.settings.defaultCount,
                              chapters: [chapter],
                              label: chapter,
                            })
                          }
                          className="btn-glass px-3 py-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          Practice
                        </button>
                      </div>
                    </div>

                    {isOpen && (
                      <div className="divide-y divide-[var(--glass-line)] border-t border-[var(--glass-line)] bg-[var(--bg-canvas)]/40">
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
                                <div className="relative mt-2 h-[3px] w-full max-w-[240px] overflow-hidden rounded-full bg-[var(--border-hairline)]">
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
                                  className="inline-flex items-center rounded-md border border-[var(--glass-line)] bg-[var(--bg-canvas)]/50 p-0.5 text-[10.5px]"
                                  role="group"
                                  aria-label={`Importance for ${row.topic}`}
                                >
                                  {(['core', 'glue', 'skip'] as ScopeImportance[]).map((imp) => (
                                    <button
                                      key={imp}
                                      type="button"
                                      aria-pressed={row.importance === imp}
                                      onClick={() => setScopeImportance('topic', row.key, imp)}
                                      className={`rounded px-1.5 py-0.5 capitalize transition-colors ${
                                        row.importance === imp
                                          ? imp === 'skip'
                                            ? 'bg-[var(--bg-hover)] text-[var(--text-primary)]'
                                            : imp === 'glue'
                                            ? 'bg-[var(--state-learning-soft)] text-[var(--state-learning)]'
                                            : 'bg-[var(--accent-soft)] text-[var(--text-primary)]'
                                          : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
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
                                    className="rounded-md px-2 py-1 text-xs font-medium text-[var(--state-due)] hover:bg-[var(--state-due-soft)]"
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
                                  className="rounded-md px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                                >
                                  Run topic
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
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="font-display text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                Daily key points
              </h3>
              <span className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                {activeWorkspace.cards.length} cards
              </span>
            </div>
            {dailyCards.length === 0 ? (
              <p className="mt-4 text-sm text-[var(--text-muted)]">
                No key-point cards yet. Add cards in Key-Point Cards.
              </p>
            ) : (
              <div className="mt-3 divide-y divide-[var(--glass-line)]">
                {dailyCards.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => openCardsForTopic(card.chapter, card.topic)}
                    className="block w-full py-3 text-left transition-colors group"
                  >
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {card.chapter} · {card.topic}
                    </div>
                    <p className="mt-1 text-[13.5px] leading-relaxed text-[var(--text-secondary)] group-hover:text-[var(--text-primary)] line-clamp-3">
                      {card.point}
                    </p>
                  </button>
                ))}
              </div>
            )}
            {stats.leechCount > 0 && (
              <div className="mt-3 pt-3 border-t border-[var(--glass-line)] flex items-center gap-2 text-xs text-[var(--state-due)]">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span className="tabular-nums">
                  {stats.leechCount} recurring leech question{stats.leechCount === 1 ? '' : 's'} flagged.
                </span>
              </div>
            )}
          </section>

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
