import React, { useLayoutEffect, useRef, useState } from 'react';

export interface LiquidSegmentedOption<T extends string | number> {
  value: T;
  label: React.ReactNode;
  hint?: React.ReactNode;
  disabled?: boolean;
  ariaLabel?: string;
}

interface LiquidSegmentedProps<T extends string | number> {
  options: LiquidSegmentedOption<T>[];
  value: T | null;
  onChange: (value: T) => void;
  ariaLabel?: string;
  size?: 'xs' | 'sm' | 'md';
  fullWidth?: boolean;
  equalWidth?: boolean;
  circular?: boolean;
  tone?: 'neutral' | 'accent' | 'learning';
  disabled?: boolean;
  className?: string;
}

/**
 * iOS Liquid Glass pill track with a smoothly sliding reflective glass bead thumb.
 * Measures the active option so the capsule/circle thumb glides cleanly across any label width.
 */
export function LiquidSegmented<T extends string | number>({
  options,
  value,
  onChange,
  ariaLabel,
  size = 'sm',
  fullWidth = false,
  equalWidth = false,
  circular = false,
  tone = 'neutral',
  disabled = false,
  className = '',
}: LiquidSegmentedProps<T>) {
  const containerRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [thumb, setThumb] = useState<{ left: number; width: number; top: number; height: number } | null>(null);
  const [ready, setReady] = useState(false);

  const activeIndex = options.findIndex((o) => o.value === value);

  useLayoutEffect(() => {
    const measure = () => {
      const btn = activeIndex >= 0 ? btnRefs.current[activeIndex] : null;
      if (!btn || !containerRef.current) {
        setThumb(null);
        return;
      }
      setThumb({
        left: btn.offsetLeft,
        width: btn.offsetWidth,
        top: btn.offsetTop,
        height: btn.offsetHeight,
      });
    };

    measure();
    const raf = requestAnimationFrame(() => {
      measure();
      setReady(true);
    });

    const node = containerRef.current;
    if (!node || typeof ResizeObserver === 'undefined') {
      return () => cancelAnimationFrame(raf);
    }
    const ro = new ResizeObserver(measure);
    ro.observe(node);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, [activeIndex, options.length, size, fullWidth, equalWidth, circular]);

  const sizeClasses =
    size === 'xs'
      ? circular
        ? 'h-6 min-w-6 px-2 text-[10.5px]'
        : 'h-6 px-2.5 text-[10.5px]'
      : size === 'md'
      ? circular
        ? 'h-9 min-w-9 px-3 text-xs'
        : 'h-9 px-3.5 text-xs'
      : circular
      ? 'h-8 min-w-8 px-2.5 text-xs'
      : 'h-8 px-3 text-xs';

  const thumbToneClass =
    tone === 'accent'
      ? 'liquid-thumb-accent'
      : tone === 'learning'
      ? 'liquid-thumb-learning'
      : 'liquid-thumb';

  return (
    <div
      ref={containerRef}
      role="group"
      aria-label={ariaLabel}
      className={`liquid-track relative items-center gap-0.5 p-1 ${
        fullWidth ? 'grid w-full' : equalWidth ? 'inline-grid' : 'inline-flex'
      } ${disabled ? 'opacity-50' : ''} ${className}`}
      style={
        fullWidth || equalWidth
          ? { gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))` }
          : undefined
      }
    >
      {thumb && (
        <span
          aria-hidden="true"
          className={`${thumbToneClass} pointer-events-none absolute top-0 left-0 rounded-full ${
            ready
              ? 'transition-[transform,width,height,background-color,border-color] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]'
              : ''
          }`}
          style={{
            width: `${thumb.width}px`,
            height: `${thumb.height}px`,
            transform: `translate3d(${thumb.left}px, ${thumb.top}px, 0)`,
          }}
        />
      )}

      {options.map((opt, idx) => {
        const active = opt.value === value;
        const isDisabled = disabled || opt.disabled;
        return (
          <button
            key={String(opt.value)}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            disabled={isDisabled}
            aria-pressed={active}
            aria-label={opt.ariaLabel}
            onClick={() => onChange(opt.value)}
            className={`relative z-10 inline-flex items-center justify-center rounded-full whitespace-nowrap transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60 ${
              opt.hint ? 'flex-col py-1.5 px-2.5 leading-tight' : sizeClasses
            } ${
              active
                ? 'font-semibold text-[var(--text-primary)]'
                : 'font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            } ${isDisabled ? 'cursor-not-allowed' : 'cursor-pointer'}`}
          >
            {opt.hint ? (
              <>
                <span className="text-xs leading-tight">{opt.label}</span>
                <span className="text-[10px] font-normal opacity-75 leading-tight mt-0.5">
                  {opt.hint}
                </span>
              </>
            ) : (
              opt.label
            )}
          </button>
        );
      })}
    </div>
  );
}

interface LiquidSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel: string;
  size?: 'sm' | 'md';
  disabled?: boolean;
  className?: string;
}

/**
 * iOS Liquid Glass binary On/Off toggle switch.
 * Features a pearl glass circular bead that slides smoothly and elongates subtly on press.
 */
export function LiquidSwitch({
  checked,
  onChange,
  ariaLabel,
  size = 'md',
  disabled = false,
  className = '',
}: LiquidSwitchProps) {
  const isSm = size === 'sm';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`group liquid-switch relative inline-flex shrink-0 cursor-pointer items-center rounded-full p-[3px] transition-[background-color,border-color,box-shadow] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent ${
        isSm ? 'h-[24px] w-[42px]' : 'h-[28px] w-[50px]'
      } ${checked ? 'liquid-switch-on' : 'liquid-switch-off'} ${
        disabled ? 'cursor-not-allowed opacity-50' : ''
      } ${className}`}
    >
      <span
        aria-hidden="true"
        className={`liquid-switch-knob pointer-events-none block rounded-full transition-[transform,width,box-shadow] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
          isSm
            ? `h-[18px] w-[18px] group-active:w-[22px] ${
                checked
                  ? 'translate-x-[18px] group-active:translate-x-[14px]'
                  : 'translate-x-0'
              }`
            : `h-[22px] w-[22px] group-active:w-[27px] ${
                checked
                  ? 'translate-x-[22px] group-active:translate-x-[17px]'
                  : 'translate-x-0'
              }`
        }`}
      />
    </button>
  );
}

interface LiquidSliderProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  ariaLabel: string;
  formatValue?: (value: number) => string;
  showTicks?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * Pill-shaped iOS Liquid Glass track slider with a filled jewel rail and reflective circular pearl bead.
 * Shares the exact optical anatomy of LiquidSwitch so toggles and sliders match as one instrument family.
 */
export function LiquidSlider({
  value,
  min,
  max,
  step = 1,
  onChange,
  ariaLabel,
  formatValue,
  showTicks = false,
  disabled = false,
  className = '',
}: LiquidSliderProps) {
  const [dragging, setDragging] = useState(false);
  const clamped = Math.min(max, Math.max(min, value));
  const span = Math.max(1e-6, max - min);
  const pct = ((clamped - min) / span) * 100;
  const tickCount = showTicks ? Math.round(span / step) + 1 : 0;

  return (
    <div className={`inline-flex shrink-0 items-center gap-3 ${className}`}>
      <div
        className={`liquid-track group relative h-[28px] w-[164px] shrink-0 overflow-hidden p-[3px] sm:w-[190px] ${
          disabled ? 'opacity-50' : ''
        }`}
      >
        {/* Inner capsule rail that houses the jewel fill and sliding bead cleanly */}
        <div className="relative h-full w-full rounded-full">
          {/* Active jewel progress fill wrapping smoothly around the sliding bead */}
          <div
            aria-hidden="true"
            className={`liquid-slider-fill pointer-events-none absolute inset-y-0 left-0 rounded-full border-0 ${
              pct <= 0.1 ? 'opacity-0' : 'opacity-100'
            } ${
              dragging
                ? 'transition-opacity duration-150'
                : 'transition-[width,opacity] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)]'
            }`}
            style={{
              width: `calc(${pct}% + ${((100 - pct) / 100) * 22}px)`,
            }}
          />

          {/* Subtle discrete detent dots when requested (e.g. Passes to master 1–5) */}
          {tickCount >= 2 && tickCount <= 8 && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 flex items-center justify-between px-[9px]"
            >
              {Array.from({ length: tickCount }).map((_, idx) => {
                const tickVal = min + idx * step;
                const passed = tickVal <= clamped;
                return (
                  <span
                    key={idx}
                    className={`h-1 w-1 rounded-full transition-opacity ${
                      passed ? 'bg-white/35' : 'bg-[var(--text-muted)]/35'
                    }`}
                  />
                );
              })}
            </div>
          )}

          {/* Accessible native range input overlaid across the entire pill track */}
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={clamped}
            disabled={disabled}
            aria-label={ariaLabel}
            onChange={(e) => onChange(Number(e.target.value))}
            onPointerDown={() => setDragging(true)}
            onPointerUp={() => setDragging(false)}
            onPointerCancel={() => setDragging(false)}
            onBlur={() => setDragging(false)}
            className={`liquid-slider-input absolute -inset-[3px] z-20 m-0 h-[calc(100%+6px)] w-[calc(100%+6px)] appearance-none bg-transparent opacity-0 ${
              disabled ? 'cursor-not-allowed' : dragging ? 'cursor-grabbing' : 'cursor-pointer'
            }`}
          />

          {/* Reflective sliding pearl glass bead */}
          <span
            aria-hidden="true"
            className={`liquid-switch-knob pointer-events-none absolute top-0 z-10 block h-[22px] rounded-full ${
              dragging
                ? 'w-[27px] scale-[1.03]'
                : 'w-[22px] group-hover:scale-[1.03] transition-[left,width,transform,box-shadow] duration-200 ease-[cubic-bezier(0.32,0.72,0,1)]'
            }`}
            style={{
              left: dragging
                ? `calc(${pct}% - ${(pct / 100) * 27}px)`
                : `calc(${pct}% - ${(pct / 100) * 22}px)`,
            }}
          />
        </div>
      </div>

      <span className="min-w-[66px] text-right font-mono text-xs font-semibold tabular-nums text-[var(--text-primary)]">
        {formatValue ? formatValue(clamped) : String(clamped)}
      </span>
    </div>
  );
}
