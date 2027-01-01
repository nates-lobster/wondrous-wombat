/**
 * Release version metadata for Osmosis.
 * Bumping APP_VERSION automatically surfaces the Changelog + Update Tour once
 * for returning users while keeping the initial Onboarding Tour for first-time users.
 *
 * Every user-facing addition, change, move, or fix should be logged in /CHANGELOG.md.
 */
export const APP_VERSION = '0.3.0-alpha';
export const APP_RELEASE_CHANNEL = 'Alpha';
export const APP_RELEASE_LABEL = `v${APP_VERSION}`;

export const ONBOARDING_SEEN_KEY = 'osmosis:onboarding_seen';
export const ONBOARDING_PROFILE_KEY = 'osmosis:onboarding_profile';
export const LAST_SEEN_VERSION_KEY = 'osmosis:last_seen_version';
export const HIDE_VERSION_KEY = 'osmosis:hide_version';

export const TOUR_REPLAY_EVENT = 'osmosis:replay-tour';
export const UPDATE_TOUR_EVENT = 'osmosis:update-tour';
export const OPEN_CHANGELOG_EVENT = 'osmosis:open-changelog';
export const OPEN_BILLING_EVENT = 'osmosis:open-billing';
export const VERSION_VISIBILITY_EVENT = 'osmosis:version-visibility';
export const ONBOARDING_PDF_STEP_EVENT = 'osmosis:onboarding-pdf-step';
export const ONBOARDING_PDF_DONE_EVENT = 'osmosis:onboarding-pdf-done';
export const ONBOARDING_WIZARD_POS_KEY = 'osmosis:wizard_pos';

export type ChangelogTab = 'changelog' | 'feedback' | 'notes';

export type OnboardingGoal =
  | 'exam_prep'
  | 'coursework'
  | 'boards'
  | 'self_study'
  | 'other';

export interface OnboardingProfile {
  displayName?: string;
  useCase: OnboardingGoal;
  subject: string;
  isStudent?: boolean;
  emailChecked?: boolean;
  examDate: string | null;
  questionFormat: 'both' | 'mcq' | 'frq';
  enabledModes?: Array<'cards' | 'mcq' | 'frq'>;
  accentColor?: string | null;
  themeMode?: 'light' | 'dark' | 'system';
  passesToMaster: number;
  dailyPaceHint?: string;
  workspaceReady?: boolean;
  updatedAt: string;
}

export function hasLegacyTourSeen(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith('osmosis:tour_seen:')) {
        if (window.localStorage.getItem(k) === '1') return true;
      }
    }
  } catch {
    return false;
  }
  return false;
}

export function readOnboardingSeen(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.localStorage.getItem(ONBOARDING_SEEN_KEY) === '1') return true;
    return hasLegacyTourSeen();
  } catch {
    return false;
  }
}

export function writeOnboardingSeen(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ONBOARDING_SEEN_KEY, '1');
    window.localStorage.setItem(LAST_SEEN_VERSION_KEY, APP_VERSION);
  } catch {
    // ignore storage errors
  }
}

export function readOnboardingProfile(): OnboardingProfile | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(ONBOARDING_PROFILE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as OnboardingProfile;
  } catch {
    return null;
  }
}

export function writeOnboardingProfile(profile: OnboardingProfile): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ONBOARDING_PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage errors
  }
}

export function readLastSeenVersion(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(LAST_SEEN_VERSION_KEY);
  } catch {
    return null;
  }
}

export function writeLastSeenVersion(version: string = APP_VERSION): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LAST_SEEN_VERSION_KEY, version);
  } catch {
    // ignore storage errors
  }
}

export function readHideVersion(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(HIDE_VERSION_KEY) !== '0';
  } catch {
    return true;
  }
}

export function writeHideVersion(hidden: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(HIDE_VERSION_KEY, hidden ? '1' : '0');
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new CustomEvent(VERSION_VISIBILITY_EVENT, { detail: { hidden } }));
}

export function requestWelcomeTour(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(TOUR_REPLAY_EVENT));
  }
}

export function requestUpdateTour(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(UPDATE_TOUR_EVENT));
  }
}

export function requestOpenChangelog(tab: ChangelogTab = 'changelog'): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_CHANGELOG_EVENT, { detail: { tab } }));
  }
}

export function requestOpenBilling(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(OPEN_BILLING_EVENT));
  }
}
