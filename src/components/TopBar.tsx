import React from 'react';
import { Menu, Play } from 'lucide-react';
import type { AppView } from '../core/types';
import { useOsmosis } from '../context/OsmosisContext';
import { Z_HEADER } from './ui/Portal';

const VIEW_LABELS: Record<AppView, string> = {
  dashboard: 'Overview',
  study: 'Study',
  frq: 'FRQ Practice',
  flashcards: 'Key-Point Cards',
  library: 'Question Bank',
  insights: 'Knowledge Map',
  statistics: 'Statistics',
  settings: 'Settings',
  admin: 'Admin Inbox',
};

export function TopBar({ onOpenMenu }: { onOpenMenu: () => void }) {
  const { view, activeWorkspace, syncStatus, openRunSetup } = useOsmosis();

  const syncText =
    syncStatus === 'syncing'
      ? 'Syncing'
      : syncStatus === 'synced'
      ? 'Synced'
      : syncStatus === 'offline'
      ? 'Offline'
      : 'Local';

  return (
    <header
      className="glass-chrome sticky top-0 flex h-14 items-center justify-between gap-3 border-b border-[var(--glass-line)] px-4 sm:px-6 shrink-0"
      style={{ zIndex: Z_HEADER }}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label="Open navigation menu"
          className="btn-glass inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--text-secondary)] lg:hidden"
        >
          <Menu className="h-4 w-4" />
        </button>
        <div className="flex min-w-0 items-baseline gap-2 text-[13px]">
          <span className="hidden truncate text-[var(--text-muted)] sm:inline">{activeWorkspace.name}</span>
          <span className="hidden text-[var(--text-muted)]/60 sm:inline" aria-hidden="true">/</span>
          <h1 className="font-display truncate text-[15px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            {VIEW_LABELS[view]}
          </h1>
          <span className="hidden text-xs text-[var(--text-muted)]/60 md:inline" aria-hidden="true">·</span>
          <span className="hidden text-[12px] text-[var(--text-muted)] md:inline whitespace-nowrap">{syncText}</span>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        {view !== 'study' && (
          <button
            type="button"
            data-tour="start-review"
            onClick={() => openRunSetup()}
            className="btn-primary inline-flex h-8 items-center gap-1.5 whitespace-nowrap shrink-0 px-3 text-xs"
          >
            <Play className="h-3 w-3 fill-current" />
            <span>Start review</span>
          </button>
        )}
      </div>
    </header>
  );
}
