import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Flag } from 'lucide-react';
import type { StudySession } from '../../core/types';
import { formatDuration, localDateKey } from '../../core/engine';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

interface CalendarWidgetProps {
  sessions: StudySession[];
  examDate?: string | null;
  compact?: boolean;
  onSelectDate?: (dateKey: string) => void;
}

/**
 * Clean, frameless typographic activity calendar — browsable into future months
 * with highlighted exam date when configured.
 */
export function CalendarWidget({
  sessions,
  examDate = null,
  compact = false,
  onSelectDate,
}: CalendarWidgetProps) {
  const now = new Date();
  const todayKey = localDateKey(now);
  const cleanExamKey = examDate && /^\d{4}-\d{2}-\d{2}$/.test(examDate) ? examDate : null;

  const [cursorYear, setCursorYear] = useState(now.getFullYear());
  const [cursorMonth, setCursorMonth] = useState(now.getMonth());
  const [selectedKey, setSelectedKey] = useState<string>(todayKey);

  const byDate = useMemo(() => {
    const map = new Map<string, { count: number; totalQ: number; correctQ: number; durationMs: number }>();
    for (const s of sessions) {
      const k = s.localDateKey || localDateKey(new Date(s.completedAt));
      const existing = map.get(k) || { count: 0, totalQ: 0, correctQ: 0, durationMs: 0 };
      existing.count += 1;
      existing.totalQ += s.totalCount;
      existing.correctQ += s.correctCount;
      existing.durationMs += s.activeDurationMs;
      map.set(k, existing);
    }
    return map;
  }, [sessions]);

  // Allow browsing up to 24 months ahead (or past the exam date if further out)
  const maxMonthIndex = useMemo(() => {
    const base = (now.getFullYear() + 2) * 12 + now.getMonth();
    if (!cleanExamKey) return base;
    const [ey, em] = cleanExamKey.split('-').map(Number);
    const examIdx = ey * 12 + (em - 1) + 2;
    return Math.max(base, examIdx);
  }, [cleanExamKey, now.getFullYear(), now.getMonth()]);

  const cursorMonthIndex = cursorYear * 12 + cursorMonth;
  const atMaxFutureMonth = cursorMonthIndex >= maxMonthIndex;

  const examMonthInfo = useMemo(() => {
    if (!cleanExamKey) return null;
    const [ey, em] = cleanExamKey.split('-').map(Number);
    return { year: ey, month: em - 1 };
  }, [cleanExamKey]);

  const showingExamMonth = Boolean(
    examMonthInfo && examMonthInfo.year === cursorYear && examMonthInfo.month === cursorMonth
  );

  const goPrev = () => {
    if (cursorMonth === 0) {
      setCursorYear((y) => y - 1);
      setCursorMonth(11);
    } else {
      setCursorMonth((m) => m - 1);
    }
  };

  const goNext = () => {
    if (atMaxFutureMonth) return;
    if (cursorMonth === 11) {
      setCursorYear((y) => y + 1);
      setCursorMonth(0);
    } else {
      setCursorMonth((m) => m + 1);
    }
  };

  const jumpToExam = () => {
    if (!examMonthInfo || !cleanExamKey) return;
    setCursorYear(examMonthInfo.year);
    setCursorMonth(examMonthInfo.month);
    setSelectedKey(cleanExamKey);
    onSelectDate?.(cleanExamKey);
  };

  const cells = useMemo(() => {
    const firstDay = new Date(cursorYear, cursorMonth, 1).getDay();
    const daysInMonth = new Date(cursorYear, cursorMonth + 1, 0).getDate();
    const out: Array<{ key: string | null; day: number | null; future: boolean }> = [];
    for (let i = 0; i < firstDay; i++) out.push({ key: null, day: null, future: false });
    for (let d = 1; d <= daysInMonth; d++) {
      const key = `${cursorYear}-${String(cursorMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      out.push({ key, day: d, future: key > todayKey });
    }
    return out;
  }, [cursorYear, cursorMonth, todayKey]);

  const selectedData = byDate.get(selectedKey);
  const selectedIsExam = Boolean(cleanExamKey && selectedKey === cleanExamKey);
  const selectedIsFuture = selectedKey > todayKey;

  const daysUntilSelected = useMemo(() => {
    if (!selectedIsFuture) return 0;
    const ms = Date.parse(`${selectedKey}T23:59:59`) - Date.now();
    return Math.max(1, Math.ceil(ms / 86_400_000));
  }, [selectedKey, selectedIsFuture]);

  const handleSelect = (key: string) => {
    setSelectedKey(key);
    onSelectDate?.(key);
  };

  return (
    <div className="select-none">
      {/* Compact editorial month header */}
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-display text-[13px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
            {MONTH_NAMES[cursorMonth].slice(0, compact ? 3 : 9)} {cursorYear}
          </span>
          {cleanExamKey && !showingExamMonth && (
            <button
              type="button"
              onClick={jumpToExam}
              className="inline-flex shrink-0 items-center gap-1 text-[10.5px] font-medium text-[var(--accent-text)] hover:underline"
            >
              <Flag className="h-2.5 w-2.5" />
              Exam
            </button>
          )}
        </div>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous month"
            className="inline-flex h-6.5 w-6.5 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)]"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={goNext}
            disabled={atMaxFutureMonth}
            aria-label="Next month"
            className="inline-flex h-6.5 w-6.5 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-25 disabled:hover:bg-transparent"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Subtle weekday initials */}
      <div className="mb-1 grid grid-cols-7 text-center">
        {WEEKDAYS.map((wd) => (
          <div
            key={wd}
            className="text-[10px] font-medium tracking-wide text-[var(--text-muted)]"
          >
            {compact ? wd.slice(0, 1) : wd.slice(0, 2)}
          </div>
        ))}
      </div>

      {/* Frameless circular numeral grid */}
      <div className="grid grid-cols-7 gap-y-0.5" role="grid" aria-label="Study activity calendar">
        {cells.map((cell, idx) => {
          if (!cell.key || cell.day === null) {
            return <div key={`empty-${idx}`} className={compact ? 'h-7' : 'h-8.5'} />;
          }
          const info = byDate.get(cell.key);
          const isToday = cell.key === todayKey;
          const isSelected = cell.key === selectedKey;
          const isExamDay = Boolean(cleanExamKey && cell.key === cleanExamKey);
          const practiced = Boolean(info && info.totalQ > 0);
          const heavy = Boolean(info && info.totalQ >= 25);

          return (
            <div key={cell.key} className="flex items-center justify-center">
              <button
                type="button"
                onClick={() => handleSelect(cell.key!)}
                aria-label={`${cell.key}${isExamDay ? ', exam day' : ''}${info ? `, ${info.count} session${info.count > 1 ? 's' : ''}, ${info.totalQ} questions` : cell.future ? ', upcoming' : ', no study activity'}`}
                aria-pressed={isSelected}
                className={`relative flex ${compact ? 'h-7 w-7 text-[11.5px]' : 'h-8.5 w-8.5 text-[12.5px]'} items-center justify-center rounded-full tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--text-primary)] ${
                  isExamDay
                    ? 'bg-[var(--accent)] text-[var(--on-accent)] font-semibold shadow-[0_0_0_2px_var(--accent-soft)]'
                    : heavy
                    ? 'bg-[var(--state-mastered)] text-[#07110C] font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]'
                    : practiced
                    ? 'bg-[var(--state-mastered-soft)] text-[var(--state-mastered)] font-semibold'
                    : isToday
                    ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)] font-semibold'
                    : cell.future
                    ? 'text-[var(--text-muted)] opacity-65'
                    : 'text-[var(--text-secondary)]'
                } ${
                  isSelected && !isToday && !heavy && !isExamDay
                    ? 'ring-1 ring-[var(--border-strong)] text-[var(--text-primary)] opacity-100'
                    : ''
                } ${
                  !heavy && !isToday && !isExamDay
                    ? 'hover:bg-[var(--bg-hover)]/65 hover:text-[var(--text-primary)] hover:opacity-100'
                    : ''
                }`}
              >
                {cell.day}
                {practiced && !heavy && !isExamDay && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0.5 h-1 w-1 rounded-full bg-[var(--state-mastered)]"
                  />
                )}
              </button>
            </div>
          );
        })}
      </div>

      {/* Minimal hairline summary row */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--glass-line)] pt-2 text-[11px] text-[var(--text-muted)]">
        <span className="font-mono tabular-nums text-[var(--text-secondary)]">{selectedKey}</span>
        {selectedIsExam ? (
          <span className="inline-flex items-center gap-1 font-medium text-[var(--accent-text)] tabular-nums">
            <Flag className="h-3 w-3" />
            {selectedIsFuture ? `Exam day · in ${daysUntilSelected}d` : 'Exam day'}
          </span>
        ) : selectedData ? (
          <span className="tabular-nums text-[var(--text-secondary)]">
            {selectedData.totalQ} Q ·{' '}
            {selectedData.totalQ > 0 ? Math.round((selectedData.correctQ / selectedData.totalQ) * 100) : 0}% ·{' '}
            {formatDuration(selectedData.durationMs)}
          </span>
        ) : selectedIsFuture ? (
          <span className="tabular-nums">In {daysUntilSelected}d</span>
        ) : (
          <span>Rest day</span>
        )}
      </div>
    </div>
  );
}
