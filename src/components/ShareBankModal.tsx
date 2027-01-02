import React, { useEffect, useState } from 'react';
import { Copy, Link2, Trash2 } from 'lucide-react';
import { useOsmosis } from '../context/OsmosisContext';
import { canShareWorkspace } from '../core/engine';
import { useToast } from './ui/ToastProvider';
import { Modal } from './ui/Modal';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { LiquidSwitch } from './ui/LiquidControls';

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
  const [includeProgress, setIncludeProgress] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState<string | null>(null);

  useEffect(() => {
    if (shareModalOpen) {
      setTitle(activeWorkspace.name);
      setDescription('');
      setIncludeFigureCrops(false);
      setIncludeProgress(false);
    }
  }, [shareModalOpen, activeWorkspace.name]);

  const frqCount = activeWorkspace.frqPrompts?.length || 0;
  const shareable = canShareWorkspace(activeWorkspace);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shareable) {
      pushToast('Only packs you created yourself can be shared.', 'warning');
      return;
    }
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
        includeFigureCrops,
        includeProgress
      );
      if (share) {
        const url = `${window.location.origin}${window.location.pathname}#/share/${share.token}`;
        await navigator.clipboard.writeText(url).catch(() => {});
        pushToast('Workspace share link created and copied!', 'success');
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
        title="Share workspace"
        description="Creates a revocable link to a snapshot of this entire workspace (private PDFs and your email are never included)."
        size="md"
      >
        {!user ? (
          <div className="space-y-4 py-2 text-center">
            <p className="text-sm text-[var(--text-secondary)]">
              Sign in with an email account to publish revocable workspace share links.
            </p>
            <button
              type="button"
              onClick={() => {
                closeShareModal();
                openAuthModal('register');
              }}
              className="btn-primary rounded-full px-5 py-2 text-sm"
            >
              Sign in or create account
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            {!shareable ? (
              <div className="rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/35 p-4 text-xs leading-relaxed text-[var(--text-secondary)]">
                This pack came from the Shared Library, a shared link, or an external import. Only
                packs you created yourself can be shared.
              </div>
            ) : (
              <form onSubmit={handleCreate} className="space-y-3.5">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Workspace link title
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    maxLength={100}
                    className="glass-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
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
                    className="glass-input mt-1 w-full rounded-xl px-3 py-2 text-sm"
                  />
                </label>

                <div className="divide-y divide-[var(--glass-line)] overflow-hidden rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/30">
                  <div className="flex items-center justify-between gap-3 px-3.5 py-3">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[var(--text-primary)]">
                        Include study progress
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                        {includeProgress
                          ? 'Shares review history, mastery levels, FRQ attempts, and sessions.'
                          : 'Recipients start fresh with zero progress or stats.'}
                      </div>
                    </div>
                    <LiquidSwitch
                      checked={includeProgress}
                      onChange={setIncludeProgress}
                      ariaLabel="Include study progress"
                      size="sm"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3 px-3.5 py-3">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[var(--text-primary)]">
                        Include diagram crop thumbnails
                      </div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                        Private source PDFs are always stripped; crops stop serving if revoked.
                      </div>
                    </div>
                    <LiquidSwitch
                      checked={includeFigureCrops}
                      onChange={setIncludeFigureCrops}
                      ariaLabel="Include diagram crop thumbnails"
                      size="sm"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="btn-primary inline-flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium"
                >
                  <Link2 className="h-4 w-4" />
                  {busy
                    ? 'Publishing link...'
                    : `Create share link (${activeWorkspace.questions.length} Q · ${frqCount} FRQ · ${activeWorkspace.cards.length} cards)`}
                </button>
              </form>
            )}

            {shares.length > 0 && (
              <div className="border-t border-[var(--glass-line)] pt-4">
                <h3 className="text-xs font-medium text-[var(--text-muted)]">Your share links</h3>
                <div className="mt-2 divide-y divide-[var(--glass-line)]">
                  {shares.map((s) => (
                    <div key={s.token} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                      <div className="min-w-0">
                        <div
                          className={`truncate font-medium ${
                            s.revokedAt ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'
                          }`}
                        >
                          {s.title}
                        </div>
                        <div className="text-[var(--text-muted)] tabular-nums">
                          {s.questionCount} Q · {s.frqCount || 0} FRQ · {s.cardCount} cards ·{' '}
                          {s.includeProgress ? 'With progress · ' : ''}
                          {s.revokedAt ? 'Revoked' : new Date(s.createdAt).toLocaleDateString()}
                        </div>
                      </div>
                      {!s.revokedAt && (
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => void copyLink(s.token)}
                            aria-label="Copy share link"
                            className="rounded-full p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setRevokeTarget(s.token)}
                            aria-label="Revoke share link"
                            className="rounded-full p-1.5 text-[var(--text-muted)] hover:text-[var(--state-due)]"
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
