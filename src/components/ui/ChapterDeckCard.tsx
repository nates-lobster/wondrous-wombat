import React, { useId, useRef } from 'react';
import { hapticHold } from '../../core/haptics';

export interface RingSegment {
  key: string;
  value: number;
  colorVar: string;
  textColorVar?: string;
  label?: string;
  title?: string;
  onClick?: () => void;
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
 * Clean multi-segment SVG ring progress indicator matching Osmosis's reflective glass aesthetic.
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
            strokeLinecap="round"
          />
        ))}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center leading-none">
        <span
          className={`font-display font-semibold tracking-[-0.03em] tabular-nums text-[var(--text-primary)] ${
            size >= 100
              ? 'text-[24px]'
              : size >= 80
              ? 'text-[19px]'
              : size >= 60
              ? 'text-[15px]'
              : 'text-[12px]'
          }`}
        >
          {centerValue}
        </span>
        {centerLabel && (
          <span
            className={`mt-1 text-[var(--text-muted)] ${
              size >= 100 ? 'text-[11px]' : size >= 80 ? 'text-[10px]' : 'text-[9px]'
            }`}
          >
            {centerLabel}
          </span>
        )}
      </div>
    </div>
  );
}

interface MultiArcProgressProps {
  size?: number;
  outerStroke?: number;
  innerStroke?: number;
  streakStroke?: number;
  outerTotal: number;
  outerSegments: RingSegment[];
  innerProgress?: {
    value: number;
    total: number;
    colorVar: string;
    textColorVar?: string;
    label?: string;
  } | null;
  streakProgress?: {
    current: number;
    target: number;
    colorVar: string;
    textColorVar?: string;
    onClick?: () => void;
  } | null;
  centerValue: string;
  centerLabel?: string;
  ariaLabel?: string;
  className?: string;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeSweepArc(cx: number, cy: number, r: number, startDeg: number, sweepDeg: number) {
  const start = polarToCartesian(cx, cy, r, startDeg);
  const end = polarToCartesian(cx, cy, r, startDeg + sweepDeg);
  const largeArcFlag = sweepDeg > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 ${largeArcFlag} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

/**
 * Multi-layered bright 3D concentric open-bottom horseshoe arc gauge:
 * - Outer arc: cleanly layered opaque rounded tubes (no gaps, no transparent butt bleed) with inline counts
 * - Middle arc (optional): daily exam-goal progress
 * - Innermost arc (optional): streak milestone (7d -> 14d -> 30d)
 */
export function MultiArcProgress({
  size = 248,
  outerStroke = 20,
  innerStroke = 16,
  streakStroke = 14,
  outerTotal,
  outerSegments,
  innerProgress = null,
  streakProgress = null,
  centerValue,
  centerLabel,
  ariaLabel,
  className = '',
}: MultiArcProgressProps) {
  const uid = useId().replace(/:/g, '');
  const outerPathId = `arc-outer-${uid}`;
  const innerPathId = `arc-inner-${uid}`;
  const streakPathId = `arc-streak-${uid}`;
  const depthFilterId = `arc-depth-${uid}`;
  const tubeSheenId = `arc-sheen-${uid}`;

  const sweepDeg = 248;
  const startAngleDeg = 146;
  const center = size / 2;

  const rOuter = center - outerStroke / 2 - 3;
  const circOuter = 2 * Math.PI * rOuter;
  const arcOuterLen = circOuter * (sweepDeg / 360);

  const safeOuterTotal = Math.max(0, outerTotal);
  let outerOffset = 0;
  const rawOuterArcs =
    safeOuterTotal > 0
      ? outerSegments
          .filter((seg) => seg.value > 0)
          .map((seg) => {
            const len = Math.min(arcOuterLen - outerOffset, (seg.value / safeOuterTotal) * arcOuterLen);
            const arc = { ...seg, len, offset: outerOffset };
            outerOffset += len;
            return arc;
          })
      : [];

  // True visible center accounting for contiguous opaque overlap from the next segment
  const outerCap = outerStroke / 2;
  let lastLabelCenter = -Infinity;
  const outerArcs = rawOuterArcs.map((arc, idx) => {
    const isLast = idx === rawOuterArcs.length - 1;
    const isFirst = idx === 0;
    const visibleStart = isFirst ? arc.offset - 2 : arc.offset - outerCap * 0.55;
    const visibleEnd = isLast ? arc.offset + arc.len + 2 : arc.offset + arc.len - outerCap * 0.55;
    const visibleSpan = Math.max(0, visibleEnd - visibleStart);
    const labelCenter = Math.max(6, Math.min(arcOuterLen - 6, (visibleStart + visibleEnd) / 2));
    const displayText = arc.label ?? String(arc.value);
    const minNeededSpan = Math.max(15, displayText.length * 6.8 + 4);
    const showLabel = visibleSpan >= minNeededSpan && labelCenter - lastLabelCenter >= 16;
    if (showLabel) lastLabelCenter = labelCenter;
    return { ...arc, labelCenter, displayText, showLabel };
  });

  const gap = 6;
  const rInner = rOuter - outerStroke / 2 - gap - innerStroke / 2;
  const circInner = 2 * Math.PI * rInner;
  const arcInnerLen = circInner * (sweepDeg / 360);
  const innerRatio =
    innerProgress && innerProgress.total > 0
      ? Math.max(0, Math.min(1, innerProgress.value / innerProgress.total))
      : 0;
  const innerFillLen = arcInnerLen * innerRatio;

  const rStreak = innerProgress
    ? rInner - innerStroke / 2 - gap - streakStroke / 2
    : rOuter - outerStroke / 2 - gap - streakStroke / 2;
  const circStreak = 2 * Math.PI * rStreak;
  const arcStreakLen = circStreak * (sweepDeg / 360);
  const streakRatio =
    streakProgress && streakProgress.target > 0
      ? Math.max(0, Math.min(1, streakProgress.current / streakProgress.target))
      : 0;
  const streakFillLen = arcStreakLen * streakRatio;

  const viewHeight = Math.round(size * 0.84);

  const innerLabel = innerProgress?.label || '';
  const innerLabelOnFill = innerFillLen >= Math.max(28, innerLabel.length * 6 + 10);
  const innerLabelOffset = innerLabelOnFill
    ? Math.max(15, Math.min(arcInnerLen - 15, innerFillLen / 2))
    : arcInnerLen * 0.5;

  const streakLabel = streakProgress ? `${streakProgress.current}/${streakProgress.target}d` : '';
  const streakLabelOnFill = streakFillLen >= Math.max(28, streakLabel.length * 6 + 10);
  const streakLabelOffset = streakLabelOnFill
    ? Math.max(15, Math.min(arcStreakLen - 15, streakFillLen / 2))
    : arcStreakLen * 0.5;

  return (
    <div
      className={`relative inline-flex items-center justify-center shrink-0 select-none ${className}`}
      style={{ width: size, height: viewHeight }}
      role="img"
      aria-label={ariaLabel || `${centerValue}${centerLabel ? ` ${centerLabel}` : ''}`}
    >
      <svg
        viewBox={`0 0 ${size} ${viewHeight}`}
        className="h-full w-full overflow-visible"
        aria-hidden="true"
      >
        <defs>
          <path id={outerPathId} d={describeSweepArc(center, center, rOuter, startAngleDeg, sweepDeg)} />
          {innerProgress && (
            <path id={innerPathId} d={describeSweepArc(center, center, rInner, startAngleDeg, sweepDeg)} />
          )}
          {streakProgress && (
            <path id={streakPathId} d={describeSweepArc(center, center, rStreak, startAngleDeg, sweepDeg)} />
          )}
          {/* Sculptural 3D drop shadow per layered tube */}
          <filter id={depthFilterId} x="-18%" y="-18%" width="136%" height="142%">
            <feDropShadow dx="0" dy="1.8" stdDeviation="2.1" floodColor="#000000" floodOpacity="0.4" />
          </filter>
          {/* Bright top-lit specular sheen gradient */}
          <linearGradient id={tubeSheenId} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={viewHeight}>
            <stop offset="0%" stopColor="rgba(255,255,255,0.42)" />
            <stop offset="38%" stopColor="rgba(255,255,255,0.16)" />
            <stop offset="76%" stopColor="rgba(255,255,255,0.03)" />
            <stop offset="100%" stopColor="rgba(0,0,0,0.06)" />
          </linearGradient>
        </defs>

        {/* Outer recessed groove + sequentially layered opaque 3D tubes */}
        <g transform={`rotate(${startAngleDeg} ${center} ${center})`}>
          <circle
            cx={center}
            cy={center}
            r={rOuter}
            fill="none"
            stroke="var(--border-hairline)"
            strokeWidth={outerStroke}
            strokeDasharray={`${arcOuterLen} ${circOuter}`}
            strokeLinecap="round"
          />
          <circle
            cx={center}
            cy={center}
            r={rOuter}
            fill="none"
            stroke="rgba(0,0,0,0.14)"
            strokeWidth={outerStroke - 3}
            strokeDasharray={`${arcOuterLen} ${circOuter}`}
            strokeLinecap="round"
          />
          {/* Each segment is composited as one opaque 3D tube layer on top of the previous one */}
          {outerArcs.map((arc) => (
            <g key={arc.key} filter={`url(#${depthFilterId})`}>
              <circle
                cx={center}
                cy={center}
                r={rOuter}
                fill="none"
                stroke={arc.colorVar}
                strokeWidth={outerStroke}
                strokeDasharray={`${arc.len} ${circOuter}`}
                strokeDashoffset={-arc.offset}
                strokeLinecap="round"
                onClick={arc.onClick}
                style={{ filter: 'brightness(1.16) saturate(1.18)' }}
                className={`transition-[stroke-dasharray,stroke-dashoffset] duration-500 ease-out ${
                  arc.onClick ? 'cursor-pointer hover:opacity-95' : ''
                }`}
              >
                {arc.title && <title>{arc.title}</title>}
              </circle>
              <circle
                cx={center}
                cy={center}
                r={rOuter}
                fill="none"
                stroke="rgba(255,255,255,0.2)"
                strokeWidth={outerStroke * 0.34}
                strokeDasharray={`${arc.len} ${circOuter}`}
                strokeDashoffset={-arc.offset}
                strokeLinecap="round"
                className="pointer-events-none"
              />
              <circle
                cx={center}
                cy={center}
                r={rOuter}
                fill="none"
                stroke={`url(#${tubeSheenId})`}
                strokeWidth={outerStroke}
                strokeDasharray={`${arc.len} ${circOuter}`}
                strokeDashoffset={-arc.offset}
                strokeLinecap="round"
                className="pointer-events-none"
              />
            </g>
          ))}
        </g>

        {/* Outer inline counts directly on the colored bands */}
        {outerArcs.map(
          (arc) =>
            arc.showLabel && (
              <text
                key={`${arc.key}-label`}
                onClick={arc.onClick}
                className={`font-mono text-[10.5px] font-bold tracking-tight ${
                  arc.onClick ? 'cursor-pointer' : 'pointer-events-none'
                }`}
                fill={arc.textColorVar || 'var(--on-accent)'}
              >
                <textPath
                  href={`#${outerPathId}`}
                  startOffset={arc.labelCenter}
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  {arc.displayText}
                </textPath>
              </text>
            )
        )}

        {/* Middle recessed channel + bright 3D daily goal ring */}
        {innerProgress && (
          <>
            <g transform={`rotate(${startAngleDeg} ${center} ${center})`}>
              <circle
                cx={center}
                cy={center}
                r={rInner}
                fill="none"
                stroke="var(--border-hairline)"
                strokeWidth={innerStroke}
                strokeDasharray={`${arcInnerLen} ${circInner}`}
                strokeLinecap="round"
              />
              <circle
                cx={center}
                cy={center}
                r={rInner}
                fill="none"
                stroke="rgba(0,0,0,0.14)"
                strokeWidth={innerStroke - 3}
                strokeDasharray={`${arcInnerLen} ${circInner}`}
                strokeLinecap="round"
              />
              {innerFillLen > 0.5 && (
                <g filter={`url(#${depthFilterId})`}>
                  <circle
                    cx={center}
                    cy={center}
                    r={rInner}
                    fill="none"
                    stroke={innerProgress.colorVar}
                    strokeWidth={innerStroke}
                    strokeDasharray={`${innerFillLen} ${circInner}`}
                    strokeLinecap="round"
                    style={{ filter: 'brightness(1.16) saturate(1.18)' }}
                    className="transition-[stroke-dasharray] duration-500 ease-out"
                  />
                  <circle
                    cx={center}
                    cy={center}
                    r={rInner}
                    fill="none"
                    stroke="rgba(255,255,255,0.2)"
                    strokeWidth={innerStroke * 0.34}
                    strokeDasharray={`${innerFillLen} ${circInner}`}
                    strokeLinecap="round"
                    className="pointer-events-none"
                  />
                  <circle
                    cx={center}
                    cy={center}
                    r={rInner}
                    fill="none"
                    stroke={`url(#${tubeSheenId})`}
                    strokeWidth={innerStroke}
                    strokeDasharray={`${innerFillLen} ${circInner}`}
                    strokeLinecap="round"
                    className="pointer-events-none"
                  />
                </g>
              )}
            </g>
            {innerLabel && (
              <text
                className="pointer-events-none font-mono text-[9.5px] font-bold tracking-tight"
                fill={innerLabelOnFill ? innerProgress.textColorVar || 'var(--on-accent)' : 'var(--text-secondary)'}
              >
                <textPath
                  href={`#${innerPathId}`}
                  startOffset={innerLabelOffset}
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  {innerLabel}
                </textPath>
              </text>
            )}
          </>
        )}

        {/* Innermost recessed channel + bright 3D Streak milestone ring */}
        {streakProgress && (
          <g
            onClick={streakProgress.onClick}
            className={streakProgress.onClick ? 'cursor-pointer' : ''}
          >
            <title>Open study calendar</title>
            <g transform={`rotate(${startAngleDeg} ${center} ${center})`}>
              <circle
                cx={center}
                cy={center}
                r={rStreak}
                fill="none"
                stroke="var(--border-hairline)"
                strokeWidth={streakStroke}
                strokeDasharray={`${arcStreakLen} ${circStreak}`}
                strokeLinecap="round"
              />
              <circle
                cx={center}
                cy={center}
                r={rStreak}
                fill="none"
                stroke="rgba(0,0,0,0.14)"
                strokeWidth={streakStroke - 3}
                strokeDasharray={`${arcStreakLen} ${circStreak}`}
                strokeLinecap="round"
              />
              {streakFillLen > 0.5 && (
                <g filter={`url(#${depthFilterId})`}>
                  <circle
                    cx={center}
                    cy={center}
                    r={rStreak}
                    fill="none"
                    stroke={streakProgress.colorVar}
                    strokeWidth={streakStroke}
                    strokeDasharray={`${streakFillLen} ${circStreak}`}
                    strokeLinecap="round"
                    style={{ filter: 'brightness(1.16) saturate(1.18)' }}
                    className="transition-[stroke-dasharray] duration-500 ease-out"
                  />
                  <circle
                    cx={center}
                    cy={center}
                    r={rStreak}
                    fill="none"
                    stroke="rgba(255,255,255,0.2)"
                    strokeWidth={streakStroke * 0.34}
                    strokeDasharray={`${streakFillLen} ${circStreak}`}
                    strokeLinecap="round"
                    className="pointer-events-none"
                  />
                  <circle
                    cx={center}
                    cy={center}
                    r={rStreak}
                    fill="none"
                    stroke={`url(#${tubeSheenId})`}
                    strokeWidth={streakStroke}
                    strokeDasharray={`${streakFillLen} ${circStreak}`}
                    strokeLinecap="round"
                    className="pointer-events-none"
                  />
                </g>
              )}
            </g>
            <text
              className="font-mono text-[9px] font-bold tracking-tight"
              fill={streakLabelOnFill ? streakProgress.textColorVar || 'var(--on-state-learning)' : 'var(--text-secondary)'}
            >
              <textPath
                href={`#${streakPathId}`}
                startOffset={streakLabelOffset}
                textAnchor="middle"
                dominantBaseline="central"
              >
                {streakLabel}
              </textPath>
            </text>
          </g>
        )}
      </svg>

      {/* Dead-center percentage readout anchored at exact geometric circle center */}
      <div
        className="pointer-events-none absolute inset-x-0 flex -translate-y-1/2 flex-col items-center justify-center text-center leading-none"
        style={{ top: `${center}px` }}
      >
        <span className="font-display text-[30px] font-semibold tracking-[-0.04em] tabular-nums text-[var(--text-primary)]">
          {centerValue}
        </span>
        {centerLabel && (
          <span className="mt-1 text-[11px] font-medium text-[var(--text-muted)]">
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
  selected?: boolean;
  onClick: () => void;
  onEditChapter?: () => void;
  ariaLabel?: string;
  className?: string;
}

/**
 * Clean rounded frosted stacked chapter deck card with consistent elevation across all views.
 */
export function ChapterDeckCard({
  title,
  stackCount,
  total,
  segments,
  percent,
  ringLabel = 'done',
  metaLine,
  footerText,
  dimmed = false,
  selected = false,
  onClick,
  onEditChapter,
  ariaLabel,
  className = '',
}: ChapterDeckCardProps) {
  const holdTimerRef = useRef<number | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const longPressedRef = useRef(false);

  const clearHold = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    startPosRef.current = null;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!onEditChapter) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    longPressedRef.current = false;
    clearHold();
    startPosRef.current = { x: e.clientX, y: e.clientY };
    holdTimerRef.current = window.setTimeout(() => {
      longPressedRef.current = true;
      hapticHold();
      onEditChapter();
    }, 480);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!startPosRef.current) return;
    const dx = Math.abs(e.clientX - startPosRef.current.x);
    const dy = Math.abs(e.clientY - startPosRef.current.y);
    if (dx > 10 || dy > 10) {
      clearHold();
    }
  };

  const handleClick = () => {
    if (longPressedRef.current) {
      longPressedRef.current = false;
      return;
    }
    onClick();
  };

  const handleContextMenu = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (!onEditChapter) return;
    e.preventDefault();
    clearHold();
    onEditChapter();
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={clearHold}
      onPointerLeave={clearHold}
      onPointerCancel={clearHold}
      onContextMenu={handleContextMenu}
      aria-pressed={selected}
      aria-label={ariaLabel || `Open ${title} (${percent}% ${ringLabel})`}
      title={onEditChapter ? 'Tap to open · Right-click or hold to edit' : undefined}
      className={`group relative block w-full pt-2 pr-2 pb-2 text-center outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)] rounded-2xl ${
        dimmed ? 'opacity-60 hover:opacity-85 transition-opacity' : ''
      } ${className}`}
    >
      {stackCount > 1 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-1.5 bottom-0.5 top-3.5 translate-x-1.5 rounded-2xl border border-[var(--border-base)] bg-[var(--bg-elevated)]/85 shadow-sm transition-transform duration-150 group-hover:translate-x-2"
        />
      )}
      {stackCount > 2 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0.5 bottom-1 top-2.5 translate-x-1 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/85 transition-transform duration-150 group-hover:translate-x-1.5"
        />
      )}

      <div
        className={`glass-interactive relative flex min-h-[212px] flex-col items-center justify-between gap-3 rounded-2xl p-4 transition-transform duration-150 ${
          selected
            ? 'chapter-deck-selected -translate-y-0.5'
            : 'group-hover:-translate-y-0.5'
        }`}
      >
        <div className="w-full min-w-0">
          {metaLine && (
            <div className="truncate text-[11px] text-[var(--text-muted)] tabular-nums">
              {metaLine}
            </div>
          )}
          <h4
            className={`font-display mt-1 line-clamp-2 text-[15px] font-semibold leading-snug tracking-[-0.015em] transition-colors ${
              selected
                ? 'text-[var(--accent-text)]'
                : 'text-[var(--text-primary)] group-hover:text-[var(--accent-text)]'
            }`}
          >
            {title}
          </h4>
        </div>

        <RingProgress
          size={84}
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
