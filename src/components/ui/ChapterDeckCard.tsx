import React from 'react';

export interface RingSegment {
  key: string;
  value: number;
  colorVar: string;
}

interface RingProgressProps {
  size?: number;
  strokeWidth?: number;
  total: number;
  segments: RingSegment[];
  centerValue: string;
  centerLabel?: string;
  ariaLabel?: string;
  className?: string;
}

/**
 * Clean multi-segment SVG ring progress indicator matching Osmosis's flat tactile aesthetic.
 */
export function RingProgress({
  size = 86,
  strokeWidth = 7,
  total,
  segments,
  centerValue,
  centerLabel,
  ariaLabel,
  className = '',
}: RingProgressProps) {
  const safeTotal = Math.max(0, total);
  const r = (size - strokeWidth) / 2;
  const center = size / 2;
  const circ = 2 * Math.PI * r;

  let offset = 0;
  const arcs =
    safeTotal > 0
      ? segments
          .filter((seg) => seg.value > 0)
          .map((seg) => {
            const len = Math.min(circ - offset, (seg.value / safeTotal) * circ);
            const arc = { ...seg, len, offset };
            offset += len;
            return arc;
          })
      : [];

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 ${className}`}
      style={{ width: size, height: size }}
      role="img"
      aria-label={ariaLabel || `${centerValue}${centerLabel ? ` ${centerLabel}` : ''}`}
    >
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="h-full w-full -rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={center}
          cy={center}
          r={r}
          fill="none"
          stroke="var(--border-hairline)"
          strokeWidth={strokeWidth}
        />
        {arcs.map((arc) => (
          <circle
            key={arc.key}
            cx={center}
            cy={center}
            r={r}
            fill="none"
            stroke={arc.colorVar}
            strokeWidth={strokeWidth}
            strokeDasharray={`${arc.len} ${Math.max(0, circ - arc.len)}`}
            strokeDashoffset={-arc.offset}
            strokeLinecap="butt"
          />
        ))}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center leading-none">
        <span
          className={`font-display font-semibold tracking-[-0.03em] tabular-nums text-[var(--text-primary)] ${
            size >= 80 ? 'text-[19px]' : size >= 60 ? 'text-[15px]' : 'text-[12px]'
          }`}
        >
          {centerValue}
        </span>
        {centerLabel && (
          <span
            className={`mt-1 text-[var(--text-muted)] ${
              size >= 80 ? 'text-[10px]' : 'text-[9px]'
            }`}
          >
            {centerLabel}
          </span>
        )}
      </div>
    </div>
  );
}

interface ChapterDeckCardProps {
  title: string;
  stackCount: number;
  total: number;
  segments: RingSegment[];
  percent: number;
  ringLabel?: string;
  metaLine?: string;
  footerText: string;
  dimmed?: boolean;
  onClick: () => void;
  ariaLabel?: string;
}

/**
 * Tactile stacked chapter deck card modeled after Key-Point Cards,
 * featuring the chapter title, a centered ring progress bar, and quiet footer stats.
 */
export function ChapterDeckCard({
  title,
  stackCount,
  total,
  segments,
  percent,
  ringLabel = 'mastered',
  metaLine,
  footerText,
  dimmed = false,
  onClick,
  ariaLabel,
}: ChapterDeckCardProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel || `Open ${title} (${percent}% ${ringLabel})`}
      className={`group relative block w-full pt-2 pr-2 pb-2 text-center outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)] ${
        dimmed ? 'opacity-60 hover:opacity-85 transition-opacity' : ''
      }`}
    >
      {/* Stacked physical cards underneath */}
      {stackCount > 1 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-1.5 bottom-0.5 top-3.5 translate-x-1.5 border border-[var(--border-base)] bg-[var(--bg-elevated)] transition-transform duration-150 group-hover:translate-x-2.5 group-hover:translate-y-0.5"
        />
      )}
      {stackCount > 2 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0.5 bottom-1 top-2.5 translate-x-1 border border-[var(--border-strong)] bg-[var(--bg-surface)] transition-transform duration-150 group-hover:translate-x-1.5"
        />
      )}

      {/* Top deck face */}
      <div className="glass-interactive relative flex min-h-[218px] flex-col items-center justify-between gap-3 p-4 transition-transform duration-150 group-hover:-translate-y-0.5">
        <div className="w-full min-w-0">
          {metaLine && (
            <div className="truncate text-[11px] text-[var(--text-muted)] tabular-nums">
              {metaLine}
            </div>
          )}
          <h4 className="font-display mt-1 line-clamp-2 text-[15px] font-semibold leading-snug tracking-[-0.015em] text-[var(--text-primary)] transition-colors group-hover:text-[var(--accent-text)]">
            {title}
          </h4>
        </div>

        <RingProgress
          size={86}
          strokeWidth={7}
          total={total}
          segments={segments}
          centerValue={`${percent}%`}
          centerLabel={ringLabel}
          ariaLabel={`${title}: ${percent}% ${ringLabel}`}
        />

        <div className="w-full truncate border-t border-[var(--glass-line)] pt-2.5 text-[11.5px] text-[var(--text-secondary)] tabular-nums">
          {footerText}
        </div>
      </div>
    </button>
  );
}
