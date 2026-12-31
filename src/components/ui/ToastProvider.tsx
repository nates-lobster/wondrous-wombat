import React, { createContext, useCallback, useContext, useState } from 'react';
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

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (message: string, tone: ToastTone = 'info', durationMs = 3600) => {
      const id = toastSeq++;
      setToasts((prev) => [...prev.slice(-3), { id, message, tone }]);
      window.setTimeout(() => dismiss(id), durationMs);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <Portal>
        <div
          className="pointer-events-none fixed bottom-24 right-4 flex w-full max-w-sm flex-col gap-2 px-4 sm:right-6 sm:px-0 lg:bottom-20"
          style={{ zIndex: Z_TOAST }}
          data-feedback-ignore="true"
          aria-live="polite"
          role="status"
        >
          {toasts.map((t) => {
            const Icon =
              t.tone === 'success'
                ? CheckCircle2
                : t.tone === 'error' || t.tone === 'warning'
                ? AlertCircle
                : Info;
            const iconColor =
              t.tone === 'success'
                ? 'text-[var(--state-mastered)]'
                : t.tone === 'error'
                ? 'text-[var(--state-due)]'
                : t.tone === 'warning'
                ? 'text-[var(--state-learning)]'
                : 'text-[var(--accent-text)]';
            return (
              <div
                key={t.id}
                className="glass-overlay pointer-events-auto flex items-start gap-2.5 rounded-xl px-3.5 py-2.5 text-sm text-[var(--text-primary)]"
              >
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} />
                <span className="flex-1 leading-snug">{t.message}</span>
                <button
                  type="button"
                  onClick={() => dismiss(t.id)}
                  aria-label="Dismiss notification"
                  className="shrink-0 rounded p-0.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </Portal>
    </ToastContext.Provider>
  );
}
