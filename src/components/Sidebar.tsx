import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Check,
  ChevronsUpDown,
  Cloud,
  CloudOff,
  Coins,
  FileText,
  FolderPlus,
  HardDrive,
  Inbox,
  Layers,
  LayoutDashboard,
  LogIn,
  LogOut,
  Monitor,
  Moon,
  Pencil,
  Play,
  RefreshCw,
  Settings,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type { AppView, ThemeMode } from '../core/types';
import { useOsmosis } from '../context/OsmosisContext';
import { AnchoredPopover } from './ui/AnchoredPopover';
import { PromptDialog } from './ui/PromptDialog';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { OsmosisLogo } from './ui/OsmosisLogo';
import { altModAriaLabel, altModLabel, getShortcutDigit } from '../core/platform';
import {
  APP_RELEASE_LABEL,
  VERSION_VISIBILITY_EVENT,
  readHideVersion,
  requestOpenBilling,
  requestOpenChangelog,
} from '../core/version';
import { Z_DRAWER } from './ui/Portal';

type NavSection = 'Study' | 'Content' | 'System';
type NavEntry = {
  id: AppView;
  label: string;
  section: NavSection;
  icon: React.ComponentType<{ className?: string }>;
};

const NAV_SECTIONS: NavSection[] = ['Study', 'Content', 'System'];

const BASE_NAV_ITEMS: NavEntry[] = [
  { id: 'dashboard', label: 'Overview', section: 'Study', icon: LayoutDashboard },
  { id: 'study', label: 'Active session', section: 'Study', icon: Play },
  { id: 'frq', label: 'Free Response', section: 'Study', icon: FileText },
  { id: 'flashcards', label: 'Key-Point Cards', section: 'Study', icon: Layers },
  { id: 'library', label: 'Question Bank', section: 'Content', icon: BookOpen },
  { id: 'statistics', label: 'Statistics', section: 'System', icon: BarChart3 },
  { id: 'settings', label: 'Settings', section: 'System', icon: Settings },
  { id: 'admin', label: 'Admin Inbox', section: 'System', icon: Inbox },
];

interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({ mobileOpen, onCloseMobile }: SidebarProps) {
  const {
    view,
    setView,
    workspaces,
    activeWorkspace,
    switchWorkspace,
    createWorkspace,
    renameWorkspace,
    deleteWorkspace,
    themeMode,
    setThemeMode,
    user,
    isOnline,
    syncStatus,
    pendingMutationCount,
    openAuthModal,
    logoutAccount,
  } = useOsmosis();

  const [menuOpen, setMenuOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [hideVersion, setHideVersion] = useState<boolean>(() => readHideVersion());
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true
  );
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = (e: MediaQueryListEvent) => {
      setIsDesktop(e.matches);
      setMenuOpen(false);
    };
    setIsDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!isDesktop && !mobileOpen) {
      setMenuOpen(false);
    }
  }, [isDesktop, mobileOpen]);

  useEffect(() => {
    const onVis = (e: Event) => {
      const detail = (e as CustomEvent<{ hidden?: boolean }>).detail;
      setHideVersion(Boolean(detail?.hidden));
    };
    window.addEventListener(VERSION_VISIBILITY_EVENT, onVis);
    return () => window.removeEventListener(VERSION_VISIBILITY_EVENT, onVis);
  }, []);

  const navItems = BASE_NAV_ITEMS.filter((item) => {
    if (item.id === 'study') return Boolean(activeWorkspace.activeDraft) || view === 'study';
    if (item.id === 'frq') return activeWorkspace.settings.frqEnabled !== false;
    if (item.id === 'admin') return Boolean(user?.isAdmin);
    return true;
  });

  const handleNav = (id: AppView) => {
    setView(id);
    onCloseMobile();
  };

  const modLabel = altModLabel();
  const modAria = altModAriaLabel();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.metaKey || e.ctrlKey) return;
      const digit = getShortcutDigit(e);
      if (digit === null) return;
      const idx = digit - 1;
      if (idx >= 0 && idx < navItems.length) {
        e.preventDefault();
        setView(navItems[idx].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [setView, navItems]);

  const effectiveOffline = !isOnline || syncStatus === 'offline';

  const syncLabel = effectiveOffline
    ? pendingMutationCount > 0 && user
      ? `Offline · ${pendingMutationCount} queued`
      : 'Offline'
    : syncStatus === 'syncing'
    ? 'Syncing...'
    : syncStatus === 'synced'
    ? 'Synced'
    : 'Local guest';

  const SyncIcon = effectiveOffline
    ? CloudOff
    : syncStatus === 'syncing'
    ? RefreshCw
    : syncStatus === 'synced'
    ? Cloud
    : HardDrive;

  const content = (
    <div className="glass-chrome flex h-full flex-col text-[var(--text-primary)]">
      {/* Brand header */}
      <div className="flex h-14 items-center justify-between border-b border-[var(--glass-line)] px-4 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => handleNav('dashboard')}
            className="flex items-center gap-2.5 min-w-0 text-left transition-opacity hover:opacity-90"
          >
            <OsmosisLogo size={28} className="shrink-0" />
            <span className="font-display text-[17px] font-semibold tracking-[-0.025em] truncate">
              Osmosis
            </span>
          </button>
          {!hideVersion && (
            <button
              type="button"
              data-tour="version-trigger"
              onClick={() => requestOpenChangelog('changelog')}
              title="Open changelog, tours, and feedback"
              className="shrink-0 font-mono text-[10px] text-[var(--text-muted)] transition-colors hover:text-[var(--accent-text)] whitespace-nowrap"
            >
              {APP_RELEASE_LABEL}
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Grouped primary navigation dock */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Primary navigation">
        {NAV_SECTIONS.map((section) => {
          const items = navItems.filter((item) => item.section === section);
          if (!items.length) return null;
          return (
            <div key={section} className="space-y-1">
              <div className="px-2.5 pb-1 text-[11px] font-medium tracking-[0.04em] text-[var(--text-muted)]/85">
                {section}
              </div>
              {items.map(({ id, label, icon: Icon }) => {
                const active = view === id;
                const flatIdx = navItems.findIndex((x) => x.id === id);
                return (
                  <button
                    key={id}
                    type="button"
                    data-tour={`nav-${id}`}
                    onClick={() => handleNav(id)}
                    aria-current={active ? 'page' : undefined}
                    className={`group flex w-full items-center gap-2.5 border px-2.5 py-2 text-[13px] font-medium transition-colors duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent)] ${
                      active
                        ? 'nav-item-active'
                        : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/60 hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 transition-colors ${
                        active
                          ? 'text-[var(--accent-text)]'
                          : 'text-[var(--text-muted)] group-hover:text-[var(--text-primary)]'
                      }`}
                    />
                    <span className="truncate">{label}</span>
                    {id === 'study' && activeWorkspace.activeDraft ? (
                      <span className="ml-auto font-mono text-[11px] tabular-nums text-[var(--accent-text)]">
                        {activeWorkspace.activeDraft.cursor + 1}/{activeWorkspace.activeDraft.items.length}
                      </span>
                    ) : (
                      <span
                        aria-hidden="true"
                        title={`${modAria}+${flatIdx + 1}`}
                        className="ml-auto hidden font-mono text-[10px] text-[var(--text-muted)]/75 opacity-0 transition-opacity group-hover:opacity-100 lg:inline"
                      >
                        {modLabel}{flatIdx + 1}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* Bottom workspace + profile trigger */}
      <div className="border-t border-[var(--glass-line)] p-3 shrink-0">
        <button
          ref={triggerRef}
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          className="flex w-full items-center gap-2.5 rounded-lg border border-transparent px-2.5 py-2 text-left transition-colors hover:border-[var(--glass-line)] hover:bg-[var(--bg-subtle)]/70"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--glass-line)] bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--text-primary)] uppercase">
            {(user?.displayName || user?.email || activeWorkspace.name || 'G').slice(0, 1)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[13px] font-medium text-[var(--text-primary)]">
              {activeWorkspace.name}
            </div>
            <div
              className={`flex items-center gap-1.5 text-[11px] ${
                effectiveOffline ? 'text-[var(--state-learning)]' : 'text-[var(--text-muted)]'
              }`}
            >
              <SyncIcon className={`h-3 w-3 shrink-0 ${!effectiveOffline && syncStatus === 'syncing' ? 'animate-spin' : ''}`} />
              <span className="truncate">
                {user
                  ? effectiveOffline
                    ? syncLabel
                    : user.displayName || user.email
                  : syncLabel}
              </span>
            </div>
          </div>
          <ChevronsUpDown className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
        </button>

        <AnchoredPopover
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          anchorRef={triggerRef}
          side="top"
          align="start"
          minWidth={268}
          maxHeight={420}
        >
          <div className="p-2" role="menu">
            <div className="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]">
              Workspaces
            </div>
            <div className="space-y-0.5 max-h-40 overflow-y-auto">
              {workspaces.map((ws) => {
                const isActive = ws.id === activeWorkspace.id;
                return (
                  <div
                    key={ws.id}
                    className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm ${
                      isActive ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] font-medium' : 'hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        switchWorkspace(ws.id);
                        setMenuOpen(false);
                        onCloseMobile();
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                    >
                      <Check className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'opacity-100' : 'opacity-0'}`} />
                      <span className="truncate">{ws.name}</span>
                      <span className="ml-auto font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        {ws.questions.length}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Rename ${ws.name}`}
                      onClick={() => {
                        setMenuOpen(false);
                        onCloseMobile();
                        setRenameTarget({ id: ws.id, name: ws.name });
                      }}
                      className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    {workspaces.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Delete ${ws.name}`}
                        onClick={() => {
                          setMenuOpen(false);
                          onCloseMobile();
                          setDeleteTarget({ id: ws.id, name: ws.name });
                        }}
                        className="rounded p-1 text-[var(--text-muted)] hover:bg-red-500/15 hover:text-[var(--state-due)]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onCloseMobile();
                setCreateOpen(true);
              }}
              className="mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <FolderPlus className="h-4 w-4 shrink-0" />
              New workspace
            </button>

            <div className="my-2 border-t border-[var(--glass-line)]" />

            <div className="px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]">
              Appearance
            </div>
            <div className="grid grid-cols-3 gap-1 px-1">
              {([
                { id: 'dark', label: 'Dark', Icon: Moon },
                { id: 'light', label: 'Light', Icon: Sun },
                { id: 'system', label: 'System', Icon: Monitor },
              ] as Array<{ id: ThemeMode; label: string; Icon: React.ComponentType<{ className?: string }> }>).map(
                ({ id, label, Icon }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setThemeMode(id)}
                    aria-pressed={themeMode === id}
                    className={`flex min-w-0 items-center justify-center gap-1 rounded-md border px-1 py-1.5 text-[11px] font-medium transition-colors sm:text-xs ${
                      themeMode === id
                        ? 'border-[var(--glass-line-hover)] bg-[var(--bg-hover)] text-[var(--text-primary)]'
                        : 'border-transparent text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{label}</span>
                  </button>
                )
              )}
            </div>

            <div className="my-2 border-t border-[var(--glass-line)]" />

            {user ? (
              <div className="space-y-1">
                <div className="px-2 py-1 text-xs text-[var(--text-muted)] truncate">{user.email}</div>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onCloseMobile();
                    requestOpenBilling();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                >
                  <Coins className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
                  AI credits &amp; plans
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onCloseMobile();
                    void logoutAccount();
                  }}
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] text-[var(--state-due)] hover:bg-red-500/10"
                >
                  <LogOut className="h-4 w-4 shrink-0" />
                  Sign out
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onCloseMobile();
                  openAuthModal('login');
                }}
                className="btn-primary flex w-full items-center justify-center gap-2 px-3 py-2 text-[13px]"
              >
                <LogIn className="h-4 w-4 shrink-0" />
                Sign in to sync
              </button>
            )}
          </div>
        </AnchoredPopover>
      </div>

    </div>
  );

  return (
    <>
      {isDesktop ? (
        <aside className="hidden w-[240px] shrink-0 border-r border-[var(--glass-line)] lg:block lg:sticky lg:top-0 lg:h-screen">
          {content}
        </aside>
      ) : (
        mobileOpen && (
          <div className="fixed inset-0 lg:hidden" style={{ zIndex: Z_DRAWER }}>
            <div
              className="fixed inset-0 bg-[var(--modal-scrim)]"
              aria-hidden="true"
              onClick={onCloseMobile}
            />
            <aside className="fixed inset-y-0 left-0 w-[268px] max-w-[85vw] border-r border-[var(--glass-line)]">
              {content}
            </aside>
          </div>
        )
      )}

      <PromptDialog
        open={createOpen}
        title="New workspace"
        label="Workspace name"
        placeholder="e.g. Organic Chemistry II"
        confirmLabel="Create"
        onConfirm={(name) => {
          createWorkspace(name);
          setCreateOpen(false);
        }}
        onCancel={() => setCreateOpen(false)}
      />

      <PromptDialog
        open={Boolean(renameTarget)}
        title="Rename workspace"
        label="New workspace name"
        defaultValue={renameTarget?.name || ''}
        confirmLabel="Rename"
        onConfirm={(name) => {
          if (renameTarget) renameWorkspace(renameTarget.id, name);
          setRenameTarget(null);
        }}
        onCancel={() => setRenameTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete workspace"
        message={`Delete "${deleteTarget?.name || ''}" and all of its questions, cards, and study history? This cannot be undone.`}
        confirmLabel="Delete workspace"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteWorkspace(deleteTarget.id);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  );
}
