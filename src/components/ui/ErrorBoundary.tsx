import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(err: Error): State {
    return { hasError: true, message: err?.message || 'Unexpected display error' };
  }

  componentDidCatch(err: Error) {
    console.error('Osmosis UI error boundary caught:', err);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] p-6 text-[var(--text-primary)]">
          <div className="glass-panel w-full max-w-md rounded-2xl p-6">
            <div className="flex items-center gap-2.5 text-[var(--state-due)]">
              <AlertTriangle className="h-5 w-5 shrink-0" />
              <h1 className="text-base font-semibold">Something went wrong</h1>
            </div>
            <p className="mt-2 text-sm text-[var(--text-secondary)]">{this.state.message}</p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Your local or synced study progress is safe. Reload to continue.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-primary mt-4 inline-flex items-center gap-2 px-4 py-2 text-sm"
            >
              <RotateCcw className="h-4 w-4" />
              Reload Osmosis
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
