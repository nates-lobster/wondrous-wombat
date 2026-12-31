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

/**
 * Clean, frameless typographic activity calendar — bare numerals on the canvas,
 * restrained circular markers only for practiced/today/selected dates.
 */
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
      {/* Clean editorial month header */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="font-display text-[13.5px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
          {MONTH_NAMES[cursorMonth]} {cursorYear}
        </span>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={goPrev}
            aria-label="Previous month"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)]"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={goNext}
            disabled={isCurrentOrFutureMonth}
            aria-label="Next month"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-secondary)] transition-colors hover:bg-[var(--bg-hover)]/70 hover:text-[var(--text-primary)] disabled:cursor-not-allowed disabled:opacity-25 disabled:hover:bg-transparent"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Subtle weekday initials */}
      <div className="mb-1.5 grid grid-cols-7 text-center">
        {WEEKDAYS.map((wd) => (
          <div
            key={wd}
            className="text-[10.5px] font-medium tracking-wide text-[var(--text-muted)]"
          >
            {compact ? wd.slice(0, 1) : wd.slice(0, 2)}
          </div>
        ))}
      </div>

      {/* Frameless circular numeral grid */}
      <div className="grid grid-cols-7 gap-y-1" role="grid" aria-label="Study activity calendar">
        {cells.map((cell, idx) => {
          if (!cell.key || cell.day === null) {
            return <div key={`empty-${idx}`} className={compact ? 'h-8' : 'h-9'} />;
          }
          const info = byDate.get(cell.key);
          const isToday = cell.key === todayKey;
          const isSelected = cell.key === selectedKey;
          const practiced = Boolean(info && info.totalQ > 0);
          const heavy = Boolean(info && info.totalQ >= 25);

          return (
            <div key={cell.key} className="flex items-center justify-center">
              <button
                type="button"
                disabled={cell.future}
                onClick={() => handleSelect(cell.key!)}
                aria-label={`${cell.key}${info ? `, ${info.count} session${info.count > 1 ? 's' : ''}, ${info.totalQ} questions` : ', no study activity'}`}
                aria-pressed={isSelected}
                className={`relative flex ${compact ? 'h-7.5 w-7.5 text-[12px]' : 'h-8.5 w-8.5 text-[12.5px]'} items-center justify-center rounded-full tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--text-primary)] ${
                  heavy
                    ? 'bg-[var(--state-mastered)] text-[#07110C] font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.3)]'
                    : practiced
                    ? 'bg-[var(--state-mastered-soft)] text-[var(--state-mastered)] font-semibold'
                    : isToday
                    ? 'bg-[var(--text-primary)] text-[var(--bg-canvas)] font-semibold'
                    : 'text-[var(--text-secondary)]'
                } ${
                  isSelected && !isToday && !heavy
                    ? 'ring-1 ring-[var(--border-strong)] text-[var(--text-primary)]'
                    : ''
                } ${
                  cell.future
                    ? 'cursor-not-allowed text-[var(--text-muted)] opacity-35'
                    : !heavy && !isToday
                    ? 'hover:bg-[var(--bg-hover)]/65 hover:text-[var(--text-primary)]'
                    : ''
                }`}
              >
                {cell.day}
                {practiced && !heavy && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-1 h-1 w-1 rounded-full bg-[var(--state-mastered)]"
                  />
                )}
              </button>
            </div>
          );
        })}
      </div>

      {/* Minimal hairline summary row */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--glass-line)] pt-2.5 text-[11.5px] text-[var(--text-muted)]">
        <span className="font-mono tabular-nums text-[var(--text-secondary)]">{selectedKey}</span>
        {selectedData ? (
          <span className="tabular-nums text-[var(--text-secondary)]">
            {selectedData.totalQ} Q ·{' '}
            {selectedData.totalQ > 0 ? Math.round((selectedData.correctQ / selectedData.totalQ) * 100) : 0}% ·{' '}
            {formatDuration(selectedData.durationMs)}
          </span>
        ) : (
          <span>Rest day</span>
        )}
      </div>
    </div>
  );
}
