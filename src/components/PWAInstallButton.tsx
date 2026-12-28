import React, { useState } from 'react';
import { Download, Share } from 'lucide-react';
import { usePWAInstall } from '../core/usePWAInstall';
import { Modal } from './ui/Modal';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'default';
}

export function PWAInstallButton({ variant = 'default' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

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
            ? 'btn-glass inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 text-xs font-medium text-[var(--text-primary)]'
            : 'btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold'
        }
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        <span>Install app</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={
            variant === 'compact'
              ? 'btn-glass inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap px-2.5 text-xs font-medium text-[var(--text-secondary)]'
              : 'btn-glass inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[var(--text-primary)]'
          }
        >
          <Share className="h-3.5 w-3.5 shrink-0" />
          <span>Install on iOS</span>
        </button>

        <Modal
          open={showIOSGuide}
          onClose={() => setShowIOSGuide(false)}
          title="Install Osmosis on iPhone or iPad"
          description="Run Osmosis fullscreen with full offline support from your Home Screen."
          size="sm"
        >
          <ol className="space-y-3 text-sm text-[var(--text-secondary)]">
            <li className="flex gap-2.5">
              <span className="font-mono text-xs font-semibold text-[var(--accent-text)]">1.</span>
              <span>
                Tap the <strong className="text-[var(--text-primary)]">Share</strong> button in the Safari toolbar.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="font-mono text-xs font-semibold text-[var(--accent-text)]">2.</span>
              <span>
                Scroll down and choose{' '}
                <strong className="text-[var(--text-primary)]">Add to Home Screen</strong>.
              </span>
            </li>
            <li className="flex gap-2.5">
              <span className="font-mono text-xs font-semibold text-[var(--accent-text)]">3.</span>
              <span>
                Tap <strong className="text-[var(--text-primary)]">Add</strong> to launch Osmosis as a standalone app.
              </span>
            </li>
          </ol>
          <div className="mt-5 flex justify-end">
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="btn-primary px-4 py-2 text-xs"
            >
              Done
            </button>
          </div>
        </Modal>
      </>
    );
  }

  return null;
}
