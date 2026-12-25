/**
 * Cross-platform keyboard shortcut helpers for Osmosis.
 * Handles OS-specific modifier labels and reliable numpad digit / enter detection
 * regardless of browser NumLock edge cases.
 */

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const platform = nav.userAgentData?.platform || navigator.platform || navigator.userAgent || '';
  return /mac|iphone|ipad|ipod/i.test(platform);
}

export function altModLabel(): string {
  return isMacPlatform() ? '⌥' : 'Alt+';
}

export function altModAriaLabel(): string {
  return isMacPlatform() ? 'Option' : 'Alt';
}

/**
 * Returns 1–9 for both top-row digit keys (Digit1–Digit9) and numpad keys
 * (Numpad1–Numpad9), falling back to e.key for non-standard keyboards.
 */
export function getShortcutDigit(e: KeyboardEvent): number | null {
  const codeMatch = /^(?:Digit|Numpad)([1-9])$/.exec(e.code || '');
  if (codeMatch) return Number(codeMatch[1]);
  if (/^[1-9]$/.test(e.key)) return Number(e.key);
  return null;
}

export function isEnterKey(e: KeyboardEvent): boolean {
  return e.key === 'Enter' || e.code === 'NumpadEnter';
}
