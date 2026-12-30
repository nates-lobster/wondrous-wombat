import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { StudySession } from '../../core/types';
import { formatDuration, localDateKey } from '../../core/engine';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

interface CalendarWidgetProps {
  sessions: StudySession[];
  compact?: boolean;
  onSelectDate?: (dateKey: string) => void;
}

export function CalendarWidget({ sessions, compact = false, onSelectDate }: CalendarWidgetProps) {
  const now = new Date();
  const todayKey = localDateKey(now);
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

  const isCurrentOrFutureMonth =
    cursorYear > now.getFullYear() ||
    (cursorYear === now.getFullYear() && cursorMonth >= now.getMonth());

  const goPrev = () => {
    if (cursorMonth === 0) {
      setCursorYear((y) => y - 1);
      setCursorMonth(11);
    } else {
      setCursorMonth((m) => m - 1);
    }
  };

  const goNext = () => {
    if (isCurrentOrFutureMonth) return;
    if (cursorMonth === 11) {
      setCursorYear((y) => y + 1);
      setCursorMonth(0);
    } else {
      setCursorMonth((m) => m + 1);
    }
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

  const handleSelect = (key: string) => {
    setSelectedKey(key);
    onSelectDate?.(key);
  };

  return (
    <div className="select-none">
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-[var(--text-primary)]">
          {MONTH_NAMES[cursorMonth]} {cursorYear}
        </span>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous month"
            className="btn-glass inline-flex h-8 w-8 items-center justify-center text-[var(--text-primary)]"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={goNext}
            disabled={isCurrentOrFutureMonth}
            aria-label="Next month"
            className="btn-glass inline-flex h-8 w-8 items-center justify-center text-[var(--text-primary)] disabled:opacity-35"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="mb-1.5 grid grid-cols-7 gap-1 text-center">
        {WEEKDAYS.map((wd) => (
          <div key={wd} className="text-[11px] font-medium text-[var(--text-secondary)]">
            {compact ? wd.slice(0, 2) : wd}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1" role="grid" aria-label="Study activity calendar">
        {cells.map((cell, idx) => {
          if (!cell.key || cell.day === null) {
            return <div key={`empty-${idx}`} className={compact ? 'h-7' : 'h-10'} />;
          }
          const info = byDate.get(cell.key);
          const isToday = cell.key === todayKey;
          const isSelected = cell.key === selectedKey;
          const practiced = Boolean(info && info.totalQ > 0);
          const heavy = Boolean(info && info.totalQ >= 25);

          return (
            <button
              key={cell.key}
              type="button"
              disabled={cell.future}
              onClick={() => handleSelect(cell.key!)}
              aria-label={`${cell.key}${info ? `, ${info.count} session${info.count > 1 ? 's' : ''}, ${info.totalQ} questions` : ', no study activity'}`}
              aria-pressed={isSelected}
              className={`relative flex ${compact ? 'h-8 text-[11.5px]' : 'h-10 text-xs'} items-center justify-center border tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
                heavy
                  ? 'border-[var(--state-mastered)]/60 bg-[var(--state-mastered)] text-[#07080a] font-semibold'
                  : practiced
                  ? 'border-[var(--state-mastered)]/40 bg-[var(--state-mastered-soft)] text-[var(--state-mastered)] font-medium'
                  : isToday
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)] font-semibold'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-elevated)]/80 text-[var(--text-secondary)]'
              } ${isSelected && !isToday ? 'ring-1 ring-[var(--text-primary)]/70' : ''} ${
                cell.future ? 'cursor-not-allowed opacity-35' : 'hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]'
              }`}
            >
              {cell.day}
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--glass-line)] pt-2.5 text-xs text-[var(--text-muted)]">
        <span className="font-mono tabular-nums text-[var(--text-secondary)]">{selectedKey}</span>
        {selectedData ? (
          <span className="tabular-nums text-[var(--text-secondary)]">
            {selectedData.count} session{selectedData.count > 1 ? 's' : ''} · {selectedData.totalQ} Q ·{' '}
            {selectedData.totalQ > 0 ? Math.round((selectedData.correctQ / selectedData.totalQ) * 100) : 0}% ·{' '}
            {formatDuration(selectedData.durationMs)}
          </span>
        ) : (
          <span>No sessions logged</span>
        )}
      </div>
    </div>
  );
}
