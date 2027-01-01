import React from 'react';
import { Coins } from 'lucide-react';
import type { AppView } from '../core/types';
import { useOsmosis } from '../context/OsmosisContext';
import { requestOpenBilling } from '../core/version';
import { PWAInstallButton } from './PWAInstallButton';
import { OsmosisLogo } from './ui/OsmosisLogo';
import { Z_HEADER } from './ui/Portal';

const VIEW_LABELS: Record<AppView, string> = {
  dashboard: 'Overview',
  study: 'Study',
  frq: 'Free Response',
  flashcards: 'Key-Point Cards',
  library: 'Question Bank',
  marketplace: 'Shared Library',
  statistics: 'Statistics',
  settings: 'Settings',
  admin: 'Admin Dashboard',
};

export function TopBar() {
  const {
    view,
    activeWorkspace,
    user,
    isOnline,
    syncStatus,
    pendingMutationCount,
    syncNow,
  } = useOsmosis();

  const isOffline = !isOnline || (Boolean(user) && syncStatus === 'offline');
  const syncText = isOffline
    ? pendingMutationCount > 0 && user
      ? `Offline · ${pendingMutationCount} queued`
      : 'Offline'
    : syncStatus === 'syncing'
    ? 'Syncing'
    : syncStatus === 'synced'
    ? pendingMutationCount > 0
      ? `${pendingMutationCount} queued`
      : 'Synced'
    : 'Local';

  const canRetrySync = Boolean(user) && isOnline && (syncStatus === 'offline' || pendingMutationCount > 0);

  return (
    <header
      className="glass-chrome sticky top-0 hidden h-14 items-center justify-between gap-3 border-b border-[var(--glass-line)] px-4 sm:px-6 xl:flex shrink-0"
      style={{ zIndex: Z_HEADER }}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <OsmosisLogo size={22} className="shrink-0 xl:hidden" />

        <div className="flex min-w-0 items-baseline gap-2 text-[13px]">
          <span className="hidden truncate text-[var(--text-muted)] xl:inline">{activeWorkspace.name}</span>
          <span className="hidden text-[var(--text-muted)]/60 xl:inline" aria-hidden="true">/</span>
          <h1 className="font-display truncate text-[15px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            {VIEW_LABELS[view]}
          </h1>
          <span className="hidden text-xs text-[var(--text-muted)]/60 md:inline" aria-hidden="true">·</span>
          {canRetrySync ? (
            <button
              type="button"
              onClick={() => void syncNow()}
              title="Retry syncing queued changes"
              className="hidden text-[12px] text-[var(--state-learning)] hover:underline md:inline whitespace-nowrap"
            >
              {syncText}
            </button>
          ) : (
            <span
              className={`hidden text-[12px] md:inline whitespace-nowrap ${
                isOffline ? 'text-[var(--state-learning)]' : 'text-[var(--text-muted)]'
              }`}
            >
              {syncText}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {user && (
          <button
            type="button"
            onClick={requestOpenBilling}
            className="btn-glass inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
          >
            <Coins className="h-3.5 w-3.5 text-[var(--accent-text)]" />
            <span className="hidden sm:inline">Credits</span>
          </button>
        )}
        <div className="hidden xl:inline-flex">
          <PWAInstallButton variant="compact" />
        </div>
      </div>
    </header>
  );
}
