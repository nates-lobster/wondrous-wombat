import React, { useMemo, useState } from 'react';
import { useOsmosis } from '../context/OsmosisContext';
import { Modal } from './ui/Modal';

export function MergeWizardModal() {
  const { pendingMergeWorkspaces, workspaces, executeGuestMerge, dismissMergeWizard } = useOsmosis();
  const [busy, setBusy] = useState(false);

  const counts = useMemo(() => {
    const guest = pendingMergeWorkspaces || [];
    return {
      guestWs: guest.length,
      guestQ: guest.reduce((n, w) => n + w.questions.length, 0),
      guestC: guest.reduce((n, w) => n + w.cards.length, 0),
      guestS: guest.reduce((n, w) => n + w.sessions.length, 0),
      cloudWs: workspaces.length,
      cloudQ: workspaces.reduce((n, w) => n + w.questions.length, 0),
      cloudC: workspaces.reduce((n, w) => n + w.cards.length, 0),
      cloudS: workspaces.reduce((n, w) => n + w.sessions.length, 0),
    };
  }, [pendingMergeWorkspaces, workspaces]);

  const runStrategy = async (strategy: 'keep_cloud' | 'upload_new' | 'smart_merge') => {
    setBusy(true);
    try {
      await executeGuestMerge(strategy);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={Boolean(pendingMergeWorkspaces)}
      onClose={dismissMergeWizard}
      title="Merge local & cloud study data"
      description="We found study progress both on this device and in your synced account."
      size="md"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="rounded-lg border border-[var(--glass-line)] bg-[var(--bg-elevated)] p-3">
            <div className="font-medium text-[var(--text-primary)]">This device (local)</div>
            <div className="mt-1 space-y-0.5 tabular-nums text-[var(--text-muted)]">
              <div>{counts.guestWs} workspace(s)</div>
              <div>{counts.guestQ} questions · {counts.guestC} cards</div>
              <div>{counts.guestS} completed sessions</div>
            </div>
          </div>
          <div className="rounded-lg border border-[var(--glass-line)] bg-[var(--bg-elevated)] p-3">
            <div className="font-medium text-[var(--text-primary)]">Your account (cloud)</div>
            <div className="mt-1 space-y-0.5 tabular-nums text-[var(--text-muted)]">
              <div>{counts.cloudWs} workspace(s)</div>
              <div>{counts.cloudQ} questions · {counts.cloudC} cards</div>
              <div>{counts.cloudS} completed sessions</div>
            </div>
          </div>
        </div>

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => void runStrategy('smart_merge')}
            className="glass-interactive w-full rounded-xl border-[var(--stripe-accent)]/50 p-3.5 text-left disabled:opacity-50"
          >
            <div className="text-sm font-medium text-[var(--text-primary)]">Smart merge (recommended)</div>
            <div className="mt-0.5 text-xs text-[var(--text-muted)]">
              Keeps the most recent review state for shared IDs and combines sessions &amp; new items.
            </div>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void runStrategy('upload_new')}
            className="glass-interactive w-full rounded-xl p-3.5 text-left disabled:opacity-50"
          >
            <div className="text-sm font-medium text-[var(--text-primary)]">Keep both separately</div>
            <div className="mt-0.5 text-xs text-[var(--text-muted)]">
              Uploads your local workspace(s) as separate new cloud workspace(s).
            </div>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void runStrategy('keep_cloud')}
            className="glass-interactive w-full rounded-xl p-3.5 text-left disabled:opacity-50"
          >
            <div className="text-sm font-medium text-[var(--text-primary)]">Use cloud only</div>
            <div className="mt-0.5 text-xs text-[var(--text-muted)]">
              Discards local guest changes on this browser and loads your synced account.
            </div>
          </button>
        </div>
      </div>
    </Modal>
  );
}
