import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Inbox,
  KeyRound,
  Pencil,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { useOsmosis } from '../context/OsmosisContext';
import { api } from '../core/storage';
import type {
  AdminTelemetryResponse,
  AdminUserTelemetry,
  BetaFeedbackCategory,
  BetaFeedbackItem,
  BetaFeedbackStatus,
  UserAccountStatus,
  UserRole,
} from '../core/types';
import { useToast } from './ui/ToastProvider';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { LiquidSegmented } from './ui/LiquidControls';
import { Modal } from './ui/Modal';
import { Portal, Z_MODAL } from './ui/Portal';

type AdminTab = 'telemetry' | 'feedback';
type UserSortKey = 'active' | 'time' | 'credits' | 'newest';
type UserFilterKey = 'all' | 'active' | 'restricted' | 'admin' | 'edu';

const STATUS_OPTIONS: Array<BetaFeedbackStatus | 'all'> = ['all', 'new', 'triaged', 'fixed', 'dismissed'];
const CATEGORY_OPTIONS: Array<BetaFeedbackCategory | 'all'> = ['all', 'bug', 'ui', 'idea', 'other'];

function formatDuration(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  if (totalSec < 60) return `${totalSec}s`;
  const totalMin = Math.floor(totalSec / 60);
  if (totalMin < 60) return `${totalMin}m`;
  const hours = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

function formatCredits(val: number): string {
  return Number.isInteger(val) ? String(val) : val.toFixed(2).replace(/\.?0+$/, '');
}

function formatRelativeTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  const days = Math.floor(diffSec / 86400);
  if (days < 30) return `${days}d ago`;
  return new Date(ms).toLocaleDateString();
}

export function AdminInboxView() {
  const { user, setView } = useOsmosis();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<AdminTab>('telemetry');

  // Telemetry state
  const [telemetry, setTelemetry] = useState<AdminTelemetryResponse | null>(null);
  const [telemetryLoading, setTelemetryLoading] = useState(true);
  const [telemetryError, setTelemetryError] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [userFilter, setUserFilter] = useState<UserFilterKey>('all');
  const [userSort, setUserSort] = useState<UserSortKey>('active');

  // User editing modal state
  const [editingUser, setEditingUser] = useState<AdminUserTelemetry | null>(null);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('user');
  const [editStatus, setEditStatus] = useState<UserAccountStatus>('active');
  const [editStatusReason, setEditStatusReason] = useState('');
  const [savingUserMeta, setSavingUserMeta] = useState(false);

  const [creditMode, setCreditMode] = useState<'delta' | 'exact'>('delta');
  const [creditAmountInput, setCreditAmountInput] = useState('');
  const [creditNoteInput, setCreditNoteInput] = useState('');
  const [savingCredits, setSavingCredits] = useState(false);

  const [resetPasswordInput, setResetPasswordInput] = useState('');
  const [showResetPassword, setShowResetPassword] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  const [deleteUserTarget, setDeleteUserTarget] = useState<AdminUserTelemetry | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);

  // Feedback state
  const [items, setItems] = useState<BetaFeedbackItem[]>([]);
  const [feedbackLoading, setFeedbackLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<BetaFeedbackStatus | 'all'>('all');
  const [categoryFilter, setCategoryFilter] = useState<BetaFeedbackCategory | 'all'>('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<BetaFeedbackItem | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [statusDraft, setStatusDraft] = useState<BetaFeedbackStatus>('new');
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<BetaFeedbackItem | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const loadTelemetry = useCallback(async () => {
    if (!user?.isAdmin) return;
    setTelemetryLoading(true);
    setTelemetryError(null);
    try {
      const res = await api.adminGetTelemetry();
      setTelemetry(res);
    } catch (err) {
      setTelemetryError((err as Error).message || 'Could not load admin telemetry.');
    } finally {
      setTelemetryLoading(false);
    }
  }, [user?.isAdmin]);

  const loadItems = useCallback(async () => {
    if (!user?.isAdmin) return;
    setFeedbackLoading(true);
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
      setFeedbackLoading(false);
    }
  }, [user?.isAdmin, statusFilter, categoryFilter, search, pushToast]);

  useEffect(() => {
    void loadTelemetry();
  }, [loadTelemetry]);

  useEffect(() => {
    void loadItems();
  }, [loadItems]);

  useEffect(() => {
    if (selected) {
      setNoteDraft(selected.adminNote || '');
      setStatusDraft((selected.status as BetaFeedbackStatus) || 'new');
    }
  }, [selected]);

  const filteredUsers = useMemo(() => {
    const list = telemetry?.users || [];
    const q = userSearch.trim().toLowerCase();
    const matched = list.filter((u) => {
      const st = u.status || 'active';
      if (userFilter === 'active' && st !== 'active') return false;
      if (userFilter === 'restricted' && st === 'active') return false;
      if (userFilter === 'admin' && !u.isAdmin) return false;
      if (userFilter === 'edu' && !u.eduEmailVerified) return false;
      if (!q) return true;
      return `${u.displayName} ${u.email} ${u.eduEmail || ''}`.toLowerCase().includes(q);
    });
    return [...matched].sort((a, b) => {
      if (userSort === 'time') return b.studyDurationMs - a.studyDurationMs;
      if (userSort === 'credits') return b.balanceCredits - a.balanceCredits;
      if (userSort === 'newest') return Date.parse(b.createdAt) - Date.parse(a.createdAt);
      return Date.parse(b.lastActiveAt) - Date.parse(a.lastActiveAt);
    });
  }, [telemetry?.users, userSearch, userFilter, userSort]);

  const openEditUser = (u: AdminUserTelemetry) => {
    setEditingUser(u);
    setEditDisplayName(u.displayName);
    setEditRole(u.role);
    setEditStatus(u.status || 'active');
    setEditStatusReason(u.statusReason || '');
    setCreditMode('delta');
    setCreditAmountInput('');
    setCreditNoteInput('');
    setResetPasswordInput('');
    setShowResetPassword(false);
  };

  const handleSaveUserMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setSavingUserMeta(true);
    try {
      const res = await api.adminUpdateUser(editingUser.id, {
        displayName: editDisplayName.trim() || editingUser.displayName,
        role: editRole,
        status: editStatus,
        statusReason: editStatus === 'active' ? '' : editStatusReason.trim(),
      });
      setEditingUser((prev) =>
        prev
          ? {
              ...prev,
              displayName: res.user.displayName,
              role: res.user.role,
              isAdmin: res.user.isAdmin,
              status: res.user.status || editStatus,
              statusReason: res.statusReason,
            }
          : null
      );
      pushToast('Account settings updated.', 'success');
      void loadTelemetry();
    } catch (err) {
      pushToast((err as Error).message || 'Could not update account settings.', 'error');
    } finally {
      setSavingUserMeta(false);
    }
  };

  const handleApplyCredits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    const raw = Number(creditAmountInput);
    if (!Number.isFinite(raw)) {
      pushToast('Enter a valid credit amount.', 'warning');
      return;
    }
    if (creditMode === 'delta' && raw === 0) {
      pushToast('Enter a non-zero adjustment.', 'warning');
      return;
    }
    if (creditMode === 'exact' && raw < 0) {
      pushToast('Balance cannot be negative.', 'warning');
      return;
    }
    setSavingCredits(true);
    try {
      const res = await api.adminAdjustUserCredits(
        editingUser.id,
        creditMode === 'exact'
          ? { balanceCredits: raw, note: creditNoteInput.trim() || undefined }
          : { deltaCredits: raw, note: creditNoteInput.trim() || undefined }
      );
      setEditingUser((prev) => (prev ? { ...prev, balanceCredits: res.balanceCredits } : null));
      setCreditAmountInput('');
      setCreditNoteInput('');
      pushToast(`Credit balance updated to ${formatCredits(res.balanceCredits)} cr.`, 'success');
      void loadTelemetry();
    } catch (err) {
      pushToast((err as Error).message || 'Could not adjust credits.', 'error');
    } finally {
      setSavingCredits(false);
    }
  };

  const handleResetUserPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    if (resetPasswordInput.length < 8) {
      pushToast('Password must be at least 8 characters.', 'warning');
      return;
    }
    setSavingPassword(true);
    try {
      await api.adminUpdateUser(editingUser.id, { newPassword: resetPasswordInput });
      setResetPasswordInput('');
      setShowResetPassword(false);
      pushToast('Password updated and active sessions signed out.', 'success');
    } catch (err) {
      pushToast((err as Error).message || 'Could not reset password.', 'error');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleDeleteUserAccount = async (target: AdminUserTelemetry) => {
    setDeletingUser(true);
    try {
      await api.adminDeleteUser(target.id);
      if (editingUser?.id === target.id) setEditingUser(null);
      setDeleteUserTarget(null);
      pushToast(`Deleted account ${target.email}.`, 'info');
      void loadTelemetry();
    } catch (err) {
      pushToast((err as Error).message || 'Could not delete account.', 'error');
    } finally {
      setDeletingUser(false);
    }
  };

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
          This dashboard is restricted to accounts listed in ADMIN_EMAILS or assigned the admin role.
        </p>
      </div>
    );
  }

  const ov = telemetry?.overview;
  const maxDailyMs = Math.max(1, ...(telemetry?.recentActivity || []).map((d) => d.durationMs));
  const isRefreshing = tab === 'telemetry' ? telemetryLoading : feedbackLoading;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            Admin Dashboard
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            User telemetry, credit balances, study use time, Shared Library publishing, and beta feedback.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setView('marketplace')}
            className="btn-glass inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-medium text-[var(--text-primary)]"
          >
            <BookOpen className="h-3.5 w-3.5 text-[var(--accent-text)]" />
            Shared Library
            <ArrowUpRight className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          </button>
          <button
            type="button"
            onClick={() => {
              void loadTelemetry();
              void loadItems();
            }}
            className="btn-glass inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-medium text-[var(--text-primary)]"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Section Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <LiquidSegmented<AdminTab>
          ariaLabel="Admin section"
          circular
          size="sm"
          tone="accent"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'telemetry', label: 'Telemetry & Users' },
            {
              value: 'feedback',
              label:
                ov && ov.openFeedbackCount > 0
                  ? `Feedback Inbox (${ov.openFeedbackCount})`
                  : 'Feedback Inbox',
            },
          ]}
        />
      </div>

      {tab === 'telemetry' ? (
        telemetryLoading && !telemetry ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[0, 1, 2, 3].map((idx) => (
                <div key={idx} className="glass-panel h-28 animate-pulse rounded-2xl p-5" />
              ))}
            </div>
            <div className="glass-panel h-64 animate-pulse rounded-2xl" />
          </div>
        ) : telemetryError && !telemetry ? (
          <div className="glass-panel rounded-2xl p-8 text-center space-y-3">
            <p className="text-sm text-[var(--state-due)]">{telemetryError}</p>
            <button
              type="button"
              onClick={() => void loadTelemetry()}
              className="btn-glass rounded-full px-4 py-2 text-xs font-medium"
            >
              Try again
            </button>
          </div>
        ) : telemetry && ov ? (
          <div className="space-y-5">
            {/* 4 KPI Summary Cards */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="glass-panel rounded-2xl p-5 space-y-1.5">
                <div className="text-xs font-medium text-[var(--text-muted)]">Registered Users</div>
                <div className="font-mono text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
                  {ov.totalUsers}
                </div>
                <div className="text-xs text-[var(--text-secondary)] tabular-nums">
                  {ov.activeUsers7d} active (7d) · {ov.eduVerifiedUsers} .edu
                </div>
              </div>

              <div className="glass-panel rounded-2xl p-5 space-y-1.5">
                <div className="text-xs font-medium text-[var(--text-muted)]">Credits Held</div>
                <div className="font-mono text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
                  {formatCredits(ov.totalCreditsBalance)} cr
                </div>
                <div className="text-xs text-[var(--text-secondary)] tabular-nums">
                  {formatCredits(ov.totalCreditsSpent)} spent · {formatCredits(ov.totalCreditsPurchased)} bought
                </div>
              </div>

              <div className="glass-panel rounded-2xl p-5 space-y-1.5">
                <div className="text-xs font-medium text-[var(--text-muted)]">Total Use Time</div>
                <div className="font-mono text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
                  {formatDuration(ov.totalStudyDurationMs)}
                </div>
                <div className="text-xs text-[var(--text-secondary)] tabular-nums">
                  {ov.totalStudySessions} sessions · {ov.totalQuestionsAnswered} items
                </div>
              </div>

              <div className="glass-panel rounded-2xl p-5 space-y-1.5">
                <div className="text-xs font-medium text-[var(--text-muted)]">Library &amp; AI Usage</div>
                <div className="font-mono text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
                  {(ov.totalQuestions + ov.totalCards + ov.totalFrqs).toLocaleString()} items
                </div>
                <div className="text-xs text-[var(--text-secondary)] tabular-nums">
                  {ov.totalDocuments} PDFs · ${ov.llmTotalCostUsd.toFixed(2)} AI ({ov.llmTotalCalls} calls)
                </div>
              </div>
            </div>

            {/* 14-day Usage & Platform Summary */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
              <section className="glass-panel rounded-2xl p-5 lg:col-span-7 flex flex-col justify-between gap-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <div>
                    <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
                      14-Day Study Activity
                    </h2>
                    <p className="text-xs text-[var(--text-muted)]">
                      Daily active study duration across all user workspaces
                    </p>
                  </div>
                  <div className="font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                    {ov.activeUsers30d} active (30d)
                  </div>
                </div>

                <div className="flex h-36 items-end gap-1.5 pt-2">
                  {telemetry.recentActivity.map((day) => {
                    const heightPct =
                      day.durationMs > 0
                        ? Math.max(8, Math.round((day.durationMs / maxDailyMs) * 100))
                        : 3;
                    const shortLabel = day.date.slice(5);
                    return (
                      <div
                        key={day.date}
                        title={`${day.date}: ${formatDuration(day.durationMs)} · ${day.sessions} sessions · ${day.activeUsers} users`}
                        className="group flex flex-1 flex-col items-center gap-1.5 h-full justify-end"
                      >
                        <div className="flex w-full flex-1 items-end">
                          <div
                            className={`w-full rounded-t-md transition-opacity ${
                              day.durationMs > 0
                                ? 'bg-[var(--accent)] opacity-85 group-hover:opacity-100'
                                : 'bg-[var(--glass-line)]'
                            }`}
                            style={{ height: `${heightPct}%` }}
                          />
                        </div>
                        <span className="font-mono text-[9.5px] text-[var(--text-muted)] tabular-nums">
                          {shortLabel.slice(3)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>

              <section className="glass-panel rounded-2xl p-5 lg:col-span-5 space-y-3">
                <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
                  Platform Snapshot
                </h2>
                <div className="divide-y divide-[var(--glass-line)] text-xs">
                  <div className="flex items-center justify-between py-2">
                    <span className="text-[var(--text-secondary)]">Workspaces</span>
                    <span className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
                      {ov.totalWorkspaces}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <span className="text-[var(--text-secondary)]">Study items (MCQ / Card / FRQ)</span>
                    <span className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
                      {ov.totalQuestions} / {ov.totalCards} / {ov.totalFrqs}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <span className="text-[var(--text-secondary)]">PDFs &amp; pages ingested</span>
                    <span className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
                      {ov.totalDocuments} docs · {ov.totalPdfPages} pp
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <span className="text-[var(--text-secondary)]">Chapter jobs (done / failed)</span>
                    <span className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
                      {ov.doneIngestionJobs} / {ov.failedIngestionJobs}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <span className="text-[var(--text-secondary)]">Shared Library sets</span>
                    <button
                      type="button"
                      onClick={() => setView('marketplace')}
                      className="inline-flex items-center gap-1 font-mono font-medium tabular-nums text-[var(--accent-text)] hover:underline"
                    >
                      {ov.totalLibrarySets} sets · Publish
                    </button>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <span className="text-[var(--text-secondary)]">Open feedback reports</span>
                    <button
                      type="button"
                      onClick={() => setTab('feedback')}
                      className="inline-flex items-center gap-1 font-mono font-medium tabular-nums text-[var(--accent-text)] hover:underline"
                    >
                      {ov.openFeedbackCount} open
                    </button>
                  </div>
                </div>
              </section>
            </div>

            {/* Users Telemetry Table */}
            <section className="glass-panel rounded-2xl overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--glass-line)] px-5 py-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
                    Users ({filteredUsers.length})
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    Credit balances, active study time, content volume, and last activity
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative min-w-[200px]">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                    <input
                      type="search"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Filter name or email..."
                      className="glass-input w-full rounded-full py-1.5 pl-8 pr-3 text-xs"
                    />
                  </div>
                  <select
                    aria-label="Filter users"
                    value={userFilter}
                    onChange={(e) => setUserFilter(e.target.value as UserFilterKey)}
                    className="glass-input rounded-full px-3 py-1.5 text-xs"
                  >
                    <option value="all">All users</option>
                    <option value="active">Active</option>
                    <option value="restricted">Suspended / Banned</option>
                    <option value="admin">Admins</option>
                    <option value="edu">.edu verified</option>
                  </select>
                  <select
                    aria-label="Sort users"
                    value={userSort}
                    onChange={(e) => setUserSort(e.target.value as UserSortKey)}
                    className="glass-input rounded-full px-3 py-1.5 text-xs"
                  >
                    <option value="active">Sort: Last active</option>
                    <option value="time">Sort: Use time</option>
                    <option value="credits">Sort: Credits</option>
                    <option value="newest">Sort: Newest</option>
                  </select>
                </div>
              </div>

              {filteredUsers.length === 0 ? (
                <div className="px-6 py-10 text-center text-sm text-[var(--text-muted)]">
                  {telemetry.users.length === 0
                    ? 'No user accounts have registered yet.'
                    : 'No users match the current filter.'}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[820px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--glass-line)] text-[11px] font-medium text-[var(--text-muted)]">
                        <th className="px-5 py-3">User</th>
                        <th className="px-4 py-3 text-right">Credits</th>
                        <th className="px-4 py-3 text-right">Use Time</th>
                        <th className="px-4 py-3 text-right">Activity</th>
                        <th className="px-4 py-3 text-right">Content</th>
                        <th className="px-4 py-3 text-right">Last Active</th>
                        <th className="px-5 py-3 text-right">Manage</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--glass-line)]">
                      {filteredUsers.map((u) => {
                        const metaParts: string[] = [u.email];
                        if (u.isAdmin) metaParts.push('Admin');
                        if (u.eduEmailVerified) metaParts.push('.edu');
                        else if (u.emailVerified) metaParts.push('Verified');
                        const accountStatus = u.status || 'active';

                        return (
                          <tr
                            key={u.id}
                            className="transition-colors hover:bg-[var(--bg-subtle)]/40"
                          >
                            <td className="px-5 py-3">
                              <div className="flex items-center gap-2">
                                <span className="font-medium text-[var(--text-primary)]">
                                  {u.displayName}
                                </span>
                                {accountStatus === 'banned' && (
                                  <span className="text-[11px] font-medium text-[var(--state-due)]">
                                    · Banned
                                  </span>
                                )}
                                {accountStatus === 'suspended' && (
                                  <span className="text-[11px] font-medium text-[var(--state-learning)]">
                                    · Suspended
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)]">
                                {metaParts.join(' · ')}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">
                              <div className="font-semibold text-[var(--text-primary)]">
                                {formatCredits(u.balanceCredits)} cr
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)]">
                                {formatCredits(u.creditsSpent)} spent
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">
                              <div className="font-medium text-[var(--text-primary)]">
                                {formatDuration(u.studyDurationMs)}
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)]">
                                {u.studySessions} sess
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">
                              <div className="text-[var(--text-primary)]">{u.itemsAnswered} items</div>
                              <div className="text-[11px] text-[var(--text-muted)]">
                                {u.accuracyPct !== null ? `${u.accuracyPct}% acc` : '—'}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">
                              <div className="text-[var(--text-primary)]">
                                {u.questionCount + u.cardCount + u.frqCount} items
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)]">
                                {u.workspaceCount} ws · {u.documentCount} PDF
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">
                              <div className="text-[var(--text-primary)]">
                                {formatRelativeTime(u.lastActiveAt)}
                              </div>
                              <div className="text-[11px] text-[var(--text-muted)]">
                                Joined {new Date(u.createdAt).toLocaleDateString()}
                              </div>
                            </td>
                            <td className="px-5 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => openEditUser(u)}
                                aria-label={`Edit account ${u.email}`}
                                className="btn-glass inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-[var(--text-primary)]"
                              >
                                <Pencil className="h-3 w-3" />
                                Edit
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Permanent .edu Verification Log (anti-reuse) */}
            <section className="glass-panel rounded-2xl overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--glass-line)] px-5 py-4">
                <div>
                  <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
                    .edu Verification Log
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    Permanent audit log preventing .edu reuse even if an account is deleted
                  </p>
                </div>
                <div className="font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                  {(ov.eduLogsTotal ?? (telemetry.eduLogs || []).length)} recorded
                </div>
              </div>
              {!(telemetry.eduLogs && telemetry.eduLogs.length > 0) ? (
                <div className="p-6 text-center text-xs text-[var(--text-muted)]">
                  No .edu verifications logged yet.
                </div>
              ) : (
                <div className="max-h-72 overflow-auto">
                  <table className="w-full min-w-[680px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--glass-line)] text-[11px] font-medium text-[var(--text-muted)]">
                        <th className="px-5 py-2.5">.edu Email</th>
                        <th className="px-4 py-2.5">Account</th>
                        <th className="px-4 py-2.5">Method</th>
                        <th className="px-4 py-2.5 text-right">Bonus</th>
                        <th className="px-4 py-2.5">IP</th>
                        <th className="px-5 py-2.5 text-right">Verified</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--glass-line)]">
                      {telemetry.eduLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-[var(--bg-surface)]/45">
                          <td className="px-5 py-2.5">
                            <div className="font-medium text-[var(--text-primary)]">{log.eduEmail}</div>
                            {log.canonicalEduEmail !== log.eduEmail && (
                              <div className="text-[11px] text-[var(--text-muted)]">
                                canonical: {log.canonicalEduEmail}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="text-[var(--text-primary)]">
                              {log.userEmail || '—'}
                            </div>
                            <div className="text-[11px] text-[var(--text-muted)]">
                              {log.accountDeleted ? 'Deleted account (blocked from reuse)' : log.userDisplayName || 'Active account'}
                            </div>
                          </td>
                          <td className="px-4 py-2.5 text-[var(--text-secondary)]">
                            {log.verificationMethod === 'otp'
                              ? '6-digit code'
                              : log.verificationMethod === 'link'
                              ? 'Email link'
                              : 'Legacy record'}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[var(--text-primary)]">
                            +{log.creditsGranted} cr
                          </td>
                          <td className="px-4 py-2.5 font-mono text-[11px] text-[var(--text-muted)]">
                            {log.requestIp || '—'}
                          </td>
                          <td className="px-5 py-2.5 text-right font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                            {new Date(log.verifiedAt).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* AI & Ingestion Telemetry */}
            {telemetry.llmStages.length > 0 && (
              <section className="glass-panel rounded-2xl overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--glass-line)] px-5 py-4">
                  <div>
                    <h2 className="font-display text-base font-semibold text-[var(--text-primary)]">
                      AI Pipeline Telemetry
                    </h2>
                    <p className="text-xs text-[var(--text-muted)]">
                      Model call counts, token usage, latency, and estimated API spend
                    </p>
                  </div>
                  <div className="font-mono text-xs text-[var(--text-secondary)] tabular-nums">
                    {ov.llmTotalTokens.toLocaleString()} tokens · {ov.llmErrorCount} errors
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[680px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-[var(--glass-line)] text-[11px] font-medium text-[var(--text-muted)]">
                        <th className="px-5 py-2.5">Stage</th>
                        <th className="px-4 py-2.5">Model</th>
                        <th className="px-4 py-2.5 text-right">Calls</th>
                        <th className="px-4 py-2.5 text-right">Tokens (in / out)</th>
                        <th className="px-4 py-2.5 text-right">Avg Latency</th>
                        <th className="px-4 py-2.5 text-right">API Cost</th>
                        <th className="px-5 py-2.5 text-right">Errors</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--glass-line)]">
                      {telemetry.llmStages.map((row) => (
                        <tr
                          key={`${row.modelId}:${row.stage}`}
                          className="transition-colors hover:bg-[var(--bg-subtle)]/40"
                        >
                          <td className="px-5 py-2.5 font-mono text-[var(--text-primary)]">
                            {row.stage}
                          </td>
                          <td className="px-4 py-2.5 text-[var(--text-secondary)]">{row.modelId}</td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[var(--text-primary)]">
                            {row.calls}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                            {row.promptTokens.toLocaleString()} / {row.completionTokens.toLocaleString()}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                            {row.avgLatencyMs} ms
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[var(--text-primary)]">
                            ${row.estimatedCostUsd.toFixed(4)}
                          </td>
                          <td
                            className={`px-5 py-2.5 text-right font-mono tabular-nums ${
                              row.errorCount > 0
                                ? 'text-[var(--state-due)]'
                                : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {row.errorCount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>
        ) : null
      ) : (
        <div className="space-y-5">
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
              <div className="border-b border-[var(--glass-line)] px-4 py-2.5 text-xs font-medium text-[var(--text-muted)] tabular-nums">
                {items.length} report{items.length === 1 ? '' : 's'}
              </div>
              {feedbackLoading && items.length === 0 ? (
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
                      className="btn-primary rounded-full px-4 py-2 text-sm disabled:opacity-50"
                    >
                      {saving ? 'Saving...' : 'Save triage update'}
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {lightboxUrl && (
        <Portal>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Screenshot preview"
            className="fixed inset-0 flex items-center justify-center bg-[var(--modal-scrim)] p-6"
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

      {/* Edit User Account Modal */}
      <Modal
        open={Boolean(editingUser)}
        onClose={() => setEditingUser(null)}
        title={editingUser ? `Edit ${editingUser.displayName}` : 'Edit user account'}
        description={
          editingUser
            ? `${editingUser.email} · Balance: ${formatCredits(editingUser.balanceCredits)} cr`
            : undefined
        }
        size="md"
      >
        {editingUser && (
          <div className="space-y-6">
            {/* Credit Balance Adjustment */}
            <form onSubmit={(e) => void handleApplyCredits(e)} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    Credit balance
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] tabular-nums">
                    Current: {formatCredits(editingUser.balanceCredits)} cr ·{' '}
                    {formatCredits(editingUser.creditsSpent)} spent
                  </p>
                </div>
                <LiquidSegmented<'delta' | 'exact'>
                  ariaLabel="Credit adjustment mode"
                  circular
                  size="xs"
                  tone="accent"
                  value={creditMode}
                  onChange={setCreditMode}
                  options={[
                    { value: 'delta', label: 'Add / Subtract' },
                    { value: 'exact', label: 'Set exact' },
                  ]}
                />
              </div>

              {creditMode === 'delta' && (
                <div className="flex flex-wrap gap-1.5">
                  {[50, 100, 500, -50].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setCreditAmountInput(String(preset))}
                      className="btn-glass rounded-full px-3 py-1 font-mono text-xs tabular-nums text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      {preset > 0 ? `+${preset}` : preset} cr
                    </button>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <input
                  type="number"
                  step="0.01"
                  value={creditAmountInput}
                  onChange={(e) => setCreditAmountInput(e.target.value)}
                  placeholder={creditMode === 'delta' ? 'e.g. 100 or -25' : 'New balance (cr)'}
                  className="glass-input rounded-xl px-3.5 py-2 text-sm font-mono tabular-nums"
                />
                <input
                  type="text"
                  maxLength={120}
                  value={creditNoteInput}
                  onChange={(e) => setCreditNoteInput(e.target.value)}
                  placeholder="Optional ledger note"
                  className="glass-input rounded-xl px-3.5 py-2 text-sm"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingCredits || !creditAmountInput.trim()}
                  className="btn-primary rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-45"
                >
                  {savingCredits ? 'Applying...' : 'Apply credits'}
                </button>
              </div>
            </form>

            {/* Account Status, Name & Role */}
            <form
              onSubmit={(e) => void handleSaveUserMeta(e)}
              className="space-y-3 border-t border-[var(--glass-line)] pt-5"
            >
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Account status &amp; details
              </h3>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block space-y-1 text-xs font-medium text-[var(--text-secondary)]">
                  <span>Display name</span>
                  <input
                    type="text"
                    maxLength={60}
                    value={editDisplayName}
                    onChange={(e) => setEditDisplayName(e.target.value)}
                    className="glass-input w-full rounded-xl px-3 py-2 text-sm"
                  />
                </label>

                <label className="block space-y-1 text-xs font-medium text-[var(--text-secondary)]">
                  <span>Role</span>
                  <select
                    value={editRole}
                    disabled={editingUser.id === user.id}
                    onChange={(e) => setEditRole(e.target.value as UserRole)}
                    className="glass-input w-full rounded-xl px-3 py-2 text-sm disabled:opacity-50"
                  >
                    <option value="user">Learner</option>
                    <option value="admin">Admin</option>
                  </select>
                </label>
              </div>

              <div className="space-y-2">
                <span className="block text-xs font-medium text-[var(--text-secondary)]">
                  Account status
                </span>
                <LiquidSegmented<UserAccountStatus>
                  ariaLabel="Account status"
                  circular
                  size="sm"
                  tone={
                    editStatus === 'banned'
                      ? 'neutral'
                      : editStatus === 'suspended'
                      ? 'learning'
                      : 'accent'
                  }
                  value={editStatus}
                  onChange={(next) => {
                    if (editingUser.id === user.id && next !== 'active') {
                      pushToast('You cannot suspend or ban your own admin account.', 'warning');
                      return;
                    }
                    setEditStatus(next);
                  }}
                  options={[
                    { value: 'active', label: 'Active' },
                    { value: 'suspended', label: 'Suspended' },
                    { value: 'banned', label: 'Banned' },
                  ]}
                />
                {editStatus !== 'active' && (
                  <input
                    type="text"
                    maxLength={240}
                    value={editStatusReason}
                    onChange={(e) => setEditStatusReason(e.target.value)}
                    placeholder={
                      editStatus === 'banned'
                        ? 'Ban reason shown on sign-in attempt (optional)'
                        : 'Suspension reason shown on sign-in attempt (optional)'
                    }
                    className="glass-input w-full rounded-xl px-3.5 py-2 text-sm"
                  />
                )}
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingUserMeta}
                  className="btn-primary rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-45"
                >
                  {savingUserMeta ? 'Saving...' : 'Save account settings'}
                </button>
              </div>
            </form>

            {/* Password Reset */}
            <form
              onSubmit={(e) => void handleResetUserPassword(e)}
              className="space-y-3 border-t border-[var(--glass-line)] pt-5"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                    <KeyRound className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                    Reset password
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
                    Sets a new password immediately and signs out existing sessions.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type={showResetPassword ? 'text' : 'password'}
                  minLength={8}
                  maxLength={200}
                  value={resetPasswordInput}
                  onChange={(e) => setResetPasswordInput(e.target.value)}
                  placeholder="New password (8+ characters)"
                  className="glass-input min-w-[200px] flex-1 rounded-xl px-3.5 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowResetPassword((v) => !v)}
                  className="btn-glass rounded-full px-3 py-2 text-xs font-medium text-[var(--text-secondary)]"
                >
                  {showResetPassword ? 'Hide' : 'Show'}
                </button>
                <button
                  type="submit"
                  disabled={savingPassword || resetPasswordInput.length < 8}
                  className="btn-glass rounded-full px-4 py-2 text-xs font-semibold text-[var(--text-primary)] disabled:opacity-45"
                >
                  {savingPassword ? 'Updating...' : 'Reset password'}
                </button>
              </div>
            </form>

            {/* Delete Account */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--glass-line)] pt-5">
              <div>
                <h3 className="text-sm font-semibold text-[var(--state-due)]">Delete account</h3>
                <p className="text-xs text-[var(--text-muted)]">
                  Permanently removes this user, their workspaces, study logs, and credit history.
                </p>
              </div>
              <button
                type="button"
                disabled={editingUser.id === user.id || deletingUser}
                onClick={() => setDeleteUserTarget(editingUser)}
                className="btn-glass inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-[var(--state-due)] hover:bg-red-500/15 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete account
              </button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteUserTarget)}
        title="Delete user account"
        message={`Permanently delete ${deleteUserTarget?.email || 'this account'} and all of their workspaces, questions, study history, and credits? This cannot be undone.`}
        confirmLabel={deletingUser ? 'Deleting...' : 'Delete account'}
        destructive
        onConfirm={() => {
          if (deleteUserTarget) void handleDeleteUserAccount(deleteUserTarget);
        }}
        onCancel={() => setDeleteUserTarget(null)}
      />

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
