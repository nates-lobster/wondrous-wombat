/**
 * Web Haptics helper built on the standard Vibration API (`navigator.vibrate`).
 * Supported natively on Android Chrome / PWAs and compatible mobile browsers;
 * safely no-ops on platforms without `navigator.vibrate` (such as iOS Safari).
 */

export const HAPTICS_SUPPORTED =
  typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

function pulse(pattern: number | number[]): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return false;
  }
  try {
    return navigator.vibrate(pattern);
  } catch {
    return false;
  }
}

/** Crisp tactile tick when pressing the primary dock action button. */
export function hapticTap(): boolean {
  return pulse(14);
}

/** Subtle confirmation pulse when completing a long-press hold. */
export function hapticHold(): boolean {
  return pulse(12);
}

/** Uplifting triple-beat haptic celebration for doing well on a lesson. */
export function hapticLessonCelebration(): boolean {
  return pulse([22, 50, 34, 50, 70]);
}

/** Rich multi-beat fanfare haptic celebration for completing an entire chapter. */
export function hapticChapterCelebration(): boolean {
  return pulse([28, 45, 42, 45, 60, 55, 95, 55, 130]);
}
