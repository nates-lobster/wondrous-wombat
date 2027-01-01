import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const OPEN_INSTALL_SHEET_EVENT = 'osmosis:open-install-sheet';

export function requestOpenInstallSheet() {
  window.dispatchEvent(new CustomEvent(OPEN_INSTALL_SHEET_EVENT));
}

export function onOpenInstallSheet(cb: () => void) {
  window.addEventListener(OPEN_INSTALL_SHEET_EVENT, cb);
  return () => window.removeEventListener(OPEN_INSTALL_SHEET_EVENT, cb);
}

export type DesktopBrowser = 'chrome' | 'edge' | 'safari' | 'firefox' | 'other';

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
  const [isMac, setIsMac] = useState(false);
  const [desktopBrowser, setDesktopBrowser] = useState<DesktopBrowser>('chrome');

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const checkStandalone = () =>
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    setIsInstalled(checkStandalone());

    const ua = window.navigator.userAgent.toLowerCase();
    const isIOSDevice =
      /iphone|ipad|ipod/.test(ua) ||
      (window.navigator.platform === 'MacIntel' && window.navigator.maxTouchPoints > 1);
    const isAndroidDevice = /android/.test(ua);
    const isMobileLike =
      isIOSDevice ||
      isAndroidDevice ||
      /mobile|tablet|silk|kindle|opera mini|iemobile/.test(ua);

    setIsIOS(isIOSDevice);
    setIsAndroid(isAndroidDevice);
    setIsDesktop(!isMobileLike);
    setIsMac(/macintosh|mac os x/.test(ua) && !isIOSDevice);

    if (/edg\//.test(ua)) {
      setDesktopBrowser('edge');
    } else if (/firefox\//.test(ua)) {
      setDesktopBrowser('firefox');
    } else if (/safari\//.test(ua) && !/chrome|chromium|crios|opr\/|edg\//.test(ua)) {
      setDesktopBrowser('safari');
    } else if (/chrome|chromium|opr\//.test(ua)) {
      setDesktopBrowser('chrome');
    } else {
      setDesktopBrowser('other');
    }

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const handleDisplayModeChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        setIsInstalled(true);
        setDeferredPrompt(null);
      }
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    mediaQuery.addEventListener('change', handleDisplayModeChange);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
      mediaQuery.removeEventListener('change', handleDisplayModeChange);
    };
  }, []);

  const install = async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
      return true;
    }
    return false;
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isAndroid,
    isDesktop,
    isMac,
    desktopBrowser,
    install,
  };
}
