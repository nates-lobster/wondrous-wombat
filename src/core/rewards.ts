export type RewardRarity = 'common' | 'uncommon' | 'rare' | 'mythic';

export interface RewardPrize {
  won: boolean;
  kind: 'none' | 'credits' | 'streak_freeze' | 'collectible' | 'theme' | 'free_library_set';
  rarity: RewardRarity;
  title: string;
  description: string;
  credits?: number;
  itemId?: string;
  swatch?: string;
}

export interface RewardStatus {
  monthKey: string;
  monthlyCreditsEarned: number;
  monthlyCreditsCap: number;
  monthlyCreditsRemaining: number;
  streakFreezes: number;
  freeLibraryUnlocks: number;
  welcomeLibraryUsed?: boolean;
  unlockedThemes: string[];
  collectibles: string[];
  balanceCredits: number;
}

export interface SharedLibrarySetSummary {
  id: string;
  slug: string;
  title: string;
  description: string;
  subject: string;
  creditPrice: number;
  questionCount: number;
  cardCount: number;
  frqCount: number;
  chapterCount: number;
  createdAt: string;
  updatedAt: string;
}

export type RewardModalSequence =
  | {
      kind: 'streak';
      streakDays: number;
      variantIndex: number;
    }
  | {
      kind: 'mastery';
      title: string;
      subtitle: string;
      isChapter: boolean;
    }
  | {
      kind: 'chest';
      trigger: 'perfect_run' | 'chapter_complete';
      label: string;
      claimKey: string;
      scorePct?: number;
      questionCount?: number;
      totalItems?: number;
      isGuest: boolean;
    };

export const REWARD_SEQUENCE_EVENT = 'osmosis:reward-sequence';
const LAST_STREAK_DATE_KEY = 'osmosis:lastStreakAnimDate';
const LOCAL_FREEZE_KEY = 'osmosis:localStreakFreezes';

export function getLocalDayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns true once per local day on the first completed lesson that continues a streak.
 */
export function claimDailyStreakAnimation(): { shouldPlay: boolean; variantIndex: number } {
  if (typeof window === 'undefined') return { shouldPlay: false, variantIndex: 0 };
  const today = getLocalDayKey();
  try {
    const prev = window.localStorage.getItem(LAST_STREAK_DATE_KEY);
    if (prev === today) {
      return { shouldPlay: false, variantIndex: 0 };
    }
    window.localStorage.setItem(LAST_STREAK_DATE_KEY, today);
  } catch {
    return { shouldPlay: false, variantIndex: 0 };
  }
  const dayOfYear = Math.floor(
    (Date.now() - new Date(new Date().getFullYear(), 0, 0).getTime()) / 86_400_000
  );
  return { shouldPlay: true, variantIndex: Math.abs(dayOfYear) % 6 };
}

export function enqueueRewardSequences(items: RewardModalSequence[]): void {
  if (typeof window === 'undefined' || items.length === 0) return;
  window.dispatchEvent(
    new CustomEvent<{ items: RewardModalSequence[] }>(REWARD_SEQUENCE_EVENT, {
      detail: { items },
    })
  );
}

export function bumpLocalStreakFreeze(): number {
  try {
    const cur = Math.max(0, Number(window.localStorage.getItem(LOCAL_FREEZE_KEY) || 0));
    const next = cur + 1;
    window.localStorage.setItem(LOCAL_FREEZE_KEY, String(next));
    return next;
  } catch {
    return 1;
  }
}

export function rollGuestLocalPrize(trigger: 'perfect_run' | 'chapter_complete'): RewardPrize {
  const r = Math.random() * 100;
  if (trigger === 'perfect_run') {
    if (r < 42) {
      return {
        won: false,
        kind: 'none',
        rarity: 'common',
        title: 'Vault stayed locked',
        description: 'Flawless 10+ run! Sign in to unlock bonus credit & library drops.',
        credits: 0,
      };
    }
    if (r < 72) {
      bumpLocalStreakFreeze();
      return {
        won: true,
        kind: 'streak_freeze',
        rarity: 'uncommon',
        title: 'Streak Freeze',
        description: 'Saved locally. Sign in anytime to roll bonus credits too.',
        credits: 0,
      };
    }
    return {
      won: true,
      kind: 'collectible',
      rarity: 'common',
      title: 'Focus Prism',
      description: 'Earned for scoring 100% on 10+ questions.',
      credits: 0,
    };
  }
  bumpLocalStreakFreeze();
  return {
    won: true,
    kind: 'streak_freeze',
    rarity: 'rare',
    title: 'Streak Freeze + Mastery Crest',
    description: 'Chapter complete! Sign in to unlock credit drops and rare free library sets.',
    credits: 0,
  };
}
