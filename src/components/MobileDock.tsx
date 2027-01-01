import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  BookOpen,
  Check,
  Coins,
  Download,
  Eye,
  FileText,
  FolderPlus,
  Globe,
  Inbox,
  Layers,
  LayoutDashboard,
  LogIn,
  LogOut,
  Monitor,
  Moon,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  Settings,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import type { AppView, ThemeMode } from '../core/types';
import { computeTopicStats, isModeEnabled } from '../core/engine';
import { requestOpenInstallSheet, usePWAInstall } from '../core/usePWAInstall';
import { hapticHold, hapticTap } from '../core/haptics';
import { requestOpenBilling } from '../core/version';
import { useOsmosis } from '../context/OsmosisContext';
import { Modal } from './ui/Modal';
import { WorkspaceFormModal } from './ui/WorkspaceFormModal';
import { PromptDialog } from './ui/PromptDialog';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { Z_DRAWER } from './ui/Portal';

export const DOCK_ACTION_EVENT = 'osmosis:dock-action';
export const STUDY_DOCK_STATE_EVENT = 'osmosis:study-dock-state';
export const STUDY_DOCK_CMD_EVENT = 'osmosis:study-dock-cmd';
export const CARDS_DOCK_STATE_EVENT = 'osmosis:cards-dock-state';

export interface StudyDockState {
  active: boolean;
  phase: 'selecting' | 'confidence' | 'revealed';
  hasSelection: boolean;
  blindRecallActive: boolean;
  paused: boolean;
  revealedCorrect: boolean | null;
  hasCitation: boolean;
  matchingCardCount: number;
  isLast: boolean;
}

export type StudyDockCommand =
  | 'confirm'
  | 'reveal'
  | 'next'
  | 'resume'
  | 'explain'
  | 'card'
  | 'source'
  | 'edit';

export interface CardsDockState {
  stage: 'table' | 'topics' | 'study' | 'done';
  canStartTopics: boolean;
}

const DEFAULT_STUDY_STATE: StudyDockState = {
  active: false,
  phase: 'selecting',
  hasSelection: false,
  blindRecallActive: false,
  paused: false,
  revealedCorrect: null,
  hasCitation: false,
  matchingCardCount: 0,
  isLast: false,
};

const DEFAULT_CARDS_STATE: CardsDockState = {
  stage: 'table',
  canStartTopics: false,
};

const HOLD_MS = 450;

export function dispatchDockAction(view: AppView) {
  window.dispatchEvent(new CustomEvent(DOCK_ACTION_EVENT, { detail: { view } }));
}

export function dispatchStudyDockCommand(cmd: StudyDockCommand) {
  window.dispatchEvent(new CustomEvent(STUDY_DOCK_CMD_EVENT, { detail: { cmd } }));
}

export function MobileDock() {
  const {
    view,
    setView,
    workspaces,
    activeWorkspace,
    switchWorkspace,
    createWorkspace,
    importWorkspace,
    renameWorkspace,
    deleteWorkspace,
    themeMode,
    setThemeMode,
    tabletDockPosition,
    user,
    openAuthModal,
    logoutAccount,
    openRunSetup,
    startRun,
    resumeDraft,
  } = useOsmosis();

  const { isInstallable, isInstalled, install } = usePWAInstall();

  const [studyMenuOpen, setStudyMenuOpen] = useState(false);
  const [moreSheetOpen, setMoreSheetOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<{ id: string; name: string } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);

  const [holding, setHolding] = useState(false);
  const [studyDock, setStudyDock] = useState<StudyDockState>(DEFAULT_STUDY_STATE);
  const [cardsDock, setCardsDock] = useState<CardsDockState>(DEFAULT_CARDS_STATE);

  const dockRef = useRef<HTMLDivElement>(null);
  const holdTimerRef = useRef<number | null>(null);
  const holdVisualTimerRef = useRef<number | null>(null);
  const didLongPressRef = useRef(false);

  const cardsEnabled = isModeEnabled(activeWorkspace.settings, 'cards');
  const frqEnabled = isModeEnabled(activeWorkspace.settings, 'frq');
  const mcqEnabled = isModeEnabled(activeWorkspace.settings, 'mcq');
  const hasDraft = Boolean(activeWorkspace.activeDraft);

  // Sync live MCQ StudyView state into dock
  useEffect(() => {
    const onStudyState = (e: Event) => {
      const detail = (e as CustomEvent<StudyDockState>).detail;
      if (detail) setStudyDock(detail);
    };
    const onCardsState = (e: Event) => {
      const detail = (e as CustomEvent<CardsDockState>).detail;
      if (detail) setCardsDock(detail);
    };
    window.addEventListener(STUDY_DOCK_STATE_EVENT, onStudyState);
    window.addEventListener(CARDS_DOCK_STATE_EVENT, onCardsState);
    return () => {
      window.removeEventListener(STUDY_DOCK_STATE_EVENT, onStudyState);
      window.removeEventListener(CARDS_DOCK_STATE_EVENT, onCardsState);
    };
  }, []);

  // Close menus cleanly on navigation
  useEffect(() => {
    setStudyMenuOpen(false);
    setMoreSheetOpen(false);
    if (view !== 'study') setStudyDock(DEFAULT_STUDY_STATE);
    if (view !== 'flashcards') setCardsDock(DEFAULT_CARDS_STATE);
  }, [view]);

  useEffect(() => {
    if (!studyMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        setStudyMenuOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setStudyMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [studyMenuOpen]);

  const clearHoldTimers = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (holdVisualTimerRef.current !== null) {
      window.clearTimeout(holdVisualTimerRef.current);
      holdVisualTimerRef.current = null;
    }
    setHolding(false);
  };

  useEffect(() => () => clearHoldTimers(), []);

  // Context-aware center orb appearance & state
  const centerConfig = useMemo(() => {
    if (view === 'study' && studyDock.active) {
      if (studyDock.paused) {
        return {
          label: 'Resume session (hold for Home)',
          Icon: Play,
          pulse: false,
          dimmed: false,
        };
      }
      if (studyDock.phase === 'revealed') {
        return {
          label: studyDock.isLast ? 'View summary (hold for Home)' : 'Next question (hold for Home)',
          Icon: ArrowRight,
          pulse: false,
          dimmed: false,
        };
      }
      if (studyDock.blindRecallActive) {
        return {
          label: 'Reveal choices (hold for Home)',
          Icon: Eye,
          pulse: false,
          dimmed: false,
        };
      }
      return {
        label: studyDock.hasSelection ? 'Confirm answer (hold for Home)' : 'Pick an answer first (hold for Home)',
        Icon: Check,
        pulse: studyDock.hasSelection,
        dimmed: !studyDock.hasSelection,
      };
    }

    if (view === 'flashcards') {
      if (cardsDock.stage === 'topics') {
        return {
          label: 'Start reviewing cards (hold for Home)',
          Icon: ArrowRight,
          pulse: cardsDock.canStartTopics,
          dimmed: !cardsDock.canStartTopics,
        };
      }
      return {
        label: 'Cards deck action (hold for Home)',
        Icon: Layers,
        pulse: false,
        dimmed: false,
      };
    }

    if (view === 'library') {
      return {
        label: 'Add material (hold for Home)',
        Icon: Plus,
        pulse: false,
        dimmed: false,
      };
    }

    if (view === 'frq') {
      return {
        label: 'Free response action (hold for Home)',
        Icon: Pencil,
        pulse: false,
        dimmed: false,
      };
    }

    if (hasDraft) {
      return {
        label: 'Resume session (hold for Home)',
        Icon: ArrowRight,
        pulse: false,
        dimmed: false,
      };
    }

    return {
      label: 'Start lesson (hold for Home)',
      Icon: Play,
      pulse: false,
      dimmed: false,
    };
  }, [view, studyDock, cardsDock, hasDraft]);

  const handleSmartStart = () => {
    if (hasDraft) {
      resumeDraft();
      return;
    }
    const topicRows = computeTopicStats(activeWorkspace);
    const hasContent =
      (mcqEnabled && activeWorkspace.questions.length > 0) ||
      (cardsEnabled && activeWorkspace.cards.length > 0) ||
      (frqEnabled && (activeWorkspace.frqPrompts || []).length > 0);
    if (!hasContent) {
      setView('library');
      return;
    }
    if (mcqEnabled && topicRows.length > 0) {
      const started = startRun({
        mode: 'targeted',
        count: 'all',
        prioritizeUnmastered: true,
        label: 'Recommended',
      });
      if (started) return;
    }
    if (cardsEnabled && activeWorkspace.cards.length > 0) {
      setView('flashcards');
      return;
    }
    if (frqEnabled && (activeWorkspace.frqPrompts || []).length > 0) {
      setView('frq');
      return;
    }
    openRunSetup();
  };

  const handleOrbPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    didLongPressRef.current = false;
    clearHoldTimers();

    holdVisualTimerRef.current = window.setTimeout(() => {
      setHolding(true);
    }, 85);

    holdTimerRef.current = window.setTimeout(() => {
      didLongPressRef.current = true;
      setHolding(false);
      setStudyMenuOpen(false);
      hapticHold();
      setView('dashboard');
    }, HOLD_MS);
  };

  const handleOrbClick = () => {
    if (didLongPressRef.current) {
      didLongPressRef.current = false;
      return;
    }
    setStudyMenuOpen(false);

    if (view === 'study' && studyDock.active) {
      if (studyDock.paused) {
        hapticTap();
        dispatchStudyDockCommand('resume');
      } else if (studyDock.phase === 'revealed') {
        hapticTap();
        dispatchStudyDockCommand('next');
      } else if (studyDock.blindRecallActive) {
        hapticTap();
        dispatchStudyDockCommand('reveal');
      } else if (studyDock.hasSelection) {
        hapticTap();
        dispatchStudyDockCommand('confirm');
      }
      return;
    }

    hapticTap();

    if (view === 'dashboard' || view === 'library' || view === 'flashcards' || view === 'frq') {
      dispatchDockAction(view);
      return;
    }

    if (view === 'study') {
      setView('dashboard');
      return;
    }

    handleSmartStart();
  };

  const handleInstallAction = async () => {
    setMoreSheetOpen(false);
    if (isInstallable) {
      const ok = await install();
      if (!ok) {
        requestOpenInstallSheet();
      }
      return;
    }
    requestOpenInstallSheet();
  };

  const renderDockButton = ({
    id,
    label,
    Icon,
    active = false,
    disabled = false,
    tone = 'default',
    variant = 'phone',
    dataTour,
    onClick,
  }: {
    id: string;
    label: string;
    Icon: React.ComponentType<{ className?: string }>;
    active?: boolean;
    disabled?: boolean;
    tone?: 'default' | 'accent';
    variant?: 'phone' | 'tablet';
    dataTour?: string;
    onClick: () => void;
  }) => {
    const isTablet = variant === 'tablet';
    return (
      <button
        key={id}
        type="button"
        data-tour={dataTour}
        disabled={disabled}
        onClick={onClick}
        aria-current={active ? 'page' : undefined}
        className={`flex flex-col items-center justify-center rounded-full font-medium whitespace-nowrap transition-all duration-150 ${
          isTablet
            ? 'min-w-[66px] lg:min-w-[78px] gap-1 px-3 py-1.5 text-[11px]'
            : 'min-w-[52px] flex-1 gap-0.5 px-1.5 py-1.5 text-[10px]'
        } ${
          disabled
            ? 'opacity-35 text-[var(--text-muted)] cursor-not-allowed'
            : active
            ? 'liquid-dock-tab-active text-[var(--text-primary)]'
            : tone === 'accent'
            ? 'text-[var(--accent-text)] hover:text-[var(--text-primary)]'
            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
        }`}
      >
        <Icon
          className={`shrink-0 transition-colors ${
            isTablet ? 'h-[18px] w-[18px]' : 'h-[17px] w-[17px]'
          } ${active || tone === 'accent' ? 'text-[var(--accent-text)]' : ''}`}
        />
        <span className="truncate leading-none">{label}</span>
      </button>
    );
  };

  const hasSecondaryDecks = cardsEnabled || frqEnabled;
  const bothDecksEnabled = cardsEnabled && frqEnabled;
  const studyWrongMode =
    view === 'study' &&
    studyDock.active &&
    studyDock.phase === 'revealed' &&
    studyDock.revealedCorrect === false;

  const studyTabActive =
    view === 'flashcards' ||
    view === 'frq' ||
    view === 'study' ||
    studyMenuOpen;

  const moreTabActive =
    view === 'statistics' ||
    view === 'settings' ||
    view === 'admin' ||
    moreSheetOpen;

  const tabletMoreActive = view === 'admin' || moreSheetOpen;

  const CenterIcon = centerConfig.Icon;

  const renderActionOrb = (placement: 'phone' | 'left' | 'center' | 'right') => {
    const isTablet = placement !== 'phone';
    const marginClass =
      placement === 'left'
        ? 'pr-2 pl-0.5'
        : placement === 'right'
        ? 'pl-2 pr-0.5'
        : isTablet
        ? 'px-2'
        : 'px-1.5';

    return (
      <div className={`relative flex shrink-0 items-center justify-center ${marginClass}`}>
        <button
          type="button"
          onPointerDown={handleOrbPointerDown}
          onPointerUp={clearHoldTimers}
          onPointerLeave={clearHoldTimers}
          onPointerCancel={clearHoldTimers}
          onContextMenu={(e) => e.preventDefault()}
          onClick={handleOrbClick}
          aria-label={centerConfig.label}
          title="Tap for action · Hold for Home"
          className={`liquid-dock-orb relative -my-3.5 flex select-none touch-manipulation items-center justify-center rounded-full transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
            isTablet ? 'h-[56px] w-[56px]' : 'h-[54px] w-[54px]'
          } ${
            holding
              ? 'scale-90'
              : centerConfig.pulse
              ? 'liquid-dock-orb-pulse active:scale-95'
              : 'active:scale-95'
          } ${centerConfig.dimmed ? 'opacity-60' : ''}`}
        >
          {holding && (
            <svg
              viewBox="0 0 60 60"
              className="pointer-events-none absolute -inset-1 h-[62px] w-[62px] -rotate-90"
              aria-hidden="true"
            >
              <circle
                cx="30"
                cy="30"
                r="28"
                fill="none"
                stroke="rgba(255,255,255,0.85)"
                strokeWidth="2.5"
                strokeDasharray="176"
                strokeDashoffset="0"
                strokeLinecap="round"
                style={{
                  animation: `osmosis-hold-ring ${HOLD_MS - 85}ms linear forwards`,
                }}
              />
            </svg>
          )}
          <CenterIcon
            className={`h-5 w-5 ${
              CenterIcon === Play ? 'translate-x-[1px] fill-current' : ''
            }`}
          />
        </button>
      </div>
    );
  };

  // Expanded direct-access tablet navigation buttons
  const tabletButtons: React.ReactNode[] = studyWrongMode
    ? [
        renderDockButton({
          id: 't-dashboard',
          label: 'Home',
          Icon: LayoutDashboard,
          variant: 'tablet',
          onClick: () => setView('dashboard'),
        }),
        renderDockButton({
          id: 't-study-explain',
          label: 'Explain',
          Icon: Sparkles,
          tone: 'accent',
          variant: 'tablet',
          onClick: () => dispatchStudyDockCommand('explain'),
        }),
        renderDockButton({
          id: 't-study-card',
          label: 'Card',
          Icon: Layers,
          disabled: studyDock.matchingCardCount === 0,
          variant: 'tablet',
          onClick: () => dispatchStudyDockCommand('card'),
        }),
        renderDockButton({
          id: 't-study-source',
          label: 'Source',
          Icon: BookOpen,
          disabled: !studyDock.hasCitation,
          tone: studyDock.hasCitation ? 'accent' : 'default',
          variant: 'tablet',
          onClick: () => dispatchStudyDockCommand('source'),
        }),
        renderDockButton({
          id: 't-study-edit',
          label: 'Edit',
          Icon: Pencil,
          variant: 'tablet',
          onClick: () => dispatchStudyDockCommand('edit'),
        }),
        renderDockButton({
          id: 't-more',
          label: 'More',
          Icon: MoreHorizontal,
          active: tabletMoreActive,
          variant: 'tablet',
          onClick: () => setMoreSheetOpen(true),
        }),
      ]
    : [
        renderDockButton({
          id: 't-dashboard',
          label: 'Home',
          Icon: LayoutDashboard,
          active: view === 'dashboard',
          variant: 'tablet',
          dataTour: 'nav-dashboard',
          onClick: () => setView('dashboard'),
        }),
        renderDockButton({
          id: 't-library',
          label: 'Bank',
          Icon: BookOpen,
          active: view === 'library',
          variant: 'tablet',
          dataTour: 'nav-library',
          onClick: () => setView('library'),
        }),
        ...(cardsEnabled
          ? [
              renderDockButton({
                id: 't-cards',
                label: 'Cards',
                Icon: Layers,
                active: view === 'flashcards',
                variant: 'tablet',
                dataTour: 'nav-flashcards',
                onClick: () => setView('flashcards'),
              }),
            ]
          : []),
        ...(frqEnabled
          ? [
              renderDockButton({
                id: 't-frq',
                label: 'FRQ',
                Icon: FileText,
                active: view === 'frq',
                variant: 'tablet',
                dataTour: 'nav-frq',
                onClick: () => setView('frq'),
              }),
            ]
          : []),
        renderDockButton({
          id: 't-statistics',
          label: 'Stats',
          Icon: BarChart3,
          active: view === 'statistics',
          variant: 'tablet',
          onClick: () => setView('statistics'),
        }),
        renderDockButton({
          id: 't-settings',
          label: 'Settings',
          Icon: Settings,
          active: view === 'settings',
          variant: 'tablet',
          onClick: () => setView('settings'),
        }),
        renderDockButton({
          id: 't-more',
          label: 'More',
          Icon: MoreHorizontal,
          active: tabletMoreActive,
          variant: 'tablet',
          onClick: () => setMoreSheetOpen(true),
        }),
      ];

  const tabletMid = Math.floor(tabletButtons.length / 2);

  return (
    <>
      <div
        className="pointer-events-none fixed inset-x-0 bottom-0 flex justify-center px-3 md:px-6 pb-[max(0.75rem,env(safe-area-inset-bottom))] xl:hidden"
        style={{ zIndex: Z_DRAWER }}
      >
        <div
          ref={dockRef}
          className="pointer-events-auto relative w-full max-w-[396px] md:w-fit md:max-w-[calc(100vw-2.5rem)]"
        >
          {/* Liquid Glass popover above phone dock for Study Decks */}
          {studyMenuOpen && (
            <div
              role="menu"
              className="liquid-dock animate-osmosis-in md:hidden absolute bottom-[calc(100%+12px)] right-14 min-w-[200px] overflow-hidden rounded-[22px] p-1.5"
            >
              <div className="relative z-10 space-y-0.5">
              {cardsEnabled && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setStudyMenuOpen(false);
                    setView('flashcards');
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-full px-3 py-2 text-[13px] font-medium transition-colors ${
                    view === 'flashcards'
                      ? 'liquid-dock-tab-active text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/70'
                  }`}
                >
                  <Layers className="h-4 w-4 text-[var(--accent-text)]" />
                  <span>Key-Point Cards</span>
                </button>
              )}
              {frqEnabled && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setStudyMenuOpen(false);
                    setView('frq');
                  }}
                  className={`flex w-full items-center gap-2.5 rounded-full px-3 py-2 text-[13px] font-medium transition-colors ${
                    view === 'frq'
                      ? 'liquid-dock-tab-active text-[var(--text-primary)]'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/70'
                  }`}
                >
                  <FileText className="h-4 w-4 text-[var(--accent-text)]" />
                  <span>Free Response</span>
                </button>
              )}
              </div>
            </div>
          )}

          {/* Phone Liquid Glass Capsule Island (< md) */}
          <nav
            aria-label="Mobile navigation"
            className="liquid-dock relative flex items-center justify-between gap-1 rounded-full px-2 py-1.5 md:hidden"
          >
            <div className="relative z-10 flex w-full items-center justify-between gap-1">
            {studyWrongMode ? (
              <>
                {renderDockButton({
                  id: 'study-explain',
                  label: 'Explain',
                  Icon: Sparkles,
                  tone: 'accent',
                  onClick: () => dispatchStudyDockCommand('explain'),
                })}
                {renderDockButton({
                  id: 'study-card',
                  label: 'Card',
                  Icon: Layers,
                  disabled: studyDock.matchingCardCount === 0,
                  onClick: () => dispatchStudyDockCommand('card'),
                })}
              </>
            ) : (
              <>
                {renderDockButton({
                  id: 'dashboard',
                  label: 'Home',
                  Icon: LayoutDashboard,
                  active: view === 'dashboard',
                  dataTour: 'nav-dashboard',
                  onClick: () => {
                    setStudyMenuOpen(false);
                    setView('dashboard');
                  },
                })}
                {renderDockButton({
                  id: 'library',
                  label: 'Bank',
                  Icon: BookOpen,
                  active: view === 'library',
                  dataTour: 'nav-library',
                  onClick: () => {
                    setStudyMenuOpen(false);
                    setView('library');
                  },
                })}
              </>
            )}

            {renderActionOrb('phone')}

            {studyWrongMode ? (
              <>
                {renderDockButton({
                  id: 'study-source',
                  label: 'Source',
                  Icon: BookOpen,
                  disabled: !studyDock.hasCitation,
                  tone: studyDock.hasCitation ? 'accent' : 'default',
                  onClick: () => dispatchStudyDockCommand('source'),
                })}
                {renderDockButton({
                  id: 'study-edit',
                  label: 'Edit',
                  Icon: Pencil,
                  onClick: () => dispatchStudyDockCommand('edit'),
                })}
              </>
            ) : (
              <>
                {hasSecondaryDecks
                  ? renderDockButton({
                      id: 'decks',
                      label: bothDecksEnabled ? 'Decks' : cardsEnabled ? 'Cards' : 'FRQ',
                      Icon: bothDecksEnabled ? Layers : cardsEnabled ? Layers : FileText,
                      active: studyTabActive,
                      onClick: () => {
                        if (bothDecksEnabled) {
                          setStudyMenuOpen((o) => !o);
                        } else if (cardsEnabled) {
                          setStudyMenuOpen(false);
                          setView('flashcards');
                        } else {
                          setStudyMenuOpen(false);
                          setView('frq');
                        }
                      },
                    })
                  : renderDockButton({
                      id: 'statistics',
                      label: 'Stats',
                      Icon: BarChart3,
                      active: view === 'statistics',
                      onClick: () => {
                        setStudyMenuOpen(false);
                        setView('statistics');
                      },
                    })}

                {renderDockButton({
                  id: 'more',
                  label: 'More',
                  Icon: MoreHorizontal,
                  active: moreTabActive,
                  onClick: () => {
                    setStudyMenuOpen(false);
                    setMoreSheetOpen(true);
                  },
                })}
              </>
            )}
            </div>
          </nav>

          {/* Tablet Liquid Glass Capsule Island (md to < xl) with more options + Left / Center / Right action orb */}
          <nav
            aria-label="Tablet navigation"
            className="liquid-dock relative hidden items-center justify-center gap-1 rounded-full px-2.5 py-1.5 md:flex"
          >
            <div className="relative z-10 flex items-center justify-center gap-1">
            {tabletDockPosition === 'left' && (
              <>
                {renderActionOrb('left')}
                {tabletButtons}
              </>
            )}
            {tabletDockPosition === 'center' && (
              <>
                {tabletButtons.slice(0, tabletMid)}
                {renderActionOrb('center')}
                {tabletButtons.slice(tabletMid)}
              </>
            )}
            {tabletDockPosition === 'right' && (
              <>
                {tabletButtons}
                {renderActionOrb('right')}
              </>
            )}
            </div>
          </nav>
        </div>
      </div>

      {/* More Liquid Glass Bottom Sheet: Workspaces, PWA Install, Appearance, Navigation, Account */}
      <Modal
        open={moreSheetOpen}
        onClose={() => setMoreSheetOpen(false)}
        title="More"
        size="sm"
      >
        <div className="space-y-5">
          {/* Install Osmosis row (hidden automatically once installed in standalone mode) */}
          {!isInstalled && (
            <button
              type="button"
              onClick={() => void handleInstallAction()}
              className="btn-primary flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left text-sm"
            >
              <span className="flex items-center gap-2.5">
                <Download className="h-4 w-4 shrink-0" />
                <span className="font-semibold">Install Osmosis app</span>
              </span>
              <span className="text-[11px] opacity-85">Fullscreen · Offline</span>
            </button>
          )}

          {/* Workspaces Section */}
          <div className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-medium text-[var(--text-muted)]">Workspaces</span>
              <button
                type="button"
                onClick={() => {
                  setMoreSheetOpen(false);
                  setCreateOpen(true);
                }}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-text)] hover:underline"
              >
                <FolderPlus className="h-3.5 w-3.5" />
                New
              </button>
            </div>

            <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
              {workspaces.map((ws) => {
                const isActive = ws.id === activeWorkspace.id;
                return (
                  <div
                    key={ws.id}
                    className={`flex items-center gap-1 rounded-2xl border px-3 py-2 transition-colors ${
                      isActive
                        ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
                        : 'border-[var(--glass-line)] bg-[var(--bg-elevated)]/60'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        switchWorkspace(ws.id);
                        setMoreSheetOpen(false);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                    >
                      <Check
                        className={`h-4 w-4 shrink-0 text-[var(--accent-text)] ${
                          isActive ? 'opacity-100' : 'opacity-0'
                        }`}
                      />
                      <span className="truncate text-sm font-medium text-[var(--text-primary)]">
                        {ws.name}
                      </span>
                      <span className="ml-auto font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        {ws.questions.length} Q
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Rename ${ws.name}`}
                      onClick={() => {
                        setMoreSheetOpen(false);
                        setRenameTarget({ id: ws.id, name: ws.name });
                      }}
                      className="rounded-full p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    {workspaces.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Delete ${ws.name}`}
                        onClick={() => {
                          setMoreSheetOpen(false);
                          setDeleteTarget({ id: ws.id, name: ws.name });
                        }}
                        className="rounded-full p-1.5 text-[var(--text-muted)] hover:bg-red-500/15 hover:text-[var(--state-due)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Views & Settings (phone quick links; Shared Library accessible on both phone & tablet) */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setMoreSheetOpen(false);
                setView('marketplace');
              }}
              className={`col-span-2 flex items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-sm font-medium transition-colors ${
                view === 'marketplace'
                  ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                  : 'border-[var(--glass-line)] bg-[var(--bg-elevated)]/60 text-[var(--text-secondary)]'
              }`}
            >
              <Globe className="h-4 w-4 text-[var(--accent-text)]" />
              <span>Shared Library</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMoreSheetOpen(false);
                setView('statistics');
              }}
              className={`md:hidden flex items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-sm font-medium transition-colors ${
                view === 'statistics'
                  ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                  : 'border-[var(--glass-line)] bg-[var(--bg-elevated)]/60 text-[var(--text-secondary)]'
              }`}
            >
              <BarChart3 className="h-4 w-4 text-[var(--accent-text)]" />
              <span>Statistics</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMoreSheetOpen(false);
                setView('settings');
              }}
              className={`md:hidden flex items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-sm font-medium transition-colors ${
                view === 'settings'
                  ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                  : 'border-[var(--glass-line)] bg-[var(--bg-elevated)]/60 text-[var(--text-secondary)]'
              }`}
            >
              <Settings className="h-4 w-4 text-[var(--accent-text)]" />
              <span>Settings</span>
            </button>
            {user?.isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setMoreSheetOpen(false);
                  setView('admin');
                }}
                className="col-span-2 flex items-center gap-2.5 rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-elevated)]/60 px-3.5 py-2.5 text-sm font-medium text-[var(--text-secondary)]"
              >
                <Inbox className="h-4 w-4 text-[var(--accent-text)]" />
                <span>Admin Dashboard</span>
              </button>
            )}
          </div>

          {/* Appearance Pill Track */}
          <div className="space-y-1.5">
            <div className="px-1 text-xs font-medium text-[var(--text-muted)]">Appearance</div>
            <div className="liquid-track grid grid-cols-3 gap-1 p-1">
              {([
                { id: 'dark', label: 'Dark', Icon: Moon },
                { id: 'light', label: 'Light', Icon: Sun },
                { id: 'system', label: 'System', Icon: Monitor },
              ] as Array<{ id: ThemeMode; label: string; Icon: React.ComponentType<{ className?: string }> }>).map(
                ({ id, label, Icon }) => {
                  const active = themeMode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setThemeMode(id)}
                      aria-pressed={active}
                      className={`flex items-center justify-center gap-1.5 rounded-full py-2 text-xs font-medium transition-all ${
                        active
                          ? 'liquid-thumb text-[var(--text-primary)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{label}</span>
                    </button>
                  );
                }
              )}
            </div>
          </div>

          {/* Account */}
          <div className="border-t border-[var(--glass-line)] pt-3">
            {user ? (
              <div className="space-y-2">
                <div className="truncate px-1 text-xs text-[var(--text-muted)]">{user.email}</div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMoreSheetOpen(false);
                      requestOpenBilling();
                    }}
                    className="btn-glass flex flex-1 items-center justify-center gap-2 rounded-full py-2 text-xs font-medium text-[var(--text-primary)]"
                  >
                    <Coins className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                    AI credits
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreSheetOpen(false);
                      void logoutAccount();
                    }}
                    className="btn-glass flex flex-1 items-center justify-center gap-2 rounded-full py-2 text-xs font-medium text-[var(--state-due)]"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign out
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setMoreSheetOpen(false);
                  openAuthModal('login');
                }}
                className="btn-primary flex w-full items-center justify-center gap-2 rounded-full py-2.5 text-sm font-semibold"
              >
                <LogIn className="h-4 w-4" />
                Sign in to sync
              </button>
            )}
          </div>
        </div>
      </Modal>

      <WorkspaceFormModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreate={(name, patch) => {
          createWorkspace(name, patch);
          setCreateOpen(false);
        }}
        onImport={(ws, opts) => {
          importWorkspace(ws, opts);
          setCreateOpen(false);
        }}
      />

      <PromptDialog
        open={Boolean(renameTarget)}
        title="Rename workspace"
        label="New workspace name"
        defaultValue={renameTarget?.name || ''}
        confirmLabel="Rename"
        onConfirm={(name) => {
          if (renameTarget) renameWorkspace(renameTarget.id, name);
          setRenameTarget(null);
        }}
        onCancel={() => setRenameTarget(null)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete workspace"
        message={`Delete "${deleteTarget?.name || ''}" and all of its questions, cards, and study history? This cannot be undone.`}
        confirmLabel="Delete workspace"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteWorkspace(deleteTarget.id);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  );
}
