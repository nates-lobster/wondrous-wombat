import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Compass,
  FolderPlus,
  SlidersHorizontal,
  Sparkles,
  UserPlus,
  X,
} from 'lucide-react';
import {
  APP_RELEASE_CHANNEL,
  APP_RELEASE_LABEL,
  TOUR_REPLAY_EVENT,
  UPDATE_TOUR_EVENT,
  readOnboardingSeen,
  requestOpenChangelog,
  writeOnboardingSeen,
} from '../core/version';
import { UPDATE_TOUR_STEPS, type UpdateTourStep } from '../core/changelog';
import { useOsmosis } from '../context/OsmosisContext';
import type { WorkspaceSettings } from '../core/types';
import { ReviewConfigGuideModal } from './ReviewConfigGuideModal';
import { Modal } from './ui/Modal';
import { OsmosisLogo } from './ui/OsmosisLogo';
import { Portal, Z_DIALOG } from './ui/Portal';
import { PromptDialog } from './ui/PromptDialog';
import { useToast } from './ui/ToastProvider';

interface TourStep extends UpdateTourStep {
  showWhen?: () => boolean;
}

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function findVisibleRect(selector?: string): TargetRect | null {
  if (!selector || typeof document === 'undefined') return null;
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(selector));
  for (const el of nodes) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      return {
        top: rect.top,
        left: rect.left,
        width: rect.width,
        height: rect.height,
      };
    }
  }
  return null;
}

export function WelcomeTour() {
  const {
    ready,
    shareToken,
    activeWorkspace,
    updateWorkspaceSettings,
    createWorkspace,
    user,
    openAuthModal,
    setView,
  } = useOsmosis();
  const { pushToast } = useToast();

  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'onboarding' | 'update'>('onboarding');
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  });

  // Post-tour calibration & next-step modals
  const [guideOpen, setGuideOpen] = useState(false);
  const [nextStepOpen, setNextStepOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const savedCalibrationRef = useRef(false);

  const frqEnabled = activeWorkspace.settings.frqEnabled !== false;

  const onboardingSteps = useMemo<TourStep[]>(() => {
    const all: TourStep[] = [
      {
        id: 'welcome',
        title: 'Welcome to Osmosis',
        body: 'You are starting in a sample Cell biology workspace with ready-made Multiple Choice, Free Response, and Key-Point Cards. Take a quick look around before calibrating your settings and creating your own workspace.',
        placement: 'center',
        badge: `${APP_RELEASE_CHANNEL} · ${APP_RELEASE_LABEL}`,
        navigateTo: 'dashboard',
      },
      {
        id: 'dashboard',
        title: 'Overview',
        body: 'Your home screen tracks due questions, your study calendar, and chapter progress. Progress bars use green for mastered, yellow for in progress, and red for due. Switch between Multiple choice and Free Response right in the chapters list.',
        selector: '[data-tour="nav-dashboard"]',
        placement: 'right',
        navigateTo: 'dashboard',
      },
      {
        id: 'start-session',
        title: 'Start session',
        body: 'One button sets up any run—Multiple choice, Free Response, or Cards. Pick your scope, count, and optional timer. Clicking Practice on a chapter skips this menu and starts immediately.',
        selector: '[data-tour="start-review"]',
        placement: 'bottom',
        hint: 'Progress needs 2 correct passes by default before a question counts as mastered.',
        navigateTo: 'dashboard',
      },
      {
        id: 'mcq-flow',
        title: 'Multiple Choice & daily cards',
        body: 'In Multiple Choice runs, answers show "Next in Nd" when right or "Review soon" when missed. Open Source, Ask AI, or Card(s) in place without losing your spot. On Overview, cycle daily takeaways right from this deck.',
        selector: '[data-tour="daily-deck"]',
        placement: 'bottom',
        hint: '1–N pick · Enter confirm · Space pause · E edit · Review missed at session end',
        navigateTo: 'dashboard',
      },
      {
        id: 'frq',
        title: 'Free Response',
        body: 'Practice fill-in-the-blank, short-answer, and multi-step prompts one card at a time. Grade with AI is the default; Self-grade is always available as a free backup. Source, Ask AI, and Card(s) open in pop-ups.',
        selector: '[data-tour="nav-frq"]',
        placement: 'right',
        hint: 'The sample workspace includes 3 Free Response prompts so you can test the flow right away.',
        navigateTo: 'frq',
        showWhen: () => frqEnabled,
      },
      {
        id: 'flashcards',
        title: 'Key-Point Cards',
        body: 'Review one-sided takeaway cards grouped by chapter before or after drilling questions. Move cards between Still learning and Learned as you skim.',
        selector: '[data-tour="nav-flashcards"]',
        placement: 'right',
        hint: '← Still learning · Space cycle · → Learned',
        navigateTo: 'flashcards',
      },
      {
        id: 'library',
        title: 'Question Bank',
        body: 'Every Multiple Choice question, Free Response prompt, and Key-Point Card lives here—Add, Import, and Export are all centralized on this screen.',
        selector: '[data-tour="nav-library"]',
        placement: 'right',
        navigateTo: 'library',
      },
      {
        id: 'library-view',
        title: 'Grouped or Spreadsheet view',
        body: 'Browse items organized by chapter and topic, or switch to Spreadsheet view to scan and bulk-edit wording, answers, and tags quickly.',
        selector: '[data-tour="library-view-toggle"]',
        placement: 'bottom',
        navigateTo: 'library',
      },
      {
        id: 'import-questions',
        title: 'Importing questions',
        body: 'Click Add to copy our free prompt guide into any AI tool, paste or upload the JSON it generates, or upload a PDF directly. Prompts keep topics broad (~10–20 questions each) and skip sub-topics when a chapter is small.',
        selector: '[data-tour="library-add"]',
        placement: 'top-left',
        badge: 'No manual entry needed',
        hint: 'Add → Prompt guide (free) · JSON import · PDF upload',
        navigateTo: 'library',
      },
      {
        id: 'statistics',
        title: 'Statistics',
        body: 'Check streaks, 14-day activity, recent sessions, hardest questions, and your reading pace. Recovery imports stay separate from real accuracy.',
        selector: '[data-tour="nav-statistics"]',
        placement: 'right',
        navigateTo: 'statistics',
      },
      {
        id: 'settings',
        title: 'Settings & replays',
        body: 'Adjust mastery passes, strictness, reading speed, theme, and sync anytime. Click the version number in the sidebar whenever you want to replay this tour or read release notes.',
        selector: '[data-tour="nav-settings"]',
        placement: 'right',
        navigateTo: 'settings',
      },
      {
        id: 'get-started',
        title: 'Ready to set up your study pace?',
        body: 'Run the quick calibration guide to tune mastery passes, reading speed, and defaults. Afterward you can create a blank workspace or make an account to sync across devices.',
        placement: 'center',
        badge: 'Next steps',
        navigateTo: 'dashboard',
      },
    ];
    return all.filter((s) => (s.showWhen ? s.showWhen() : true));
  }, [frqEnabled]);

  const steps = mode === 'update' ? UPDATE_TOUR_STEPS : onboardingSteps;

  // Show full onboarding only for first-time visitors
  useEffect(() => {
    if (!ready || shareToken) return;
    if (!readOnboardingSeen()) {
      const timer = window.setTimeout(() => {
        setMode('onboarding');
        setStepIndex(0);
        setOpen(true);
      }, 350);
      return () => window.clearTimeout(timer);
    }
  }, [ready, shareToken]);

  // Manual replay events
  useEffect(() => {
    const handleOnboarding = () => {
      setMode('onboarding');
      setStepIndex(0);
      setOpen(true);
    };
    const handleUpdate = () => {
      setMode('update');
      setStepIndex(0);
      setOpen(true);
    };
    window.addEventListener(TOUR_REPLAY_EVENT, handleOnboarding);
    window.addEventListener(UPDATE_TOUR_EVENT, handleUpdate);
    return () => {
      window.removeEventListener(TOUR_REPLAY_EVENT, handleOnboarding);
      window.removeEventListener(UPDATE_TOUR_EVENT, handleUpdate);
    };
  }, []);

  const currentStep = steps[Math.min(stepIndex, Math.max(0, steps.length - 1))];

  useEffect(() => {
    if (!open || !currentStep?.navigateTo) return;
    setView(currentStep.navigateTo);
  }, [open, currentStep, setView]);

  const updateRect = useCallback(() => {
    setViewport({ w: window.innerWidth, h: window.innerHeight });
    if (!open || !currentStep?.selector) {
      setTargetRect(null);
      return;
    }
    setTargetRect(findVisibleRect(currentStep.selector));
  }, [open, currentStep]);

  useEffect(() => {
    if (!open) return;
    updateRect();
    const raf = window.requestAnimationFrame(updateRect);
    const t1 = window.setTimeout(updateRect, 120);
    const t2 = window.setTimeout(updateRect, 280);
    window.addEventListener('resize', updateRect);
    window.addEventListener('scroll', updateRect, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect, true);
    };
  }, [open, updateRect]);

  const finishTour = useCallback(() => {
    writeOnboardingSeen();
    setOpen(false);
    setTargetRect(null);
  }, []);

  const handleOpenCalibration = useCallback(() => {
    writeOnboardingSeen();
    savedCalibrationRef.current = false;
    setOpen(false);
    setTargetRect(null);
    setGuideOpen(true);
  }, []);

  const handleCreateWorkspaceClick = useCallback(() => {
    writeOnboardingSeen();
    setOpen(false);
    setTargetRect(null);
    setNextStepOpen(false);
    setCreateOpen(true);
  }, []);

  const handleCreateAccountClick = useCallback(() => {
    writeOnboardingSeen();
    setOpen(false);
    setTargetRect(null);
    setNextStepOpen(false);
    openAuthModal('register');
  }, [openAuthModal]);

  const handleApplyCalibration = useCallback(
    (patch: Partial<WorkspaceSettings>) => {
      savedCalibrationRef.current = true;
      updateWorkspaceSettings(patch);
      pushToast('Study settings saved.', 'success');
    },
    [updateWorkspaceSettings, pushToast]
  );

  const handleCloseCalibration = useCallback(() => {
    setGuideOpen(false);
    if (savedCalibrationRef.current) {
      savedCalibrationRef.current = false;
      setNextStepOpen(true);
    }
  }, []);

  const handleConfirmCreateWorkspace = useCallback(
    (name: string) => {
      createWorkspace(name);
      setCreateOpen(false);
      setView('library');
    },
    [createWorkspace, setView]
  );

  const handleNext = useCallback(() => {
    if (stepIndex >= steps.length - 1) {
      finishTour();
    } else {
      setStepIndex((i) => Math.min(steps.length - 1, i + 1));
    }
  }, [stepIndex, steps.length, finishTour]);

  const handleBack = useCallback(() => {
    setStepIndex((i) => Math.max(0, i - 1));
  }, []);

  const isWelcome = mode === 'onboarding' && stepIndex === 0;
  const isFinishHub = mode === 'onboarding' && currentStep?.id === 'get-started';

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finishTour();
      } else if ((e.key === 'ArrowRight' || e.key === 'Enter' || e.code === 'NumpadEnter') && !isFinishHub) {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft' && stepIndex > 0) {
        e.preventDefault();
        handleBack();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, stepIndex, isFinishHub, finishTour, handleNext, handleBack]);

  const totalCount = mode === 'onboarding' ? Math.max(1, steps.length - 2) : steps.length;
  const displayStep = mode === 'onboarding' ? Math.min(Math.max(1, stepIndex), totalCount) : stepIndex + 1;
  const isLast = stepIndex === steps.length - 1;
  const pad = 6;
  const cardWidth = Math.min(392, viewport.w - 32);

  let cardStyle: React.CSSProperties = {};
  if (open && currentStep) {
    if (!targetRect || currentStep.placement === 'center') {
      cardStyle = {
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)',
        width: isWelcome || isFinishHub ? Math.min(460, viewport.w - 32) : cardWidth,
      };
    } else if (currentStep.placement === 'right') {
      const rawLeft = targetRect.left + targetRect.width + 18;
      const left = Math.min(Math.max(16, rawLeft), viewport.w - cardWidth - 16);
      const rawTop = targetRect.top - 12;
      const top = Math.min(Math.max(16, rawTop), Math.max(16, viewport.h - 280));
      cardStyle = { top, left, width: cardWidth };
    } else if (currentStep.placement === 'bottom') {
      const rawLeft = Math.min(targetRect.left, viewport.w - cardWidth - 16);
      const left = Math.max(16, rawLeft);
      const top = Math.min(targetRect.top + targetRect.height + 16, Math.max(16, viewport.h - 280));
      cardStyle = { top, left, width: cardWidth };
    } else {
      // Align beneath target on its right edge (used for top-right toolbar buttons like Add)
      const rightAlignedLeft = targetRect.left + targetRect.width - cardWidth;
      const left = Math.min(Math.max(16, rightAlignedLeft), viewport.w - cardWidth - 16);
      const spaceBelow = viewport.h - (targetRect.top + targetRect.height);
      if (spaceBelow >= 270) {
        cardStyle = { top: targetRect.top + targetRect.height + 16, left, width: cardWidth };
      } else {
        const bottom = Math.min(Math.max(16, viewport.h - targetRect.top + 16), viewport.h - 240);
        cardStyle = { bottom, left, width: cardWidth };
      }
    }
  }

  return (
    <>
      {open && currentStep && (
        <Portal>
          <div
            role="dialog"
            aria-modal="true"
            aria-label={currentStep.title}
            data-feedback-ignore="true"
            className="fixed inset-0"
            style={{ zIndex: Z_DIALOG + 2 }}
          >
            {targetRect ? (
              <>
                <div className="fixed inset-0" onClick={finishTour} aria-hidden="true" />
                <div
                  aria-hidden="true"
                  className="pointer-events-none fixed transition-all duration-200 ease-out"
                  style={{
                    top: targetRect.top - pad,
                    left: targetRect.left - pad,
                    width: targetRect.width + pad * 2,
                    height: targetRect.height + pad * 2,
                    boxShadow: '0 0 0 9999px rgba(9, 11, 14, 0.72), 0 0 0 2px var(--accent)',
                  }}
                />
              </>
            ) : (
              <div
                className="fixed inset-0 bg-[var(--modal-scrim)]"
                onClick={finishTour}
                aria-hidden="true"
              />
            )}

            <div
              className="glass-panel fixed border border-[var(--border-strong)] p-5 transition-all duration-200 ease-out"
              style={cardStyle}
            >
              {isWelcome ? (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <OsmosisLogo size={42} />
                      <div>
                        <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-[var(--accent-text)]">
                          <Sparkles className="h-3 w-3" />
                          <span>{currentStep.badge}</span>
                        </div>
                        <h2 className="font-display text-xl font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
                          {currentStep.title}
                        </h2>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={finishTour}
                      aria-label="Close welcome tour"
                      className="p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <p className="text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
                    {currentStep.body}
                  </p>

                  <div className="flex items-center justify-between gap-3 border-t border-[var(--glass-line)] pt-4">
                    <button
                      type="button"
                      onClick={finishTour}
                      className="text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
                    >
                      Skip for now
                    </button>
                    <button
                      type="button"
                      onClick={handleNext}
                      className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-medium"
                    >
                      <Compass className="h-3.5 w-3.5" />
                      Start tour
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ) : isFinishHub ? (
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-[var(--accent-text)]">
                        <SlidersHorizontal className="h-3 w-3" />
                        <span>{currentStep.badge}</span>
                      </div>
                      <h2 className="font-display text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                        {currentStep.title}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={finishTour}
                      aria-label="Close tour"
                      className="p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                    {currentStep.body}
                  </p>

                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      onClick={handleOpenCalibration}
                      className="btn-primary flex w-full items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      Calibrate settings
                    </button>

                    <div className={user ? 'grid grid-cols-1 gap-2' : 'grid grid-cols-2 gap-2'}>
                      <button
                        type="button"
                        onClick={handleCreateWorkspaceClick}
                        className="btn-glass flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--text-secondary)]"
                      >
                        <FolderPlus className="h-3.5 w-3.5" />
                        New workspace
                      </button>
                      {!user && (
                        <button
                          type="button"
                          onClick={handleCreateAccountClick}
                          className="btn-glass flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--text-secondary)]"
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          Create account
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 border-t border-[var(--glass-line)] pt-3">
                    <button
                      type="button"
                      onClick={handleBack}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Back
                    </button>
                    <button
                      type="button"
                      onClick={finishTour}
                      className="text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
                    >
                      Keep exploring sample workspace
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2 font-mono text-[10.5px] text-[var(--text-muted)]">
                        <span>
                          {mode === 'update' ? 'Update' : 'Step'} {displayStep} of {totalCount}
                        </span>
                        {currentStep.badge && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-[var(--accent-text)]">{currentStep.badge}</span>
                          </>
                        )}
                      </div>
                      <h2 className="font-display text-[17px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                        {currentStep.title}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={finishTour}
                      aria-label="Exit tour"
                      className="p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                    {currentStep.body}
                  </p>

                  {currentStep.hint && (
                    <div className="border border-[var(--glass-line)] bg-[var(--bg-canvas)]/55 px-3 py-2 font-mono text-[11px] leading-relaxed text-[var(--text-muted)]">
                      {currentStep.hint}
                    </div>
                  )}

                  <div className="h-1 w-full overflow-hidden border border-[var(--border-base)] bg-[var(--bg-canvas)]">
                    <div
                      className="h-full bg-[var(--accent)] transition-all duration-200"
                      style={{ width: `${Math.round((displayStep / totalCount) * 100)}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={finishTour}
                        className="text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
                      >
                        {mode === 'update' ? 'Done' : 'Skip tour'}
                      </button>
                      {mode === 'update' && (
                        <button
                          type="button"
                          onClick={() => {
                            finishTour();
                            requestOpenChangelog('changelog');
                          }}
                          className="text-xs font-medium text-[var(--accent-text)] hover:underline"
                        >
                          Changelog
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {stepIndex > 0 && (
                        <button
                          type="button"
                          onClick={handleBack}
                          className="btn-glass inline-flex h-8 items-center gap-1 px-2.5 text-xs font-medium text-[var(--text-secondary)]"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" />
                          Back
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleNext}
                        className="btn-primary inline-flex h-8 items-center gap-1.5 px-3.5 text-xs font-medium"
                      >
                        <span>{isLast ? 'Finish' : 'Next'}</span>
                        {!isLast && <ArrowRight className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </Portal>
      )}

      <ReviewConfigGuideModal
        open={guideOpen}
        onClose={handleCloseCalibration}
        settings={activeWorkspace.settings}
        workspaceName={activeWorkspace.name}
        onApply={handleApplyCalibration}
      />

      <Modal
        open={nextStepOpen}
        onClose={() => setNextStepOpen(false)}
        title="Settings saved"
        description="Ready to start your own deck, or keep practicing in the sample workspace?"
        size="sm"
        zIndex={Z_DIALOG}
        footer={
          <button
            type="button"
            onClick={() => setNextStepOpen(false)}
            className="text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
          >
            Stay in sample workspace
          </button>
        }
      >
        <div className="space-y-2.5">
          <button
            type="button"
            onClick={handleCreateWorkspaceClick}
            className="btn-primary flex w-full items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium"
          >
            <FolderPlus className="h-3.5 w-3.5" />
            Create new workspace
          </button>
          {!user && (
            <button
              type="button"
              onClick={handleCreateAccountClick}
              className="btn-glass flex w-full items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-[var(--text-secondary)]"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Create account to sync across devices
            </button>
          )}
        </div>
      </Modal>

      <PromptDialog
        open={createOpen}
        title="Create new workspace"
        label="Course or deck name"
        placeholder="e.g. Organic Chemistry"
        confirmLabel="Create workspace"
        onConfirm={handleConfirmCreateWorkspace}
        onCancel={() => setCreateOpen(false)}
      />
    </>
  );
}
