import React, { useEffect, useState } from 'react';
import { Download, MoreVertical, Share, Smartphone } from 'lucide-react';
import { onOpenInstallSheet, usePWAInstall } from '../core/usePWAInstall';
import { Modal } from './ui/Modal';
import { OsmosisLogo } from './ui/OsmosisLogo';

const SESSION_DISMISS_KEY = 'osmosis:pwa-nudge-dismissed';

export function PWAInstallPromptModal() {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [open, setOpen] = useState(false);
  const [installing, setInstalling] = useState(false);

  // Open on explicit trigger from More menu
  useEffect(() => {
    return onOpenInstallSheet(() => {
      setOpen(true);
    });
  }, []);

  // Strongly suggest installing whenever opened in a regular browser (suppressed once installed)
  useEffect(() => {
    if (isInstalled) {
      setOpen(false);
      return;
    }

    let dismissed = false;
    try {
      dismissed = window.sessionStorage.getItem(SESSION_DISMISS_KEY) === '1';
    } catch {
      // ignore storage errors
    }
    if (dismissed) return;

    const timer = window.setTimeout(() => {
      setOpen(true);
    }, 900);

    return () => window.clearTimeout(timer);
  }, [isInstalled]);

  if (isInstalled) {
    return null;
  }

  const dismissToBrowser = () => {
    try {
      window.sessionStorage.setItem(SESSION_DISMISS_KEY, '1');
    } catch {
      // ignore
    }
    setOpen(false);
  };

  const handleInstall = async () => {
    if (!isInstallable) return;
    setInstalling(true);
    try {
      const accepted = await install();
      if (accepted) {
        setOpen(false);
      }
    } finally {
      setInstalling(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={dismissToBrowser}
      title="Install Osmosis"
      description="Designed as a standalone app for faster study sessions."
      size="sm"
    >
      <div className="space-y-4">
        <div className="flex items-center gap-3.5 rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-elevated)]/65 p-3.5 shadow-[inset_0_1px_0_var(--glass-specular)]">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-canvas)]/70">
            <OsmosisLogo size={32} />
          </div>
          <div className="min-w-0">
            <div className="font-display text-sm font-semibold text-[var(--text-primary)]">
              Get the full Osmosis experience
            </div>
            <p className="mt-0.5 text-xs leading-snug text-[var(--text-muted)]">
              Full-screen Liquid Glass controls, zero browser bars, and instant offline study access.
            </p>
          </div>
        </div>

        {isInstallable ? (
          <div className="space-y-2.5">
            <button
              type="button"
              disabled={installing}
              onClick={() => void handleInstall()}
              className="btn-primary flex w-full items-center justify-center gap-2 rounded-full px-5 py-3 text-sm font-semibold"
            >
              <Download className="h-4 w-4" />
              {installing ? 'Opening installer...' : 'Install Osmosis app'}
            </button>
            <button
              type="button"
              onClick={dismissToBrowser}
              className="flex w-full items-center justify-center py-2 text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              Continue in browser
            </button>
          </div>
        ) : isIOS ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-canvas)]/45 p-4 space-y-3 text-xs text-[var(--text-secondary)]">
              <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
                <Smartphone className="h-4 w-4 text-[var(--accent-text)]" />
                <span>Add to Home Screen on iPhone / iPad</span>
              </div>
              <ol className="space-y-2.5 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-mono text-[11px] font-semibold text-[var(--accent-text)]">
                    1
                  </span>
                  <span>
                    Tap the <Share className="mx-0.5 inline h-3.5 w-3.5 text-[var(--text-primary)]" />{' '}
                    <strong className="text-[var(--text-primary)]">Share</strong> button in Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-mono text-[11px] font-semibold text-[var(--accent-text)]">
                    2
                  </span>
                  <span>
                    Scroll down and tap{' '}
                    <strong className="text-[var(--text-primary)]">Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-mono text-[11px] font-semibold text-[var(--accent-text)]">
                    3
                  </span>
                  <span>
                    Tap <strong className="text-[var(--text-primary)]">Add</strong> in the top-right corner, then open Osmosis from your Home Screen.
                  </span>
                </li>
              </ol>
            </div>
            <button
              type="button"
              onClick={dismissToBrowser}
              className="btn-primary flex w-full items-center justify-center rounded-full px-5 py-2.5 text-sm font-semibold"
            >
              Got it
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-canvas)]/45 p-4 space-y-3 text-xs text-[var(--text-secondary)]">
              <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
                <Smartphone className="h-4 w-4 text-[var(--accent-text)]" />
                <span>
                  {isAndroid ? 'Install Osmosis on Android' : 'Install Osmosis as an app'}
                </span>
              </div>
              <ol className="space-y-2.5 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-mono text-[11px] font-semibold text-[var(--accent-text)]">
                    1
                  </span>
                  <span>
                    Open your browser menu{' '}
                    <MoreVertical className="mx-0.5 inline h-3.5 w-3.5 text-[var(--text-primary)]" />{' '}
                    in the toolbar.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-mono text-[11px] font-semibold text-[var(--accent-text)]">
                    2
                  </span>
                  <span>
                    Choose{' '}
                    <strong className="text-[var(--text-primary)]">Install app</strong> or{' '}
                    <strong className="text-[var(--text-primary)]">Add to Home screen</strong>.
                  </span>
                </li>
              </ol>
            </div>
            <button
              type="button"
              onClick={dismissToBrowser}
              className="btn-primary flex w-full items-center justify-center rounded-full px-5 py-2.5 text-sm font-semibold"
            >
              Continue in browser
            </button>
          </div>
        )}
      </div>
    </Modal>
  );
}
