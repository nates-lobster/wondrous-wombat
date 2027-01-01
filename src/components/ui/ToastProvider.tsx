import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { Portal, Z_TOAST } from './Portal';

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastContextValue {
  pushToast: (message: string, tone?: ToastTone, durationMs?: number) => void;
}

const ToastContext = createContext<ToastContextValue>({ pushToast: () => {} });

export function useToast() {
  return useContext(ToastContext);
}

let toastSeq = 1;

function ToastBanner({
  toast,
  onDismiss,
}: {
  toast: ToastItem;
  onDismiss: (id: number) => void;
}) {
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [exiting, setExiting] = useState(false);
  const startYRef = useRef<number | null>(null);

  const Icon =
    toast.tone === 'success'
      ? CheckCircle2
      : toast.tone === 'error' || toast.tone === 'warning'
      ? AlertCircle
      : Info;
  const iconColor =
    toast.tone === 'success'
      ? 'text-[var(--state-mastered)]'
      : toast.tone === 'error'
      ? 'text-[var(--state-due)]'
      : toast.tone === 'warning'
      ? 'text-[var(--state-learning)]'
      : 'text-[var(--accent-text)]';

  const triggerDismiss = () => {
    setExiting(true);
    window.setTimeout(() => onDismiss(toast.id), 160);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    startYRef.current = e.clientY;
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // ignore capture errors
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (startYRef.current === null) return;
    const dy = e.clientY - startYRef.current;
    // Allow pushing upward freely, slight resistance downward
    setDragY(dy < 0 ? dy : dy * 0.18);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (startYRef.current === null) return;
    const dy = e.clientY - startYRef.current;
    startYRef.current = null;
    setDragging(false);
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      // ignore capture errors
    }
    if (dy <= -28) {
      triggerDismiss();
    } else {
      setDragY(0);
    }
  };

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      style={{
        transform: exiting
          ? 'translate3d(0, -140%, 0) scale(0.95)'
          : `translate3d(0, ${dragY}px, 0)`,
        opacity: exiting ? 0 : Math.max(0.25, 1 - Math.abs(Math.min(0, dragY)) / 90),
        transition: dragging
          ? 'none'
          : 'transform 180ms cubic-bezier(0.16, 1, 0.3, 1), opacity 160ms ease',
      }}
      className="glass-overlay pointer-events-auto flex w-full cursor-grab touch-none items-center gap-2 rounded-full border border-[var(--glass-line)] px-3.5 py-2 text-[12.5px] text-[var(--text-primary)] shadow-[0_10px_28px_-12px_rgba(0,0,0,0.45)] active:cursor-grabbing sm:w-auto sm:min-w-[240px] sm:max-w-sm"
    >
      <Icon className={`h-3.5 w-3.5 shrink-0 ${iconColor}`} />
      <span className="min-w-0 flex-1 leading-snug">{toast.message}</span>
      <button
        type="button"
        onClick={triggerDismiss}
        aria-label="Dismiss notification"
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
      >
        <X className="h-3 w-3" />
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, tone: ToastTone = 'info', durationMs = 3400) => {
      const id = toastSeq++;
      setToasts((prev) => [...prev.slice(-2), { id, message, tone }]);
      window.setTimeout(() => dismiss(id), durationMs);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <Portal>
        <div
          className="pointer-events-none fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] mx-auto flex max-w-sm flex-col items-center gap-2 xl:inset-x-auto xl:right-6 xl:top-5 xl:mx-0 xl:w-full xl:items-end"
          style={{ zIndex: Z_TOAST }}
          data-feedback-ignore="true"
          aria-live="polite"
          role="status"
        >
          {toasts.map((t) => (
            <ToastBanner key={t.id} toast={t} onDismiss={dismiss} />
          ))}
        </div>
      </Portal>
    </ToastContext.Provider>
  );
}
