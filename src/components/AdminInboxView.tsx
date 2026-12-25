import React, { useCallback, useEffect, useState } from 'react';
import { Inbox, RefreshCw, Search, ShieldAlert, Trash2, X } from 'lucide-react';
import { useOsmosis } from '../context/OsmosisContext';
import { api } from '../core/storage';
import type { BetaFeedbackCategory, BetaFeedbackItem, BetaFeedbackStatus } from '../core/types';
import { useToast } from './ui/ToastProvider';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { Portal, Z_MODAL } from './ui/Portal';

const STATUS_OPTIONS: Array<BetaFeedbackStatus | 'all'> = ['all', 'new', 'triaged', 'fixed', 'dismissed'];
const CATEGORY_OPTIONS: Array<BetaFeedbackCategory | 'all'> = ['all', 'bug', 'ui', 'idea', 'other'];

export function AdminInboxView() {
  const { user } = useOsmosis();
  const { pushToast } = useToast();

  const [items, setItems] = useState<BetaFeedbackItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<BetaFeedbackStatus | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<BetaFeedbackCategory | 'all'>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<BetaFeedbackItem | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [statusDraft, setStatusDraft] = useState<BetaFeedbackStatus>('new');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<BetaFeedbackItem | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const loadItems = useCallback(async () => {
    if (!user?.isAdmin) return;
    setLoading(true);
    try {
      const res = await api.adminListFeedback({
        status: statusFilter === 'all' ? undefined : statusFilter,
        category: categoryFilter === 'all' ? undefined : categoryFilter,
        q: search.trim() || undefined,
      });
      setItems(res.items || []);
    } catch (err) {
      pushToast((err as Error).message || 'Could not load feedback inbox.', 'error');
    } finally {
      setLoading(false);
    }
  }, [user?.isAdmin, statusFilter, categoryFilter, search, pushToast]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  useEffect(() => {
    if (selected) {
      setNoteDraft(selected.adminNote || '');
      setStatusDraft((selected.status as BetaFeedbackStatus) || 'new');
    }
  }, [selected]);

  const screenshotSrc = (item: BetaFeedbackItem): string | null => {
    if (item.assetId) return `/api/v1/assets/${encodeURIComponent(item.assetId)}`;
    return item.screenshotDataUrl || null;
  };

  const handleSave = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      await api.adminUpdateFeedback(selected.id, {
        status: statusDraft,
        adminNote: noteDraft,
      });
      setItems((prev) =>
        prev.map((it) =>
          it.id === selected.id ? { ...it, status: statusDraft, adminNote: noteDraft } : it
        )
      );
      setSelected((prev) => (prev ? { ...prev, status: statusDraft, adminNote: noteDraft } : null));
      pushToast('Feedback updated.', 'success');
    } catch (err) {
      pushToast((err as Error).message || 'Could not save update.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: BetaFeedbackItem) => {
    try {
      await api.adminDeleteFeedback(item.id);
      setItems((prev) => prev.filter((it) => it.id !== item.id));
      if (selected?.id === item.id) setSelected(null);
      pushToast('Feedback deleted.', 'info');
    } catch (err) {
      pushToast((err as Error).message || 'Could not delete feedback.', 'error');
    }
  };

  if (!user?.isAdmin) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center space-y-3">
        <ShieldAlert className="mx-auto h-8 w-8 text-[var(--state-due)]" />
        <h1 className="font-display text-xl font-semibold text-[var(--text-primary)]">
          Admin access required
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          This triage inbox is restricted to accounts listed in ADMIN_EMAILS or assigned the admin role.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Admin Feedback Inbox
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Review beta screenshots, categorize bugs, and track fixes across all accounts.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadItems()}
          className="glass-button inline-flex items-center gap-2 px-3 py-2 text-xs"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* Filters */}
      <div className="glass-panel rounded-2xl p-3 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search message, email, or note..."
            className="glass-input w-full pl-9 pr-3 py-1.5 text-sm"
          />
        </div>
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as BetaFeedbackStatus | 'all')}
          className="glass-input px-3 py-1.5 text-sm"
        >
          {STATUS_OPTIONS.map((s) => (
            <option key={s} value={s}>
              Status: {s === 'all' ? 'All' : s}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as BetaFeedbackCategory | 'all')}
          className="glass-input px-3 py-1.5 text-sm"
        >
          {CATEGORY_OPTIONS.map((c) => (
            <option key={c} value={c}>
              Category: {c === 'all' ? 'All' : c}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="glass-panel rounded-2xl lg:col-span-5 overflow-hidden flex flex-col max-h-[68vh]">
          <div className="border-b border-[var(--glass-line)] px-4 py-2.5 text-xs font-medium text-[var(--text-muted)]">
            {items.length} report{items.length === 1 ? '' : 's'}
          </div>
          {loading && items.length === 0 ? (
            <div className="p-8 text-center text-sm text-[var(--text-muted)]">Loading reports...</div>
          ) : items.length === 0 ? (
            <div className="p-8 text-center space-y-2 text-[var(--text-muted)]">
              <Inbox className="mx-auto h-6 w-6" />
              <p className="text-sm">No feedback reports match these filters.</p>
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto divide-y divide-[var(--glass-line)]">
              {items.map((item) => {
                const isSelected = selected?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelected(item)}
                    className={`w-full px-4 py-3 text-left transition-colors ${
                      isSelected ? 'bg-[var(--bg-hover)]/80' : 'hover:bg-[var(--bg-subtle)]/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-[var(--text-muted)]">
                      <span className="uppercase">{item.category} · {item.status || 'new'}</span>
                      <span>{new Date(item.createdAt).toLocaleDateString()}</span>
                    </div>
                    <p className="mt-1 line-clamp-2 text-sm text-[var(--text-primary)]">{item.message}</p>
                    <div className="mt-1 truncate text-[11px] text-[var(--text-muted)]">
                      {item.email || 'anonymous'} · {item.context?.view || 'unknown'}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="glass-panel rounded-2xl lg:col-span-7 p-5">
          {!selected ? (
            <div className="flex h-64 items-center justify-center text-sm text-[var(--text-muted)]">
              Select a report to inspect screenshot and triage status.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3 border-b border-[var(--glass-line)] pb-3">
                <div className="min-w-0">
                  <div className="font-mono text-xs uppercase text-[var(--text-muted)]">
                    {selected.category} · {new Date(selected.createdAt).toLocaleString()}
                  </div>
                  <div className="mt-1 text-sm text-[var(--text-secondary)]">
                    From: <span className="text-[var(--text-primary)]">{selected.email || 'Anonymous'}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDeleteTarget(selected)}
                  aria-label="Delete feedback report"
                  className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-red-500/15 hover:text-[var(--state-due)]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-primary)]">
                {selected.message}
              </p>

              <div className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/35 p-3 font-mono text-[11px] text-[var(--text-muted)]">
                <div>view: {selected.context?.view || '—'}</div>
                <div>theme: {selected.context?.themeMode || '—'}</div>
                <div>viewport: {selected.context?.viewport || '—'}</div>
                <div className="truncate">ws: {selected.context?.workspaceName || '—'}</div>
              </div>

              {screenshotSrc(selected) && (
                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-[var(--text-muted)]">Annotated screenshot</div>
                  <button
                    type="button"
                    onClick={() => setLightboxUrl(screenshotSrc(selected))}
                    className="block w-full overflow-hidden rounded-xl border border-[var(--glass-line)] bg-black/30 hover:border-[var(--glass-line-hover)]"
                  >
                    <img
                      src={screenshotSrc(selected)!}
                      alt="Submitted feedback screenshot"
                      className="max-h-72 w-full object-contain"
                    />
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 border-t border-[var(--glass-line)] pt-4 sm:grid-cols-3">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Triage status
                  <select
                    value={statusDraft}
                    onChange={(e) => setStatusDraft(e.target.value as BetaFeedbackStatus)}
                    className="glass-input mt-1 w-full px-3 py-2 text-sm"
                  >
                    <option value="new">New</option>
                    <option value="triaged">Triaged</option>
                    <option value="fixed">Fixed</option>
                    <option value="dismissed">Dismissed</option>
                  </select>
                </label>
                <label className="block text-xs font-medium text-[var(--text-secondary)] sm:col-span-2">
                  Admin note
                  <input
                    type="text"
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder="Root cause, commit ref, or follow-up note..."
                    className="glass-input mt-1 w-full px-3 py-2 text-sm"
                  />
                </label>
              </div>
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="btn-primary px-4 py-2 text-sm disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save triage update'}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {lightboxUrl && (
        <Portal>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Screenshot preview"
            className="fixed inset-0 flex items-center justify-center bg-black/85 p-6 backdrop-blur-sm"
            style={{ zIndex: Z_MODAL + 10 }}
            onClick={() => setLightboxUrl(null)}
          >
            <button
              type="button"
              onClick={() => setLightboxUrl(null)}
              aria-label="Close screenshot preview"
              className="fixed right-5 top-5 rounded-lg bg-white/10 p-2 text-white hover:bg-white/20"
            >
              <X className="h-5 w-5" />
            </button>
            <img
              src={lightboxUrl}
              alt="Full-size feedback screenshot"
              className="max-h-[90vh] max-w-[92vw] rounded-xl object-contain"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        </Portal>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete feedback report"
        message="Permanently delete this feedback item and its stored screenshot asset?"
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          if (deleteTarget) void handleDelete(deleteTarget);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
