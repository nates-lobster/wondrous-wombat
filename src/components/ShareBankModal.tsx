import React, { useEffect, useState } from 'react';
import { Copy, Link2, Trash2 } from 'lucide-react';
import { useOsmosis } from '../context/OsmosisContext';
import { useToast } from './ui/ToastProvider';
import { Modal } from './ui/Modal';
import { ConfirmDialog } from './ui/ConfirmDialog';

export function ShareBankModal() {
  const {
    shareModalOpen,
    closeShareModal,
    activeWorkspace,
    user,
    openAuthModal,
    shares,
    createShareLink,
    revokeShareLink,
  } = useOsmosis();
  const { pushToast } = useToast();

  const [title, setTitle] = useState(activeWorkspace.name);
  const [description, setDescription] = useState('');
  const [includeFigureCrops, setIncludeFigureCrops] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<string | null>(null);

  useEffect(() => {
    if (shareModalOpen) {
      setTitle(activeWorkspace.name);
      setDescription('');
      setIncludeFigureCrops(false);
    }
  }, [shareModalOpen, activeWorkspace.name]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      closeShareModal();
      openAuthModal('login');
      return;
    }
    setBusy(true);
    try {
      const share = await createShareLink(
        title.trim() || activeWorkspace.name,
        description.trim(),
        includeFigureCrops
      );
      if (share) {
        const url = `${window.location.origin}${window.location.pathname}#/share/${share.token}`;
        await navigator.clipboard.writeText(url).catch(() => {});
        pushToast('Snapshot share link created and copied!', 'success');
        setDescription('');
      }
    } catch (err) {
      pushToast((err as Error).message || 'Could not create share link.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const copyLink = async (token: string) => {
    const url = `${window.location.origin}${window.location.pathname}#/share/${token}`;
    await navigator.clipboard.writeText(url).catch(() => {});
    pushToast('Share URL copied', 'success');
  };

  return (
    <>
      <Modal
        open={shareModalOpen}
        onClose={closeShareModal}
        title="Share read-only snapshot"
        description="Creates an immutable content copy (questions & key-point cards only — zero progress, stats, or email)."
        size="md"
      >
        {!user ? (
          <div className="space-y-4 py-2 text-center">
            <p className="text-sm text-[var(--text-secondary)]">
              Sign in with an email account to publish revocable snapshot links.
            </p>
            <button
              type="button"
              onClick={() => {
                closeShareModal();
                openAuthModal('register');
              }}
              className="btn-primary px-4 py-2 text-sm"
            >
              Sign in or create account
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            <form onSubmit={handleCreate} className="space-y-3">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Snapshot title
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={100}
                  className="glass-input mt-1 w-full px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Description (optional)
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={240}
                  placeholder="Short note for recipients..."
                  className="glass-input mt-1 w-full px-3 py-2 text-sm"
                />
              </label>
              <label className="flex items-start gap-2.5 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={includeFigureCrops}
                  onChange={(e) => setIncludeFigureCrops(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-[var(--stripe-accent)]"
                />
                <span>
                  Include diagram/figure crop thumbnails (private source PDFs are always stripped; crops stop serving if you revoke this link).
                </span>
              </label>
              <button
                type="submit"
                disabled={busy}
                className="btn-primary inline-flex w-full items-center justify-center gap-2 px-4 py-2 text-sm"
              >
                <Link2 className="h-4 w-4" />
                {busy
                  ? 'Publishing snapshot...'
                  : `Publish snapshot (${activeWorkspace.questions.length} Q · ${activeWorkspace.cards.length} cards)`}
              </button>
            </form>

            {shares.length > 0 && (
              <div className="border-t border-[var(--glass-line)] pt-4">
                <h3 className="text-xs font-medium text-[var(--text-muted)]">Your share links</h3>
                <div className="mt-2 divide-y divide-[var(--glass-line)]">
                  {shares.map((s) => (
                    <div key={s.token} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                      <div className="min-w-0">
                        <div className={`truncate font-medium ${s.revokedAt ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'}`}>
                          {s.title}
                        </div>
                        <div className="text-[var(--text-muted)] tabular-nums">
                          {s.questionCount} Q · {s.cardCount} cards · {s.revokedAt ? 'Revoked' : new Date(s.createdAt).toLocaleDateString()}
                        </div>
                      </div>
                      {!s.revokedAt && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void copyLink(s.token)}
                            aria-label="Copy share link"
                            className="rounded p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRevokeTarget(s.token)}
                            aria-label="Revoke share link"
                            className="rounded p-1.5 text-[var(--text-muted)] hover:text-[var(--state-due)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title="Revoke share link"
        message="Anyone visiting this URL afterward will receive a revoked notice. Existing cloned copies in other users' workspaces are unaffected."
        confirmLabel="Revoke link"
        destructive
        onConfirm={() => {
          if (revokeTarget) void revokeShareLink(revokeTarget);
          setRevokeTarget(null);
        }}
        onCancel={() => setRevokeTarget(null)}
      />
    </>
  );
}
