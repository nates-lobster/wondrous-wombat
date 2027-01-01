import React, { useEffect, useState } from 'react';
import { ArrowLeft, CopyPlus, Link2Off } from 'lucide-react';
import type { SharedBankSnapshot } from '../core/types';
import { api } from '../core/storage';
import { useOsmosis } from '../context/OsmosisContext';
import { OsmosisLogo } from './ui/OsmosisLogo';

export function SharePreviewView({ token }: { token: string }) {
  const { cloneSharedWorkspace, clearShareRoute } = useOsmosis();
  const [snapshot, setSnapshot] = useState<SharedBankSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .getSharedSnapshot(token)
      .then(({ snapshot: snap }) => {
        if (!cancelled) setSnapshot(snap);
      })
      .catch((err) => {
        const status = (err as Error & { status?: number }).status;
        if (!cancelled) {
          if (status === 410) setError('This share link has been revoked by its author.');
          else setError('This shared bank could not be found.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] px-4 py-12 text-[var(--text-primary)]">
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={clearShareRoute}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Osmosis
          </button>
          <div className="flex items-center gap-2">
            <OsmosisLogo size={26} />
            <span className="font-display text-sm font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
              Osmosis
            </span>
          </div>
        </div>

        {loading ? (
          <div className="glass-panel rounded-2xl p-8 text-center text-sm text-[var(--text-muted)]">
            Loading shared snapshot...
          </div>
        ) : error || !snapshot ? (
          <div className="glass-panel rounded-2xl p-8 text-center">
            <Link2Off className="mx-auto h-8 w-8 text-[var(--state-due)]" />
            <h1 className="mt-3 text-lg font-semibold">{error || 'Unavailable snapshot'}</h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              You can return to your own workspace and continue studying anytime.
            </p>
          </div>
        ) : (
          <div className="glass-panel space-y-5 rounded-2xl p-6 sm:p-7">
            <div>
              <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
                Shared Osmosis workspace · {snapshot.includeProgress ? 'Includes progress' : 'Clean copy'}
              </p>
              <h1 className="mt-1.5 text-2xl font-semibold tracking-tight">{snapshot.title}</h1>
              {snapshot.description && (
                <p className="mt-1 text-sm text-[var(--text-secondary)]">{snapshot.description}</p>
              )}
              <p className="mt-2 text-xs text-[var(--text-muted)] tabular-nums">
                {snapshot.questionCount} questions · {snapshot.frqCount || 0} FRQs · {snapshot.cardCount} key-point cards ·{' '}
                {snapshot.chapterCount} chapter(s) · Published {new Date(snapshot.createdAt).toLocaleDateString()}
              </p>
            </div>

            <button
              type="button"
              onClick={() => cloneSharedWorkspace(snapshot)}
              className="btn-primary inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm"
            >
              <CopyPlus className="h-4 w-4" />
              Clone workspace
            </button>

            <div className="border-t border-[var(--border-hairline)] pt-4">
              <h2 className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
                Sample preview
              </h2>
              <div className="mt-3 divide-y divide-[var(--border-hairline)]">
                {snapshot.questions.slice(0, 4).map((q) => (
                  <div key={q.id} className="py-2.5 text-sm">
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {q.chapter} · {q.topic}
                    </div>
                    <p className="mt-0.5 text-[var(--text-primary)]">{q.question}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
