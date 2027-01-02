import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Coins,
  Download,
  Gift,
  Globe,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { useOsmosis } from '../context/OsmosisContext';
import { api } from '../core/storage';
import type { RewardStatus, SharedLibrarySetSummary } from '../core/rewards';
import { Modal } from './ui/Modal';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { useToast } from './ui/ToastProvider';

export function CommunityLibraryView() {
  const { user, activeWorkspace, cloneSharedWorkspace, openAuthModal } = useOsmosis();
  const { pushToast } = useToast();

  const [sets, setSets] = useState<SharedLibrarySetSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [selectedSubject, setSelectedSubject] = useState('All');
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [rewardStatus, setRewardStatus] = useState<RewardStatus | null>(null);

  // Admin-only publishing modal state
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishTitle, setPublishTitle] = useState('');
  const [publishDesc, setPublishDesc] = useState('');
  const [publishSubject, setPublishSubject] = useState('General');
  const [publishPrice, setPublishPrice] = useState(0);
  const [publishBusy, setPublishBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SharedLibrarySetSummary | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listLibrarySets();
      setSets(Array.isArray(res.sets) ? res.sets : []);
    } catch (err) {
      setError((err as Error).message || 'Could not load the Shared Library.');
    } finally {
      setLoading(false);
    }

    if (user) {
      api
        .getRewardStatus()
        .then((s) => setRewardStatus(s))
        .catch(() => setRewardStatus(null));
    } else {
      setRewardStatus(null);
    }
  }, [user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const subjects = useMemo(() => {
    const uniq = new Set<string>();
    for (const s of sets) {
      if (s.subject) uniq.add(s.subject);
    }
    return ['All', ...Array.from(uniq).sort((a, b) => a.localeCompare(b))];
  }, [sets]);

  const filteredSets = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sets.filter((s) => {
      if (selectedSubject !== 'All' && s.subject !== selectedSubject) return false;
      if (!q) return true;
      return `${s.title} ${s.description} ${s.subject}`.toLowerCase().includes(q);
    });
  }, [sets, query, selectedSubject]);

  const handleClaim = async (item: SharedLibrarySetSummary, useFreeUnlock = false) => {
    if (item.creditPrice > 0 && !user) {
      openAuthModal('register');
      return;
    }
    setClaimingId(item.id);
    try {
      const res = await api.claimLibrarySet(item.id, useFreeUnlock);
      if (res.rewardStatus) setRewardStatus(res.rewardStatus);
      cloneSharedWorkspace(res.snapshot);
      if (res.paymentMethod === 'free_token') {
        pushToast(`Redeemed "${item.title}" using your free set reward.`, 'success');
      } else if (res.paymentMethod === 'credits') {
        pushToast(`Unlocked "${item.title}" for ${item.creditPrice} credits.`, 'success');
      } else {
        pushToast(`Added "${item.title}" to your workspaces.`, 'success');
      }
    } catch (err) {
      pushToast((err as Error).message || 'Could not add this library set.', 'error');
    } finally {
      setClaimingId(null);
    }
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.isAdmin) return;
    if (!publishTitle.trim()) return;
    setPublishBusy(true);
    try {
      const res = await api.publishLibrarySet({
        title: publishTitle.trim(),
        description: publishDesc.trim(),
        subject: publishSubject.trim() || 'General',
        creditPrice: Math.max(0, Math.floor(Number(publishPrice) || 0)),
        questions: activeWorkspace.questions,
        cards: activeWorkspace.cards,
        frqPrompts: activeWorkspace.frqPrompts || [],
        settings: {
          enabledModes: activeWorkspace.settings.enabledModes,
          accentColor: activeWorkspace.settings.accentColor,
        },
        topicMeta: activeWorkspace.topicMeta || {},
      });
      setSets((prev) => [res.set, ...prev]);
      setPublishOpen(false);
      setPublishTitle('');
      setPublishDesc('');
      setPublishPrice(0);
      pushToast(`Published "${res.set.title}" to Shared Library.`, 'success');
    } catch (err) {
      pushToast((err as Error).message || 'Could not publish set.', 'error');
    } finally {
      setPublishBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget || !user?.isAdmin) return;
    try {
      await api.deleteLibrarySet(deleteTarget.id);
      setSets((prev) => prev.filter((s) => s.id !== deleteTarget.id));
      pushToast(`Removed "${deleteTarget.title}" from Shared Library.`, 'info');
    } catch (err) {
      pushToast((err as Error).message || 'Could not remove set.', 'error');
    } finally {
      setDeleteTarget(null);
    }
  };

  const freeUnlocks = rewardStatus?.freeLibraryUnlocks || 0;

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-semibold tracking-[-0.025em] text-[var(--text-primary)] sm:text-3xl">
            Shared Library
          </h1>
          <p className="text-sm text-[var(--text-secondary)]">
            Curated study sets ready to add straight to your workspaces.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {freeUnlocks > 0 && (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 text-xs font-medium text-amber-300 tabular-nums">
              <Gift className="h-3.5 w-3.5" />
              {freeUnlocks} free set{freeUnlocks === 1 ? '' : 's'}
            </div>
          )}
          {rewardStatus && rewardStatus.streakFreezes > 0 && (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/40 bg-sky-500/12 px-3 py-1.5 text-xs font-medium text-sky-300 tabular-nums">
              <ShieldCheck className="h-3.5 w-3.5" />
              {rewardStatus.streakFreezes} freeze{rewardStatus.streakFreezes === 1 ? '' : 's'}
            </div>
          )}
          {user?.isAdmin && (
            <button
              type="button"
              onClick={() => {
                setPublishTitle(activeWorkspace.name);
                setPublishDesc('');
                setPublishSubject('General');
                setPublishPrice(0);
                setPublishOpen(true);
              }}
              className="btn-primary inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold"
            >
              <Plus className="h-3.5 w-3.5" />
              Publish set
            </button>
          )}
        </div>
      </div>

      {/* Search & Subject Filter */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search curated sets..."
            className="glass-input w-full rounded-full py-2.5 pl-10 pr-4 text-sm"
          />
        </div>
        {subjects.length > 2 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            {subjects.map((subj) => {
              const active = selectedSubject === subj;
              return (
                <button
                  key={subj}
                  type="button"
                  onClick={() => setSelectedSubject(subj)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent-text)] border border-[var(--accent-border)]'
                      : 'btn-glass text-[var(--text-secondary)]'
                  }`}
                >
                  {subj}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Catalog Grid */}
      {loading ? (
        <div className="glass-panel rounded-2xl p-10 text-center text-sm text-[var(--text-muted)]">
          Loading Shared Library...
        </div>
      ) : error ? (
        <div className="glass-panel rounded-2xl p-8 text-center space-y-3">
          <p className="text-sm text-[var(--state-due)]">{error}</p>
          <button
            type="button"
            onClick={() => void loadData()}
            className="btn-glass rounded-full px-4 py-2 text-xs font-medium"
          >
            Try again
          </button>
        </div>
      ) : filteredSets.length === 0 ? (
        <div className="glass-panel rounded-2xl p-12 text-center space-y-2">
          <Globe className="mx-auto h-7 w-7 text-[var(--accent-text)] opacity-80" />
          <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
            {sets.length === 0 ? 'Library is warming up' : 'No matching sets'}
          </h2>
          <p className="mx-auto max-w-sm text-sm text-[var(--text-muted)]">
            {sets.length === 0
              ? user?.isAdmin
                ? 'Publish your active workspace above to share it with learners.'
                : 'Curated study packs will appear here as soon as they are released.'
              : 'Try a different search term or subject.'}
          </p>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filteredSets.map((item) => {
            const isFree = item.creditPrice <= 0;
            const freeEligible = !isFree && (!user || freeUnlocks > 0);
            const busy = claimingId === item.id;
            const counts: string[] = [];
            if (item.questionCount > 0) counts.push(`${item.questionCount} Q`);
            if (item.cardCount > 0) counts.push(`${item.cardCount} cards`);
            if (item.frqCount > 0) counts.push(`${item.frqCount} FRQ`);
            if (item.chapterCount > 0) counts.push(`${item.chapterCount} ch`);

            return (
              <div
                key={item.id}
                className="glass-panel flex flex-col justify-between gap-4 rounded-2xl p-5"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[11px] font-medium text-[var(--accent-text)]">
                      {item.subject}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold tabular-nums ${
                          isFree || freeEligible ? 'text-[var(--state-mastered)]' : 'text-amber-300'
                        }`}
                      >
                        {isFree ? (
                          'Free'
                        ) : freeEligible ? (
                          <>
                            <span className="line-through font-normal text-[var(--text-muted)]">
                              {item.creditPrice} cr
                            </span>
                            <span>Free</span>
                          </>
                        ) : (
                          <>
                            <Coins className="h-3 w-3" />
                            {item.creditPrice}
                          </>
                        )}
                      </span>
                      {user?.isAdmin && (
                        <button
                          type="button"
                          aria-label={`Delete ${item.title}`}
                          onClick={() => setDeleteTarget(item)}
                          className="rounded-full p-1 text-[var(--text-muted)] hover:bg-red-500/15 hover:text-[var(--state-due)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                  <h3 className="font-display text-base font-semibold leading-snug text-[var(--text-primary)]">
                    {item.title}
                  </h3>
                  {item.description && (
                    <p className="line-clamp-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                      {item.description}
                    </p>
                  )}
                  <div className="pt-1 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                    {counts.join(' · ') || 'Empty set'}
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-[var(--glass-line)]">
                  {freeEligible && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleClaim(item, Boolean(user))}
                      className="btn-primary flex w-full items-center justify-center gap-1.5 rounded-full py-2 text-xs font-semibold disabled:opacity-50"
                    >
                      <Gift className="h-3.5 w-3.5" />
                      {busy
                        ? 'Claiming...'
                        : user
                          ? 'Claim free'
                          : 'Sign up to claim free'}
                    </button>
                  )}
                  {(isFree || user) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleClaim(item, false)}
                      className={`${
                        isFree || !freeEligible ? 'btn-primary' : 'btn-glass'
                      } flex w-full items-center justify-center gap-1.5 rounded-full py-2 text-xs font-semibold disabled:opacity-50`}
                    >
                      {isFree ? (
                        <>
                          <Download className="h-3.5 w-3.5" />
                          {busy ? 'Adding...' : 'Add to workspace'}
                        </>
                      ) : (
                        <>
                          <BookOpen className="h-3.5 w-3.5" />
                          {busy ? 'Unlocking...' : `Unlock · ${item.creditPrice} cr`}
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Admin-only Publish Modal */}
      {user?.isAdmin && (
        <Modal
          open={publishOpen}
          onClose={() => setPublishOpen(false)}
          title="Publish to Shared Library"
          description={`Publishes a clean snapshot of "${activeWorkspace.name}" without private PDFs or personal study progress.`}
          size="sm"
        >
          <form onSubmit={(e) => void handlePublish(e)} className="space-y-4">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-secondary)]">Title</span>
              <input
                type="text"
                required
                maxLength={100}
                value={publishTitle}
                onChange={(e) => setPublishTitle(e.target.value)}
                className="glass-input w-full rounded-xl px-3.5 py-2 text-sm"
                data-autofocus
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-secondary)]">Subject</span>
              <input
                type="text"
                maxLength={60}
                value={publishSubject}
                onChange={(e) => setPublishSubject(e.target.value)}
                placeholder="e.g. Biology, Calculus, History"
                className="glass-input w-full rounded-xl px-3.5 py-2 text-sm"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-secondary)]">Description</span>
              <textarea
                rows={3}
                maxLength={500}
                value={publishDesc}
                onChange={(e) => setPublishDesc(e.target.value)}
                placeholder="What learners will master in this set..."
                className="glass-input w-full rounded-xl px-3.5 py-2 text-sm resize-none"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-[var(--text-secondary)]">
                Credit price (0 = Free)
              </span>
              <input
                type="number"
                min={0}
                max={5000}
                value={publishPrice}
                onChange={(e) => setPublishPrice(Number(e.target.value))}
                className="glass-input w-full rounded-xl px-3.5 py-2 text-sm font-mono tabular-nums"
              />
            </label>
            <div className="rounded-xl border border-[var(--glass-line)] bg-[var(--bg-elevated)]/60 px-3.5 py-2 text-[11.5px] text-[var(--text-muted)] tabular-nums">
              Snapshot: {activeWorkspace.questions.length} MCQ · {activeWorkspace.cards.length} cards ·{' '}
              {(activeWorkspace.frqPrompts || []).length} FRQ
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPublishOpen(false)}
                className="btn-glass rounded-full px-4 py-2 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={publishBusy || !publishTitle.trim()}
                className="btn-primary rounded-full px-5 py-2 text-xs font-semibold disabled:opacity-40"
              >
                {publishBusy ? 'Publishing...' : 'Publish set'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Remove library set"
        message={`Remove "${deleteTarget?.title || ''}" from the Shared Library? Learners who already cloned it keep their copy.`}
        confirmLabel="Remove"
        destructive
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
