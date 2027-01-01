import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { Portal, Z_MODAL } from './Portal';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'wide';
  zIndex?: number;
  children: React.ReactNode;
  footer?: React.ReactNode;
  hideCloseButton?: boolean;
  ignoreScreenshot?: boolean;
  headerRight?: React.ReactNode;
}

const SIZE_CLASSES: Record<NonNullable<ModalProps['size']>, string> = {
  sm: 'sm:max-w-md',
  md: 'sm:max-w-xl',
  lg: 'sm:max-w-2xl',
  xl: 'sm:max-w-4xl',
  wide: 'sm:max-w-6xl',
};

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Modal({
  open,
  onClose,
  title,
  description,
  size = 'md',
  zIndex = Z_MODAL,
  children,
  footer,
  hideCloseButton = false,
  ignoreScreenshot = false,
  headerRight,
}: ModalProps) {
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [closingByDrag, setClosingByDrag] = useState(false);

  const dragStateRef = useRef<{
    eligible: boolean;
    active: boolean;
    startX: number;
    startY: number;
    lastY: number;
    lastTime: number;
    vy: number;
  }>({
    eligible: false,
    active: false,
    startX: 0,
    startY: 0,
    lastY: 0,
    lastTime: 0,
    vy: 0,
  });

  useEffect(() => {
    if (!open) {
      setDragY(0);
      setDragging(false);
      setClosingByDrag(false);
      return;
    }

    lastFocusedRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const focusTimer = window.setTimeout(() => {
      const dialog = dialogRef.current;
      if (!dialog) return;
      const autoTarget = dialog.querySelector<HTMLElement>('[data-autofocus]');
      if (autoTarget) {
        autoTarget.focus();
      } else {
        const first = dialog.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        if (first) first.focus();
        else dialog.focus();
      }
    }, 0);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
        ).filter((el) => el.offsetParent !== null);
        if (!focusables.length) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || !dialogRef.current.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else if (document.activeElement === last || !dialogRef.current.contains(document.activeElement)) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown, true);
      document.body.style.overflow = prevOverflow;
      if (lastFocusedRef.current && document.body.contains(lastFocusedRef.current)) {
        lastFocusedRef.current.focus();
      }
    };
  }, [open]);

  const finishDrag = useCallback((currentY: number, vy: number) => {
    setDragging(false);
    const shouldClose = currentY > 92 || (vy > 0.45 && currentY > 34);
    if (shouldClose) {
      setClosingByDrag(true);
      setDragY(window.innerHeight || 720);
      window.setTimeout(() => {
        setClosingByDrag(false);
        setDragY(0);
        onCloseRef.current();
      }, 170);
    } else {
      setDragY(0);
    }
  }, []);

  // Touch drag-down-to-retract anywhere from header OR scrollable body at scrollTop === 0 on mobile
  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    if (!dialog) return;

    const isMobileSheet = () => window.innerWidth < 640;

    const onTouchStart = (e: TouchEvent) => {
      if (!isMobileSheet() || e.touches.length !== 1 || closingByDrag) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;

      const inChrome = Boolean(target.closest('[data-sheet-drag-zone]'));
      const inBody = bodyRef.current ? bodyRef.current.contains(target) : false;
      const atTop = bodyRef.current ? bodyRef.current.scrollTop <= 1 : true;
      const inInteractiveInput = Boolean(
        target.closest('input, textarea, select, [role="slider"]')
      );

      if (inInteractiveInput && !inChrome) {
        dragStateRef.current.eligible = false;
        return;
      }

      if (inChrome || (inBody && atTop) || !inBody) {
        const touch = e.touches[0];
        dragStateRef.current = {
          eligible: true,
          active: false,
          startX: touch.clientX,
          startY: touch.clientY,
          lastY: touch.clientY,
          lastTime: performance.now(),
          vy: 0,
        };
      } else {
        dragStateRef.current.eligible = false;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      const ds = dragStateRef.current;
      if (!ds.eligible || e.touches.length !== 1 || closingByDrag) return;

      const touch = e.touches[0];
      const dx = touch.clientX - ds.startX;
      const dy = touch.clientY - ds.startY;

      if (!ds.active) {
        const atTop = bodyRef.current ? bodyRef.current.scrollTop <= 1 : true;
        if (!atTop) {
          ds.eligible = false;
          return;
        }
        // If user scrolls down inside the body (finger moving up, dy < -6), let native scroll handle it
        if (dy < -6) {
          ds.eligible = false;
          return;
        }
        if (dy > 8 && dy > Math.abs(dx) * 1.1) {
          ds.active = true;
          setDragging(true);
        } else if (Math.abs(dx) > 16) {
          ds.eligible = false;
          return;
        } else {
          return;
        }
      }

      if (ds.active) {
        e.preventDefault();
        const now = performance.now();
        const dt = Math.max(1, now - ds.lastTime);
        ds.vy = (touch.clientY - ds.lastY) / dt;
        ds.lastY = touch.clientY;
        ds.lastTime = now;
        const clamped = Math.max(0, touch.clientY - ds.startY - 8);
        setDragY(clamped);
      }
    };

    const onTouchEnd = () => {
      const ds = dragStateRef.current;
      if (!ds.active) {
        ds.eligible = false;
        return;
      }
      const finalY = Math.max(0, ds.lastY - ds.startY - 8);
      const vy = ds.vy;
      ds.eligible = false;
      ds.active = false;
      finishDrag(finalY, vy);
    };

    dialog.addEventListener('touchstart', onTouchStart, { passive: true });
    dialog.addEventListener('touchmove', onTouchMove, { passive: false });
    dialog.addEventListener('touchend', onTouchEnd, { passive: true });
    dialog.addEventListener('touchcancel', onTouchEnd, { passive: true });
    return () => {
      dialog.removeEventListener('touchstart', onTouchStart);
      dialog.removeEventListener('touchmove', onTouchMove);
      dialog.removeEventListener('touchend', onTouchEnd);
      dialog.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [open, closingByDrag, finishDrag]);

  // Pointer drag support on top handle/header zone (for responsive mouse/pen drag)
  const pointerDragRef = useRef<{
    active: boolean;
    startY: number;
    lastY: number;
    lastTime: number;
    vy: number;
  } | null>(null);

  const handleChromePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'touch' || window.innerWidth >= 640 || closingByDrag) return;
    if (e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, a, input, select')) return;
    pointerDragRef.current = {
      active: false,
      startY: e.clientY,
      lastY: e.clientY,
      lastTime: performance.now(),
      vy: 0,
    };
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleChromePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pd = pointerDragRef.current;
    if (!pd) return;
    const dy = e.clientY - pd.startY;
    if (!pd.active) {
      if (dy > 6) {
        pd.active = true;
        setDragging(true);
      } else {
        return;
      }
    }
    const now = performance.now();
    const dt = Math.max(1, now - pd.lastTime);
    pd.vy = (e.clientY - pd.lastY) / dt;
    pd.lastY = e.clientY;
    pd.lastTime = now;
    setDragY(Math.max(0, dy - 6));
  };

  const handleChromePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const pd = pointerDragRef.current;
    pointerDragRef.current = null;
    if (!pd?.active) return;
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      // ignore
    }
    const finalY = Math.max(0, e.clientY - pd.startY - 6);
    finishDrag(finalY, pd.vy);
  };

  if (!open) return null;

  const backdropOpacity = dragY > 0 ? Math.max(0.15, 1 - dragY / 360) : 1;

  return (
    <Portal>
      <div
        className="fixed inset-0 flex items-end justify-center p-0 sm:items-center sm:p-6"
        style={{ zIndex }}
        data-feedback-ignore={ignoreScreenshot ? 'true' : undefined}
      >
        <div
          className="fixed inset-0 bg-[var(--modal-scrim)] backdrop-blur-[3px] transition-opacity duration-150"
          style={{ opacity: backdropOpacity }}
          aria-hidden="true"
          onClick={() => onCloseRef.current()}
        />
        <div
          ref={dialogRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={description ? descId : undefined}
          tabIndex={-1}
          style={{
            transform: dragY > 0 ? `translate3d(0, ${dragY}px, 0)` : undefined,
            transition: dragging
              ? 'none'
              : closingByDrag
              ? 'transform 170ms cubic-bezier(0.32, 0.72, 0, 1)'
              : dragY === 0
              ? 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)'
              : undefined,
          }}
          className={`liquid-sheet sm:glass-overlay animate-osmosis-sheet relative flex w-full ${SIZE_CLASSES[size]} max-h-[90dvh] sm:max-h-[86vh] flex-col rounded-t-[28px] rounded-b-none sm:rounded-[20px] text-[var(--text-primary)] outline-none ${
            dragging ? 'select-none' : ''
          }`}
        >
          {/* Mobile sheet grab handle & header drag zone */}
          <div
            data-sheet-drag-zone
            onPointerDown={handleChromePointerDown}
            onPointerMove={handleChromePointerMove}
            onPointerUp={handleChromePointerUp}
            onPointerCancel={handleChromePointerUp}
            className="relative z-10 touch-pan-x sm:touch-auto shrink-0"
          >
            <div className="flex justify-center pt-2.5 pb-0.5 sm:hidden" aria-hidden="true">
              <span className="h-1 w-10 rounded-full bg-[var(--text-muted)]/35" />
            </div>

            <div className="flex items-start justify-between gap-3 border-b border-[var(--glass-line)] px-4 py-3 sm:gap-4 sm:px-5 sm:py-4">
              <div className="min-w-0">
                <h2 id={titleId} className="text-base font-semibold tracking-tight text-[var(--text-primary)]">
                  {title}
                </h2>
                {description && (
                  <p id={descId} className="mt-0.5 text-sm text-[var(--text-muted)]">
                    {description}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {headerRight}
                {!hideCloseButton && (
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close dialog"
                    className="btn-glass inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <div
            ref={bodyRef}
            className={`relative z-10 smooth-scroll flex-1 overflow-y-auto overflow-x-hidden px-4 py-4 sm:px-5 ${
              footer ? '' : 'pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-4'
            }`}
          >
            {children}
          </div>
          {footer && (
            <div className="relative z-10 flex items-center justify-end gap-2.5 border-t border-[var(--glass-line)] px-4 pt-3 pb-[max(0.85rem,env(safe-area-inset-bottom))] sm:px-5 sm:py-3.5 shrink-0">
              {footer}
            </div>
          )}
        </div>
      </div>
    </Portal>
  );
}
