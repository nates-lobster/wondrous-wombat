import React, { useEffect, useState } from 'react';
import { RefreshCw, WifiOff, CloudUpload } from 'lucide-react';
import { useOsmosis } from '../context/OsmosisContext';
import { applyPWAUpdate, getPWAState, subscribePWAState } from '../core/pwa';
import { Z_HEADER } from './ui/Portal';

export function OfflineSyncIndicator() {
  const { isOnline, user, syncStatus, pendingMutationCount, syncNow } = useOsmosis();
  const [pwa, setPwa] = useState(getPWAState);

  useEffect(() => subscribePWAState(setPwa), []);

  const showOffline = !isOnline || (Boolean(user) && syncStatus === 'offline');
  const showQueued = isOnline && Boolean(user) && pendingMutationCount > 0;
  const showUpdate = pwa.needRefresh;

  if (!showOffline && !showQueued && !showUpdate) {
    return null;
  }

  return (
    <div
      className="fixed bottom-24 left-4 flex flex-col gap-2 max-w-[calc(100vw-2rem)] sm:max-w-sm xl:bottom-4"
      style={{ zIndex: Z_HEADER }}
      role="status"
      aria-live="polite"
    >
      {showUpdate && (
        <div className="glass-overlay flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
          <RefreshCw className="h-3.5 w-3.5 shrink-0 text-[var(--state-consolidating)]" />
          <span className="min-w-0 flex-1">A newer version of Osmosis is ready.</span>
          <button
            type="button"
            onClick={() => void applyPWAUpdate()}
            className="btn-primary shrink-0 px-2.5 py-1 text-[11px]"
          >
            Reload
          </button>
        </div>
      )}

      {showOffline && (
        <div className="glass-overlay flex items-center gap-2.5 rounded-xl border-[var(--state-learning)]/40 px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
          <WifiOff className="h-3.5 w-3.5 shrink-0 text-[var(--state-learning)]" />
          <span className="min-w-0 flex-1 leading-snug">
            Offline mode — cached data active
            {user && pendingMutationCount > 0
              ? ` · ${pendingMutationCount} queued`
              : ''}
            .
          </span>
          {isOnline && user && (
            <button
              type="button"
              onClick={() => void syncNow()}
              className="btn-glass shrink-0 px-2.5 py-1 text-[11px] font-medium"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {!showOffline && showQueued && (
        <div className="glass-overlay flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-xs text-[var(--text-primary)]">
          <CloudUpload className="h-3.5 w-3.5 shrink-0 text-[var(--state-consolidating)]" />
          <span className="min-w-0 flex-1">
            {pendingMutationCount} offline change{pendingMutationCount === 1 ? '' : 's'} waiting to sync.
          </span>
          <button
            type="button"
            onClick={() => void syncNow()}
            className="btn-glass shrink-0 px-2.5 py-1 text-[11px] font-medium"
          >
            Sync now
          </button>
        </div>
      )}
    </div>
  );
}
