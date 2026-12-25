/**
 * Semantic release version metadata (SemVer 2.0.0) for Osmosis.
 * Incrementing APP_VERSION automatically surfaces the updated alpha walkthrough once.
 */
export const APP_VERSION = '0.1.0-alpha.1';
export const APP_RELEASE_CHANNEL = 'Alpha';
export const APP_RELEASE_LABEL = `v${APP_VERSION}`;

export const TOUR_STORAGE_KEY = `osmosis:tour_seen:${APP_VERSION}`;
export const TOUR_REPLAY_EVENT = 'osmosis:replay-tour';

export function requestWelcomeTour(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(TOUR_REPLAY_EVENT));
  }
}
