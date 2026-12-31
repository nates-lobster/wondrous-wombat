import React, { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import { Portal, Z_MODAL } from './Portal';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  zIndex?: number;
  children: React.ReactNode;
  footer?: React.ReactNode;
  hideCloseButton?: boolean;
  ignoreScreenshot?: boolean;
  headerRight?: React.ReactNode;
}

const SIZE_CLASSES: Record<NonNullable<ModalProps['size']>, string> = {
  sm: 'max-w-md',
  md: 'max-w-xl',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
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
  const lastFocusedRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;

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

  if (!open) return null;

  return (
    <Portal>
      <div
        className="fixed inset-0 flex items-center justify-center p-3 sm:p-6"
        style={{ zIndex }}
        data-feedback-ignore={ignoreScreenshot ? 'true' : undefined}
      >
        <div
          className="fixed inset-0 bg-[var(--modal-scrim)] transition-opacity duration-150"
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
          className={`glass-overlay relative w-full ${SIZE_CLASSES[size]} max-h-[calc(100dvh-1.5rem)] sm:max-h-[88vh] flex flex-col text-[var(--text-primary)] outline-none`}
        >
          <div className="flex items-start justify-between gap-3 border-b border-[var(--glass-line)] px-4 py-3.5 sm:gap-4 sm:px-5 sm:py-4 shrink-0">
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
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
          <div className="smooth-scroll flex-1 overflow-y-auto overflow-x-hidden px-4 py-4 sm:px-5">{children}</div>
          {footer && (
            <div className="flex items-center justify-end gap-2.5 border-t border-[var(--glass-line)] px-4 py-3 sm:px-5 sm:py-3.5 shrink-0">
              {footer}
            </div>
          )}
        </div>
      </div>
    </Portal>
  );
}
