import React from 'react';
import { Download, Monitor, Share } from 'lucide-react';
import { requestOpenInstallSheet, usePWAInstall } from '../core/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'default';
}

export function PWAInstallButton({ variant = 'default' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isDesktop, install } = usePWAInstall();

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          variant === 'compact'
            ? 'btn-glass inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-medium text-[var(--text-primary)]'
            : 'btn-primary inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-semibold'
        }
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>Install app</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={requestOpenInstallSheet}
      className={
        variant === 'compact'
          ? 'btn-glass inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          : 'btn-glass inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-medium text-[var(--text-primary)]'
      }
    >
      {isIOS ? (
        <Share className="h-3.5 w-3.5 shrink-0" />
      ) : isDesktop ? (
        <Monitor className="h-3.5 w-3.5 shrink-0" />
      ) : (
        <Download className="h-3.5 w-3.5 shrink-0" />
      )}
      <span>{isIOS ? 'Install on iOS' : 'Install app'}</span>
    </button>
  );
}
