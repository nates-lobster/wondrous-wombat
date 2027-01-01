import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Coins,
  Flame,
  Gift,
  Lock,
  Palette,
  ShieldCheck,
  Sparkles,
  Trophy,
} from 'lucide-react';
import {
  REWARD_SEQUENCE_EVENT,
  rollGuestLocalPrize,
  type RewardModalSequence,
  type RewardPrize,
  type RewardRarity,
} from '../../core/rewards';
import { api } from '../../core/storage';
import { triggerCelebration } from './ConfettiBurst';
import { hapticChapterCelebration, hapticLessonCelebration, hapticTap } from '../../core/haptics';
import { Portal, Z_MODAL } from './Portal';
import { useOsmosis } from '../../context/OsmosisContext';

const STREAK_THEMES = [
  { name: 'Ember Drift', accent: '#f59e0b', glow: 'rgba(245, 158, 11, 0.42)', note: 'Spark ignited for today.' },
  { name: 'Aurora Pulse', accent: '#a855f7', glow: 'rgba(168, 85, 247, 0.42)', note: 'Consistency compounds quietly.' },
  { name: 'Jade Horizon', accent: '#10b981', glow: 'rgba(16, 185, 129, 0.42)', note: 'Another solid brick laid.' },
  { name: 'Solar Flare', accent: '#f97316', glow: 'rgba(249, 115, 22, 0.42)', note: 'Momentum looks good on you.' },
  { name: 'Cobalt Wave', accent: '#38bdf8', glow: 'rgba(56, 189, 248, 0.42)', note: 'Showed up. Kept the chain intact.' },
  { name: 'Rose Prism', accent: '#fb7185', glow: 'rgba(251, 113, 133, 0.42)', note: 'Daily rhythm locked in.' },
];

const RARITY_STYLES: Record<
  RewardRarity,
  { border: string; text: string; label: string; glow: string; tileBg: string }
> = {
  common: {
    border: 'border-white/25',
    text: 'text-white/75',
    label: 'Common',
    glow: 'rgba(255,255,255,0.18)',
    tileBg: 'rgba(255,255,255,0.06)',
  },
  uncommon: {
    border: 'border-emerald-400/60',
    text: 'text-emerald-300',
    label: 'Uncommon',
    glow: 'rgba(47,184,126,0.42)',
    tileBg: 'rgba(16,185,129,0.14)',
  },
  rare: {
    border: 'border-sky-400/70',
    text: 'text-sky-300',
    label: 'Rare',
    glow: 'rgba(56,189,248,0.48)',
    tileBg: 'rgba(56,189,248,0.16)',
  },
  mythic: {
    border: 'border-amber-400/90',
    text: 'text-amber-200',
    label: 'Ultra Rare',
    glow: 'rgba(245,158,11,0.62)',
    tileBg: 'rgba(245,158,11,0.22)',
  },
};

interface ReelTile {
  id: string;
  label: string;
  kind: RewardPrize['kind'];
  rarity: RewardRarity;
  swatch?: string;
}

const REEL_LENGTH = 22;
const WINNING_INDEX = 16;
const TILE_WIDTH = 128;
const TILE_GAP = 12;
const STEP_PX = TILE_WIDTH + TILE_GAP;

function buildDecoyPool(isChapter: boolean): Omit<ReelTile, 'id'>[] {
  return [
    { label: isChapter ? '+3 Credits' : '+2 Credits', kind: 'credits', rarity: 'uncommon' },
    { label: 'Streak Freeze', kind: 'streak_freeze', rarity: 'rare' },
    { label: 'Keep Going', kind: 'none', rarity: 'common' },
    { label: isChapter ? '+8 Credits' : '+5 Credits', kind: 'credits', rarity: 'rare' },
    { label: 'Study Badge', kind: 'collectible', rarity: 'uncommon' },
    { label: 'Accent Theme', kind: 'theme', rarity: 'rare', swatch: '#a855f7' },
    ...(isChapter
      ? [{ label: 'Free Library Set', kind: 'free_library_set' as const, rarity: 'mythic' as const }]
      : []),
    { label: isChapter ? '+10 Credits' : '+4 Credits', kind: 'credits', rarity: 'rare' },
    { label: 'Accent Theme', kind: 'theme', rarity: 'rare', swatch: '#38bdf8' },
    { label: 'Spark Relic', kind: 'collectible', rarity: 'uncommon' },
  ];
}

function buildReel(isChapter: boolean, winningPrize: RewardPrize): ReelTile[] {
  const pool = buildDecoyPool(isChapter);
  const items: ReelTile[] = [];
  for (let i = 0; i < REEL_LENGTH; i++) {
    if (i === WINNING_INDEX) {
      items.push({
        id: `win-${i}`,
        label: winningPrize.title,
        kind: winningPrize.kind,
        rarity: winningPrize.rarity,
        swatch: winningPrize.swatch,
      });
    } else {
      const pick = pool[(i * 7 + (isChapter ? 3 : 1)) % pool.length];
      items.push({ ...pick, id: `decoy-${i}` });
    }
  }
  return items;
}

export function RewardCelebrationModal() {
  const { setView, openAuthModal } = useOsmosis();
  const [queue, setQueue] = useState<RewardModalSequence[]>([]);
  const [chestPhase, setChestPhase] = useState<'sealed' | 'opening' | 'revealed'>('sealed');
  const [prize, setPrize] = useState<RewardPrize | null>(null);
  const [reel, setReel] = useState<ReelTile[]>([]);
  const [reelOffset, setReelOffset] = useState<number>(0);
  const [reelAnimated, setReelAnimated] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const spinTimerRef = useRef<number | null>(null);

  const current = queue[0] || null;

  useEffect(() => {
    const onEnqueue = (e: Event) => {
      const items = (e as CustomEvent<{ items?: RewardModalSequence[] }>).detail?.items;
      if (!Array.isArray(items) || items.length === 0) return;
      setQueue((prev) => [...prev, ...items]);
    };
    window.addEventListener(REWARD_SEQUENCE_EVENT, onEnqueue);
    return () => window.removeEventListener(REWARD_SEQUENCE_EVENT, onEnqueue);
  }, []);

  useEffect(() => {
    if (spinTimerRef.current !== null) {
      window.clearTimeout(spinTimerRef.current);
      spinTimerRef.current = null;
    }
    if (!current) return;
    setChestPhase('sealed');
    setPrize(null);
    setReel([]);
    setReelOffset(0);
    setReelAnimated(false);
    setErrorMsg(null);
    if (current.kind === 'mastery') {
      triggerCelebration(current.isChapter ? 'chapter' : 'lesson');
    } else if (current.kind === 'streak') {
      hapticLessonCelebration();
    }
  }, [current]);

  useEffect(() => {
    return () => {
      if (spinTimerRef.current !== null) {
        window.clearTimeout(spinTimerRef.current);
      }
    };
  }, []);

  const advance = useCallback(() => {
    hapticTap();
    setQueue((prev) => prev.slice(1));
  }, []);

  const handleOpenChest = useCallback(async () => {
    if (!current || current.kind !== 'chest' || chestPhase !== 'sealed') return;
    hapticTap();
    setChestPhase('opening');
    setErrorMsg(null);

    try {
      const result = current.isGuest
        ? rollGuestLocalPrize(current.trigger)
        : (
            await api.rollReward({
              trigger: current.trigger,
              claimKey: current.claimKey,
              scorePct: current.scorePct,
              questionCount: current.questionCount,
              totalItems: current.totalItems,
            })
          ).prize;

      const isChapter = current.trigger === 'chapter_complete';
      const nextReel = buildReel(isChapter, result);
      setPrize(result);
      setReel(nextReel);
      setReelAnimated(false);
      setReelOffset(0);

      // Kick off smooth deceleration spin on the next animation frame
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          setReelAnimated(true);
          // Center tile WINNING_INDEX directly under the 0px center pointer
          const targetOffset = WINNING_INDEX * STEP_PX + TILE_WIDTH / 2;
          setReelOffset(targetOffset);
        });
      });

      spinTimerRef.current = window.setTimeout(() => {
        setChestPhase('revealed');
        if (result.won) {
          if (result.rarity === 'mythic' || result.rarity === 'rare') {
            triggerCelebration('chapter');
          } else {
            triggerCelebration('lesson');
          }
        } else {
          hapticChapterCelebration();
        }
      }, 1520);
    } catch (err) {
      setErrorMsg((err as Error).message || 'Could not open the vault right now.');
      setChestPhase('sealed');
    }
  }, [current, chestPhase]);

  // Global Space / Enter keyboard advance for snappy reward reveals
  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === ' ' || e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        if (current.kind === 'chest') {
          if (chestPhase === 'sealed') void handleOpenChest();
          else if (chestPhase === 'revealed') advance();
        } else {
          advance();
        }
      } else if (e.key === 'Escape' && chestPhase !== 'opening') {
        e.preventDefault();
        advance();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [current, chestPhase, handleOpenChest, advance]);

  const ambientGlow = useMemo(() => {
    if (!current) return 'rgba(168,85,247,0.35)';
    if (current.kind === 'streak') {
      return STREAK_THEMES[current.variantIndex % STREAK_THEMES.length].glow;
    }
    if (current.kind === 'mastery') {
      return current.isChapter ? 'rgba(245,158,11,0.45)' : 'rgba(16,185,129,0.42)';
    }
    if (chestPhase === 'revealed' && prize) {
      return RARITY_STYLES[prize.rarity].glow;
    }
    return current.trigger === 'chapter_complete'
      ? 'rgba(245,158,11,0.36)'
      : 'rgba(168,85,247,0.36)';
  }, [current, chestPhase, prize]);

  if (!current) return null;

  const renderPrizeIcon = (kind: RewardPrize['kind'], swatch?: string, size: 'sm' | 'lg' = 'lg') => {
    const cls = size === 'sm' ? 'h-7 w-7' : 'h-14 w-14';
    switch (kind) {
      case 'credits':
        return <Coins className={`${cls} text-amber-300`} />;
      case 'streak_freeze':
        return <ShieldCheck className={`${cls} text-sky-300`} />;
      case 'free_library_set':
        return <Gift className={`${cls} text-amber-200`} />;
      case 'theme':
        return (
          <div
            className={`flex items-center justify-center rounded-full border border-white/35 ${
              size === 'sm' ? 'h-9 w-9' : 'h-16 w-16'
            }`}
            style={{ backgroundColor: swatch || 'var(--accent)' }}
          >
            <Palette className={size === 'sm' ? 'h-4.5 w-4.5 text-white' : 'h-8 w-8 text-white'} />
          </div>
        );
      case 'collectible':
        return <Award className={`${cls} text-purple-300`} />;
      default:
        return <Lock className={`${cls} text-white/45`} />;
    }
  };

  return (
    <Portal>
      <div
        role="dialog"
        aria-modal="true"
        className="fixed inset-0 flex flex-col items-center justify-center overflow-hidden bg-[#07070c]/90 p-5 text-white backdrop-blur-2xl animate-osmosis-in"
        style={{ zIndex: Z_MODAL + 20 }}
      >
        {/* Full-screen ambient radial glow */}
        <div
          aria-hidden="true"
          className="osmosis-reward-glow pointer-events-none fixed inset-0"
          style={{
            background: `radial-gradient(circle at 50% 44%, ${ambientGlow} 0%, transparent 58%)`,
          }}
        />

        {/* Subtle rotating starburst rays behind the stage */}
        <div
          aria-hidden="true"
          className="osmosis-reward-rays pointer-events-none fixed h-[140vmax] w-[140vmax] opacity-[0.11]"
          style={{
            background:
              'repeating-conic-gradient(from 0deg, rgba(255,255,255,0.6) 0deg 8deg, transparent 8deg 30deg)',
            maskImage: 'radial-gradient(circle, black 0%, transparent 60%)',
            WebkitMaskImage: 'radial-gradient(circle, black 0%, transparent 60%)',
          }}
        />

        {/* 1. UNIQUE DAILY STREAK FULL-SCREEN MOMENT */}
        {current.kind === 'streak' && (() => {
          const theme = STREAK_THEMES[current.variantIndex % STREAK_THEMES.length];
          return (
            <div className="relative z-10 flex w-full max-w-md flex-col items-center text-center space-y-6">
              <div
                className="osmosis-streak-pop flex h-32 w-32 items-center justify-center rounded-full border border-white/30"
                style={{
                  background: `radial-gradient(circle at 35% 28%, white 0%, ${theme.accent} 44%, rgba(0,0,0,0.45) 100%)`,
                  boxShadow: `0 0 64px ${theme.glow}`,
                }}
              >
                <Flame className="h-16 w-16 text-white drop-shadow-lg" />
              </div>
              <div className="space-y-2">
                <div className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-white/65">
                  {theme.name}
                </div>
                <h3 className="font-display text-5xl font-semibold tracking-tight tabular-nums text-white sm:text-6xl">
                  {current.streakDays > 0 ? `${current.streakDays}-day streak` : 'Streak started'}
                </h3>
                <p className="text-base text-white/75">{theme.note}</p>
              </div>
              <button
                type="button"
                onClick={advance}
                className="btn-primary mt-2 rounded-full px-10 py-3 text-sm font-semibold shadow-xl"
              >
                Keep going
              </button>
              <span className="hidden font-mono text-[11px] text-white/40 sm:inline">
                Press Space or Enter
              </span>
            </div>
          );
        })()}

        {/* 2. LESSON MASTERY / CHAPTER COMPLETION FULL-SCREEN MOMENT */}
        {current.kind === 'mastery' && (
          <div className="relative z-10 flex w-full max-w-md flex-col items-center text-center space-y-6">
            <div
              className={`osmosis-streak-pop flex h-32 w-32 items-center justify-center rounded-full border ${
                current.isChapter
                  ? 'border-amber-300/60 bg-amber-400/20 text-amber-200'
                  : 'border-emerald-300/60 bg-emerald-400/20 text-emerald-200'
              }`}
              style={{ boxShadow: `0 0 64px ${ambientGlow}` }}
            >
              {current.isChapter ? <Trophy className="h-16 w-16" /> : <Sparkles className="h-16 w-16" />}
            </div>
            <div className="space-y-2">
              <div
                className={`font-mono text-xs font-semibold uppercase tracking-[0.2em] ${
                  current.isChapter ? 'text-amber-300' : 'text-emerald-300'
                }`}
              >
                {current.isChapter ? 'Chapter complete' : 'Perfect run'}
              </div>
              <h3 className="font-display text-4xl font-semibold tracking-tight text-white sm:text-5xl">
                {current.title}
              </h3>
              <p className="text-base text-white/75">{current.subtitle}</p>
            </div>
            <button
              type="button"
              onClick={advance}
              className="btn-primary mt-2 rounded-full px-10 py-3 text-sm font-semibold shadow-xl"
            >
              {queue.length > 1 ? 'Continue to reward spin' : 'Continue'}
            </button>
            <span className="hidden font-mono text-[11px] text-white/40 sm:inline">
              Press Space or Enter
            </span>
          </div>
        )}

        {/* 3. FULL-SCREEN ROULETTE SPIN REVEAL VAULT */}
        {current.kind === 'chest' && (() => {
          const isChapter = current.trigger === 'chapter_complete';
          const rarity = prize ? RARITY_STYLES[prize.rarity] : RARITY_STYLES.uncommon;

          return (
            <div className="relative z-10 flex w-full max-w-4xl flex-col items-center text-center space-y-6">
              {chestPhase === 'sealed' && (
                <>
                  <div className="space-y-2">
                    <div className="font-mono text-xs font-semibold uppercase tracking-[0.2em] text-amber-300">
                      {isChapter ? 'Chapter Vault' : 'Bonus Drop'}
                    </div>
                    <h3 className="font-display text-4xl font-semibold tracking-tight text-white sm:text-5xl">
                      {current.label}
                    </h3>
                    <p className="mx-auto max-w-md text-sm text-white/70">
                      {isChapter
                        ? 'Up to 10 credits, Streak Freeze, collectibles — or an ultra-rare free library set.'
                        : '100% on 10+ questions. Spin for up to 5 credits, Streak Freeze, or collectibles.'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleOpenChest()}
                    aria-label="Spin reward vault"
                    className="group relative flex h-36 w-36 cursor-pointer items-center justify-center rounded-full border border-white/25 bg-white/10 transition-transform hover:scale-105 active:scale-95"
                    style={{ boxShadow: `0 0 64px ${ambientGlow}` }}
                  >
                    <Gift className="h-16 w-16 text-white drop-shadow-lg transition-transform group-hover:rotate-6" />
                  </button>

                  {errorMsg && <p className="text-xs text-rose-300">{errorMsg}</p>}

                  <div className="flex flex-col items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void handleOpenChest()}
                      className="btn-primary rounded-full px-12 py-3 text-sm font-semibold shadow-xl"
                    >
                      Spin to reveal
                    </button>
                    <button
                      type="button"
                      onClick={advance}
                      className="text-xs text-white/50 hover:text-white"
                    >
                      Skip for now
                    </button>
                    <span className="hidden font-mono text-[11px] text-white/40 sm:inline">
                      Press Space or Enter to spin
                    </span>
                  </div>
                </>
              )}

              {chestPhase === 'opening' && (
                <>
                  <div className="space-y-1">
                    <div className="font-mono text-xs font-semibold uppercase tracking-[0.22em] text-white/65">
                      Spinning reward...
                    </div>
                    <h3 className="font-display text-3xl font-semibold tracking-tight text-white">
                      {current.label}
                    </h3>
                  </div>

                  {/* Full-width Masked Horizontal Roulette Reel */}
                  <div className="relative w-full max-w-3xl overflow-hidden rounded-[28px] border border-white/20 bg-black/45 py-6 shadow-[0_24px_80px_-16px_rgba(0,0,0,0.8)] backdrop-blur-md">
                    {/* Edge fade vignettes */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 left-0 z-20 w-24 bg-gradient-to-r from-[#07070c]/95 to-transparent"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 right-0 z-20 w-24 bg-gradient-to-l from-[#07070c]/95 to-transparent"
                    />
                    {/* Center winning pointer hairline */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-y-0 left-1/2 z-30 w-[3px] -translate-x-1/2 rounded-full bg-amber-300 shadow-[0_0_20px_rgba(252,211,77,0.9)]"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute left-1/2 top-0 z-30 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-amber-300"
                    />

                    {/* Translating reel strip aligned to 50% center line */}
                    <div className="relative flex items-center" style={{ paddingLeft: '50%' }}>
                      <div
                        className="flex items-center"
                        style={{
                          gap: `${TILE_GAP}px`,
                          transform: `translate3d(-${reelOffset}px, 0, 0)`,
                          transition: reelAnimated
                            ? 'transform 1400ms cubic-bezier(0.11, 0.9, 0.14, 1)'
                            : 'none',
                        }}
                      >
                        {reel.map((tile) => {
                          const rs = RARITY_STYLES[tile.rarity];
                          return (
                            <div
                              key={tile.id}
                              style={{
                                width: `${TILE_WIDTH}px`,
                                backgroundColor: rs.tileBg,
                              }}
                              className={`flex h-36 shrink-0 flex-col items-center justify-center gap-2.5 rounded-2xl border px-2 text-center ${rs.border}`}
                            >
                              {renderPrizeIcon(tile.kind, tile.swatch, 'sm')}
                              <span className="line-clamp-2 text-[11.5px] font-semibold leading-tight text-white">
                                {tile.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </>
              )}

              {chestPhase === 'revealed' && prize && (
                <>
                  <div
                    className={`font-mono text-xs font-semibold uppercase tracking-[0.24em] ${rarity.text}`}
                  >
                    {prize.won ? rarity.label : 'Next time'}
                  </div>
                  <div
                    className={`osmosis-streak-pop flex h-36 w-36 items-center justify-center rounded-[36px] border-2 ${rarity.border}`}
                    style={{
                      backgroundColor: rarity.tileBg,
                      boxShadow: `0 0 80px ${rarity.glow}`,
                    }}
                  >
                    {renderPrizeIcon(prize.kind, prize.swatch, 'lg')}
                  </div>
                  <div className="space-y-2">
                    <h3 className="font-display text-4xl font-semibold tracking-tight text-white sm:text-5xl">
                      {prize.title}
                    </h3>
                    <p className="mx-auto max-w-md text-base text-white/75">{prize.description}</p>
                  </div>

                  <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                    {prize.kind === 'free_library_set' && (
                      <button
                        type="button"
                        onClick={() => {
                          advance();
                          setView('marketplace');
                        }}
                        className="btn-primary rounded-full px-8 py-3 text-sm font-semibold shadow-xl"
                      >
                        Browse Shared Library
                      </button>
                    )}
                    {current.isGuest && (
                      <button
                        type="button"
                        onClick={() => {
                          advance();
                          openAuthModal('register');
                        }}
                        className="rounded-full border border-white/25 bg-white/10 px-6 py-3 text-sm font-medium text-white backdrop-blur-md hover:bg-white/15"
                      >
                        Sign in to save credits
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={advance}
                      className={`${
                        prize.kind === 'free_library_set'
                          ? 'rounded-full border border-white/25 bg-white/10 text-white hover:bg-white/15'
                          : 'btn-primary shadow-xl'
                      } rounded-full px-10 py-3 text-sm font-semibold`}
                    >
                      {queue.length > 1 ? 'Continue' : 'Done'}
                    </button>
                  </div>
                  <span className="hidden font-mono text-[11px] text-white/40 sm:inline">
                    Press Space or Enter
                  </span>
                </>
              )}
            </div>
          );
        })()}
      </div>
    </Portal>
  );
}
