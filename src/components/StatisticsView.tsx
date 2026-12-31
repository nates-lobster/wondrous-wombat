import React, { useMemo, useState } from 'react';
import { AlertTriangle, Award, Layers, RotateCcw } from 'lucide-react';
import {
  computeAchievements,
  computeAggregateStats,
  computeTopicStats,
  formatDuration,
  getEffectiveStage,
  getStageLabel,
  localDateKey,
  resolveEffectiveConfig,
  topicCompositeKey,
} from '../core/engine';
import type { MasteryStage } from '../core/types';
import { useOsmosis } from '../context/OsmosisContext';
import { ConfirmDialog } from './ui/ConfirmDialog';

const STAGES: Array<{ id: MasteryStage; colorVar: string }> = [
  { id: 'mastered', colorVar: 'var(--state-mastered)' },
  { id: 'consolidating', colorVar: 'var(--state-consolidating)' },
  { id: 'learning', colorVar: 'var(--state-learning)' },
  { id: 'due', colorVar: 'var(--state-due)' },
  { id: 'unseen', colorVar: 'var(--state-unseen)' },
];

export function StatisticsView() {
  const { activeWorkspace, openCardsForTopic, logRecoveryEvent, acknowledgeLeech } = useOsmosis();

  // Recovery console state (strictly isolated from real practice stats)
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryChapter, setRecoveryChapter] = useState('');
  const [recoveryConfirmOpen, setRecoveryConfirmOpen] = useState(false);

  const stats = useMemo(() => computeAggregateStats(activeWorkspace), [activeWorkspace]);
  const topicRows = useMemo(() => computeTopicStats(activeWorkspace), [activeWorkspace]);
  const achievements = useMemo(() => computeAchievements(activeWorkspace), [activeWorkspace]);
  const effectiveConfig = useMemo(
    () => resolveEffectiveConfig(activeWorkspace.settings),
    [activeWorkspace.settings]
  );

  // 14-day real activity chart
  const chartDays = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of activeWorkspace.sessions) {
      const k = s.localDateKey || localDateKey(new Date(s.completedAt));
      map.set(k, (map.get(k) || 0) + s.totalCount);
    }
    const days: Array<{ key: string; label: string; count: number }> = [];
    const today = new Date();
    for (let i = 13; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const key = localDateKey(d);
      days.push({ key, label: `${d.getMonth() + 1}/${d.getDate()}`, count: map.get(key) || 0 });
    }
    return days;
  }, [activeWorkspace.sessions]);

  const maxDay = Math.max(1, ...chartDays.map((d) => d.count));

  const recentSessions = useMemo(
    () => [...activeWorkspace.sessions].reverse().slice(0, 12),
    [activeWorkspace.sessions]
  );

  const leechQuestions = useMemo(() => {
    return activeWorkspace.questions.filter((q) => {
      const st = getEffectiveStage(q.progress, effectiveConfig);
      return q.progress.leechFlag && st !== 'mastered';
    });
  }, [activeWorkspace.questions, effectiveConfig]);

  const hardestQuestions = useMemo(() => {
    return [...activeWorkspace.questions]
      .filter((q) => q.progress.seen > 0 && !q.progress.recoveredFlag)
      .sort((a, b) => b.progress.difficulty - a.progress.difficulty || b.progress.lapses - a.progress.lapses)
      .slice(0, 6);
  }, [activeWorkspace.questions]);

  const slowestQuestions = useMemo(() => {
    return [...activeWorkspace.questions]
      .filter((q) => q.progress.avgActiveSeconds > 0 && !q.progress.recoveredFlag)
      .sort((a, b) => b.progress.avgActiveSeconds - a.progress.avgActiveSeconds)
      .slice(0, 6);
  }, [activeWorkspace.questions]);

  const chapters = useMemo(
    () => Array.from(new Set(activeWorkspace.questions.map((q) => q.chapter || 'Unsorted'))).sort(),
    [activeWorkspace.questions]
  );

  const unseenInRecoveryScope = useMemo(() => {
    return activeWorkspace.questions.filter((q) => {
      if (q.progress.seen > 0 || q.progress.recoveredFlag) return false;
      if (recoveryChapter && (q.chapter || 'Unsorted') !== recoveryChapter) return false;
      return true;
    });
  }, [activeWorkspace.questions, recoveryChapter]);

  const applyRecovery = () => {
    if (!unseenInRecoveryScope.length) return;
    const nowIso = new Date().toISOString();
    const targetIds = new Set(unseenInRecoveryScope.map((q) => q.id));
    const topicMap = new Map<string, { chapter: string; topic: string; count: number }>();
    for (const q of unseenInRecoveryScope) {
      const k = topicCompositeKey(q.chapter, q.topic);
      const cur = topicMap.get(k) || {
        chapter: q.chapter || 'Unsorted',
        topic: q.topic || 'General',
        count: 0,
      };
      cur.count += 1;
      topicMap.set(k, cur);
    }

    const updatedQuestions = activeWorkspace.questions.map((q) => {
      if (!targetIds.has(q.id)) return q;
      return {
        ...q,
        progress: {
          ...q.progress,
          stage: 'mastered' as MasteryStage,
          stability: 14,
          recoveredFlag: true,
          lastReviewedAt: nowIso,
          dueAt: new Date(Date.now() + 14 * 86_400_000).toISOString(),
        },
        updatedAt: nowIso,
      };
    });

    logRecoveryEvent(
      {
        id: `rec-${Date.now().toString(36)}`,
        createdAt: nowIso,
        recoveredCount: unseenInRecoveryScope.length,
        estimatedMs: unseenInRecoveryScope.length * 25_000,
        topics: Array.from(topicMap.values()),
      },
      updatedQuestions
    );
    setRecoveryConfirmOpen(false);
    setRecoveryOpen(false);
  };

  const totalQ = Math.max(1, activeWorkspace.questions.length);

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      {/* Real-practice smoked-glass hairline KPI ribbon */}
      <section className="glass-panel grid grid-cols-2 overflow-hidden rounded-[14px] sm:grid-cols-4 divide-y divide-[var(--glass-line)] sm:divide-y-0 sm:divide-x">
        {[
          { label: 'Real sessions', value: String(stats.sessionCount) },
          { label: 'Answers logged', value: String(stats.totalAnswers) },
          { label: 'Overall accuracy', value: `${stats.accuracyPct}%` },
          { label: 'Active study time', value: formatDuration(stats.totalDurationMs) },
        ].map((kpi) => (
          <div key={kpi.label} className="p-4 sm:p-5">
            <div className="text-[12px] text-[var(--text-muted)]">{kpi.label}</div>
            <div className="mt-1.5 font-display text-2xl font-semibold tracking-[-0.025em] tabular-nums text-[var(--text-primary)]">
              {kpi.value}
            </div>
          </div>
        ))}
      </section>

      {/* 14-day bar chart + 5-stage mastery bar */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="glass-panel rounded-2xl p-5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Last 14 days (questions answered)</h3>
          <div className="mt-4 flex h-44 items-end gap-1.5" role="img" aria-label="14-day study activity bar chart">
            {chartDays.map((day) => {
              const hPct = Math.round((day.count / maxDay) * 100);
              return (
                <div key={day.key} className="flex flex-1 flex-col items-center gap-1.5 min-w-0">
                  <div className="flex h-32 w-full items-end">
                    <div
                      title={`${day.key}: ${day.count} questions`}
                      className={`w-full rounded-t-md transition-[height] duration-200 ${
                        day.count > 0 ? 'bg-[var(--state-mastered)]' : 'bg-[var(--border-hairline)]'
                      }`}
                      style={{ height: day.count > 0 ? `${Math.max(8, hPct)}%` : '3px' }}
                    />
                  </div>
                  <span className="truncate font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                    {day.label}
                  </span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="glass-panel rounded-2xl p-5 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Mastery stage distribution</h3>
            <div className="mt-4 flex h-3 w-full overflow-hidden rounded-full border border-[var(--glass-line)] bg-[var(--bg-canvas)]/70">
              {STAGES.map(({ id, colorVar }) => {
                const count = stats.stageCounts[id];
                if (!count) return null;
                return (
                  <div
                    key={id}
                    title={`${getStageLabel(id)}: ${count}`}
                    style={{ width: `${(count / totalQ) * 100}%`, backgroundColor: colorVar }}
                  />
                );
              })}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs sm:grid-cols-3">
              {STAGES.map(({ id, colorVar }) => (
                <div key={id} className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <span
                      className="h-2.5 w-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: colorVar }}
                      aria-hidden="true"
                    />
                    {getStageLabel(id)}
                  </span>
                  <span className="font-mono tabular-nums text-[var(--text-primary)]">
                    {stats.stageCounts[id]}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-5 border-t border-[var(--border-hairline)] pt-3 text-xs text-[var(--text-muted)] tabular-nums">
            Streak: {stats.streak.current}d current · {stats.streak.best}d best · {stats.streak.studyDays} total study days
            {stats.recoveredCount > 0 ? ` · ${stats.realStageCounts.mastered} real mastered (${stats.recoveredCount} recovered excluded)` : ''}
          </div>
        </section>
      </div>

      {/* Topic strength & ETA table */}
      <section className="glass-panel overflow-hidden rounded-2xl">
        <div className="border-b border-[var(--border-hairline)] px-4 py-3">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Topic strength &amp; mastery estimate</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-muted)]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Topic</th>
                <th className="px-4 py-2.5 font-medium text-right">Mastered</th>
                <th className="px-4 py-2.5 font-medium text-right">Recall</th>
                <th className="px-4 py-2.5 font-medium text-right">Avg sec/Q</th>
                <th className="px-4 py-2.5 font-medium text-right">Est. to master</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {topicRows.map((r) => (
                <tr key={r.key}>
                  <td className="px-4 py-2.5">
                    <div className="font-medium text-[var(--text-primary)]">{r.topic}</div>
                    <div className="text-xs text-[var(--text-muted)]">{r.chapter}</div>
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                    {r.mastered}/{r.total}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                    {Math.round(r.avgRetrievability * 100)}%
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-[var(--text-muted)]">
                    {r.avgActiveSeconds.toFixed(1)}s
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-[var(--text-muted)]">
                    {r.mastered === r.total ? 'Done' : formatDuration(r.estSecondsToMaster * 1000)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Recent Real Sessions */}
      <section className="glass-panel overflow-hidden rounded-2xl">
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-4 py-3">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Recent sessions</h3>
          <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
            {activeWorkspace.sessions.length} total
          </span>
        </div>
        {recentSessions.length === 0 ? (
          <div className="p-8 text-center text-sm text-[var(--text-muted)]">
            Completed study runs will appear here with active time and accuracy.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Date</th>
                  <th className="px-4 py-2.5 font-medium">Focus</th>
                  <th className="px-4 py-2.5 font-medium text-right">Score</th>
                  <th className="px-4 py-2.5 font-medium text-right">Active time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {recentSessions.map((s) => {
                  const pct = s.totalCount > 0 ? Math.round((s.correctCount / s.totalCount) * 100) : 0;
                  return (
                    <tr key={s.id} className="hover:bg-[var(--bg-subtle)]/40 transition-colors">
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs tabular-nums text-[var(--text-muted)]">
                        {s.localDateKey}
                      </td>
                      <td className="px-4 py-2.5 text-[var(--text-primary)]">{s.mode}</td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                        {s.correctCount}/{s.totalCount} ({pct}%)
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-xs tabular-nums text-[var(--text-muted)]">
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

      {/* Leech, Hardest, Slowest */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="glass-panel rounded-2xl p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--state-due)]">
            <AlertTriangle className="h-4 w-4" />
            Frequently missed ({leechQuestions.length})
          </div>
          {leechQuestions.length === 0 ? (
            <p className="mt-3 text-xs text-[var(--text-muted)]">No frequently missed questions right now.</p>
          ) : (
            <div className="mt-3 divide-y divide-[var(--border-hairline)]">
              {leechQuestions.slice(0, 6).map((q) => (
                <div key={q.id} className="py-2.5 text-xs">
                  <p className="line-clamp-2 text-[var(--text-primary)]">{q.question}</p>
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[var(--text-muted)]">
                    <span className="font-mono tabular-nums">{q.progress.lapses} lapses</span>
                    <div className="flex items-center gap-2.5">
                      {!q.progress.leechAcknowledged && (
                        <button
                          type="button"
                          onClick={() => acknowledgeLeech(q.id)}
                          className="text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        >
                          Acknowledge
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openCardsForTopic(q.chapter, q.topic)}
                        className="inline-flex items-center gap-1 font-medium text-[var(--accent-text)] hover:underline"
                      >
                        <Layers className="h-3 w-3" />
                        Cards
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="glass-panel rounded-2xl p-5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Hardest questions</h3>
          {hardestQuestions.length === 0 ? (
            <p className="mt-3 text-xs text-[var(--text-muted)]">Answer questions to populate difficulty scores.</p>
          ) : (
            <div className="mt-3 divide-y divide-[var(--border-hairline)]">
              {hardestQuestions.map((q) => (
                <div key={q.id} className="py-2.5 text-xs">
                  <p className="line-clamp-2 text-[var(--text-primary)]">{q.question}</p>
                  <div className="mt-1 font-mono tabular-nums text-[var(--text-muted)]">
                    D {q.progress.difficulty.toFixed(1)} · {q.progress.lapses} lapses
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="glass-panel rounded-2xl p-5">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Slowest questions</h3>
          {slowestQuestions.length === 0 ? (
            <p className="mt-3 text-xs text-[var(--text-muted)]">Complete reviews to see response-time trends.</p>
          ) : (
            <div className="mt-3 divide-y divide-[var(--border-hairline)]">
              {slowestQuestions.map((q) => (
                <div key={q.id} className="py-2.5 text-xs">
                  <p className="line-clamp-2 text-[var(--text-primary)]">{q.question}</p>
                  <div className="mt-1 font-mono tabular-nums text-[var(--text-muted)]">
                    {q.progress.avgActiveSeconds.toFixed(1)}s avg
                    {typeof q.progress.lastLatencyRatio === 'number'
                      ? ` · Δ ${q.progress.lastLatencyRatio > 0 ? '+' : ''}${q.progress.lastLatencyRatio.toFixed(2)}`
                      : ''}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Achievements */}
      <section className="glass-panel rounded-2xl p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
          <Award className="h-4 w-4 text-[var(--state-learning)]" />
          Achievements
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {achievements.map((a) => {
            const stamped = activeWorkspace.achievements[a.id];
            const earned = Boolean(stamped || a.earned);
            return (
              <div
                key={a.id}
                className={`rounded-xl border p-3.5 ${
                  earned
                    ? 'border-[var(--state-mastered)]/45 bg-[var(--state-mastered-soft)]'
                    : 'border-[var(--glass-line)] bg-[var(--bg-elevated)]/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-[var(--text-primary)]">{a.name}</span>
                  <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                    {Math.round(a.progress * 100)}%
                  </span>
                </div>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">{a.detail}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Isolated Progress Recovery Console */}
      <section className="glass-panel rounded-2xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-[var(--text-primary)]">Progress recovery ledger</h3>
            <p className="text-xs text-[var(--text-muted)]">
              Marks previously studied unseen items as recovered without altering real accuracy, streaks, or charts.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setRecoveryOpen((o) => !o)}
            className="btn-glass inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            {recoveryOpen ? 'Hide console' : 'Open recovery console'}
          </button>
        </div>

        {recoveryOpen && (
          <div className="mt-4 flex flex-wrap items-end gap-3 border-t border-[var(--border-hairline)] pt-4">
            <label className="text-xs font-medium text-[var(--text-secondary)]">
              Chapter scope
              <select
                value={recoveryChapter}
                onChange={(e) => setRecoveryChapter(e.target.value)}
                className="glass-input mt-1 block px-3 py-1.5 text-sm"
              >
                <option value="">All chapters</option>
                {chapters.map((ch) => (
                  <option key={ch} value={ch}>
                    {ch}
                  </option>
                ))}
              </select>
            </label>
            <span className="pb-2 text-xs text-[var(--text-muted)] tabular-nums">
              {unseenInRecoveryScope.length} unseen question(s) in scope
            </span>
            <button
              type="button"
              disabled={unseenInRecoveryScope.length === 0}
              onClick={() => setRecoveryConfirmOpen(true)}
              className="btn-primary px-3.5 py-2 text-xs"
            >
              Mark as recovered
            </button>
          </div>
        )}

        {activeWorkspace.recoveryEvents.length > 0 && (
          <div className="mt-4 border-t border-[var(--border-hairline)] pt-3 text-xs text-[var(--text-muted)] space-y-1">
            {activeWorkspace.recoveryEvents.map((ev) => (
              <div key={ev.id} className="tabular-nums">
                {new Date(ev.createdAt).toLocaleDateString()} · {ev.recoveredCount} item(s) marked recovered (excluded from real stats)
              </div>
            ))}
          </div>
        )}
      </section>

      <ConfirmDialog
        open={recoveryConfirmOpen}
        title="Confirm progress recovery"
        message={`Mark ${unseenInRecoveryScope.length} unseen question(s) as recovered? They will schedule 14 days out and remain completely isolated from real practice statistics.`}
        confirmLabel="Mark recovered"
        onConfirm={applyRecovery}
        onCancel={() => setRecoveryConfirmOpen(false)}
      />
    </div>
  );
}
