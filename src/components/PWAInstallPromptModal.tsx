import React, { useEffect, useState } from 'react';
import {
  Download,
  Lock,
  Monitor,
  MonitorDown,
  MoreVertical,
  Share,
  Smartphone,
} from 'lucide-react';
import { onOpenInstallSheet, usePWAInstall } from '../core/usePWAInstall';
import { Modal } from './ui/Modal';
import { OsmosisLogo } from './ui/OsmosisLogo';

const SESSION_DISMISS_KEY = 'osmosis:pwa-nudge-dismissed';

export function PWAInstallPromptModal() {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isAndroid,
    isDesktop,
    isMac,
    desktopBrowser,
    install,
  } = usePWAInstall();
  const [open, setOpen] = useState(false);
  const [installing, setInstalling] = useState(false);

  // Open on explicit trigger from TopBar, Settings, or More menu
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

  const showDesktopGuide = isDesktop || (!isIOS && !isAndroid);

  return (
    <Modal
      open={open}
      onClose={dismissToBrowser}
      title="Install Osmosis"
      description={
        showDesktopGuide
          ? 'Run Osmosis as a standalone desktop app with zero browser tabs.'
          : 'Designed as a standalone app for faster study sessions.'
      }
      size="sm"
    >
      <div className="space-y-4">
        <div className="flex items-center gap-3.5 rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-elevated)]/65 p-3.5 shadow-[inset_0_1px_0_var(--glass-specular)]">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-canvas)]/70">
            <OsmosisLogo size={32} />
          </div>
          <div className="min-w-0">
            <div className="font-display text-sm font-semibold text-[var(--text-primary)]">
              {showDesktopGuide ? 'Install Osmosis on your computer' : 'Get the full Osmosis experience'}
            </div>
            <p className="mt-0.5 text-xs leading-snug text-[var(--text-muted)]">
              {showDesktopGuide
                ? 'Launch directly from your Dock or taskbar with offline study access.'
                : 'Full-screen Liquid Glass controls, zero browser bars, and instant offline study access.'}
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
              {showDesktopGuide ? (
                <MonitorDown className="h-4 w-4" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              {installing ? 'Opening installer...' : 'Install Osmosis app'}
            </button>
            {showDesktopGuide && (
              <p className="text-center text-[11px] text-[var(--text-muted)]">
                Or click the install icon on the right side of your browser address bar.
              </p>
            )}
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
        ) : isAndroid ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-canvas)]/45 p-4 space-y-3 text-xs text-[var(--text-secondary)]">
              <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
                <Smartphone className="h-4 w-4 text-[var(--accent-text)]" />
                <span>Install Osmosis on Android</span>
              </div>
              <ol className="space-y-2.5 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-mono text-[11px] font-semibold text-[var(--accent-text)]">
                    1
                  </span>
                  <span>
                    Tap the browser menu{' '}
                    <MoreVertical className="mx-0.5 inline h-3.5 w-3.5 text-[var(--text-primary)]" />{' '}
                    in the top-right corner.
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
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-canvas)]/45 p-4 space-y-3.5 text-xs text-[var(--text-secondary)]">
              <div className="flex items-center gap-2 font-medium text-[var(--text-primary)]">
                <Monitor className="h-4 w-4 text-[var(--accent-text)]" />
                <span>
                  {desktopBrowser === 'safari'
                    ? 'Add Osmosis to your Mac Dock'
                    : 'Install Osmosis from your desktop browser'}
                </span>
              </div>

              {/* Desktop browser window + address bar illustration */}
              <div className="rounded-xl border border-[var(--glass-line)] bg-[var(--bg-elevated)]/80 p-2.5">
                <div className="mb-2 flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[var(--text-muted)]/35" />
                  <span className="h-2 w-2 rounded-full bg-[var(--text-muted)]/35" />
                  <span className="h-2 w-2 rounded-full bg-[var(--text-muted)]/35" />
                  <span className="ml-2 text-[10px] font-medium text-[var(--text-muted)]">
                    {desktopBrowser === 'safari' ? 'Safari · Menu bar & toolbar' : 'Desktop browser address bar'}
                  </span>
                </div>

                {desktopBrowser === 'safari' ? (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--glass-line)] bg-[var(--bg-canvas)]/80 px-2.5 py-1.5 text-[11px]">
                    <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                      <span className="rounded-md bg-[var(--accent)]/15 px-1.5 py-0.5 font-semibold text-[var(--accent-text)]">
                        File
                      </span>
                      <span className="text-[var(--text-muted)]">→</span>
                      <span className="font-medium text-[var(--text-primary)]">Add to Dock…</span>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-md border border-[var(--accent)]/45 bg-[var(--accent)]/15 px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-text)]">
                      <Share className="h-3 w-3" />
                      Share
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 rounded-full border border-[var(--glass-line)] bg-[var(--bg-canvas)]/80 px-3 py-1.5">
                    <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                      <Lock className="h-3 w-3 shrink-0" />
                      <span className="truncate font-mono">
                        {typeof window !== 'undefined' ? window.location.host : 'osmosis.study'}
                      </span>
                    </div>
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--accent)] bg-[var(--accent)]/18 px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-text)] shadow-sm">
                      <MonitorDown className="h-3 w-3" />
                      Install
                    </span>
                  </div>
                )}
              </div>

              {desktopBrowser === 'safari' ? (
                <ol className="space-y-2.5 leading-relaxed">
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-mono text-[11px] font-semibold text-[var(--accent-text)]">
                      1
                    </span>
                    <span>
                      Click <strong className="text-[var(--text-primary)]">File → Add to Dock…</strong> in the top menu bar (or click the{' '}
                      <Share className="mx-0.5 inline h-3.5 w-3.5 text-[var(--text-primary)]" />{' '}
                      <strong className="text-[var(--text-primary)]">Share</strong> button and choose{' '}
                      <strong className="text-[var(--text-primary)]">Add to Dock</strong>).
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-mono text-[11px] font-semibold text-[var(--accent-text)]">
                      2
                    </span>
                    <span>
                      Click <strong className="text-[var(--text-primary)]">Add</strong> to open Osmosis as a standalone {isMac ? 'Mac ' : ''}app.
                    </span>
                  </li>
                </ol>
              ) : desktopBrowser === 'firefox' ? (
                <ol className="space-y-2.5 leading-relaxed">
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-mono text-[11px] font-semibold text-[var(--accent-text)]">
                      1
                    </span>
                    <span>
                      Desktop web app installation requires <strong className="text-[var(--text-primary)]">Chrome</strong>,{' '}
                      <strong className="text-[var(--text-primary)]">Edge</strong>, or{' '}
                      <strong className="text-[var(--text-primary)]">Safari</strong>.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-mono text-[11px] font-semibold text-[var(--accent-text)]">
                      2
                    </span>
                    <span>
                      Open Osmosis in Chrome or Edge and click the{' '}
                      <MonitorDown className="mx-0.5 inline h-3.5 w-3.5 text-[var(--accent-text)]" />{' '}
                      <strong className="text-[var(--text-primary)]">Install</strong> button on the right side of the address bar.
                    </span>
                  </li>
                </ol>
              ) : (
                <ol className="space-y-2.5 leading-relaxed">
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-mono text-[11px] font-semibold text-[var(--accent-text)]">
                      1
                    </span>
                    <span>
                      Click the{' '}
                      <MonitorDown className="mx-0.5 inline h-3.5 w-3.5 text-[var(--accent-text)]" />{' '}
                      <strong className="text-[var(--text-primary)]">Install</strong> icon on the right side of your browser address bar.
                    </span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] font-mono text-[11px] font-semibold text-[var(--accent-text)]">
                      2
                    </span>
                    <span>
                      Or open the browser menu{' '}
                      <MoreVertical className="mx-0.5 inline h-3.5 w-3.5 text-[var(--text-primary)]" />{' '}
                      and select{' '}
                      <strong className="text-[var(--text-primary)]">
                        {desktopBrowser === 'edge' ? 'Apps → Install this site as an app' : 'Cast, save, and share → Install page as app'}
                      </strong>.
                    </span>
                  </li>
                </ol>
              )}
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
