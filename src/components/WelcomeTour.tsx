import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Compass, Sparkles, X } from 'lucide-react';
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
import { OsmosisLogo } from './ui/OsmosisLogo';
import { Portal, Z_DIALOG } from './ui/Portal';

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
  const { ready, shareToken, activeWorkspace, setView } = useOsmosis();
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'onboarding' | 'update'>('onboarding');
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  });

  const frqEnabled = activeWorkspace.settings.frqEnabled !== false;

  const onboardingSteps = useMemo<TourStep[]>(() => {
    const all: TourStep[] = [
      {
        id: 'welcome',
        title: 'Welcome to Osmosis',
        body: 'A fast, keyboard-first study instrument built around spaced repetition, active recall, and written rubrics. Core studying, local guest mode, and JSON imports are free forever.',
        placement: 'center',
        badge: `${APP_RELEASE_CHANNEL} · ${APP_RELEASE_LABEL}`,
      },
      {
        id: 'dashboard',
        title: 'Overview',
        body: 'Your daily command center. Cycle through daily key points in the hero deck, check due reviews, and mark chapters or topics as Focus, Light, or Skip.',
        selector: '[data-tour="nav-dashboard"]',
        placement: 'right',
        navigateTo: 'dashboard',
      },
      {
        id: 'start-review',
        title: 'Start review',
        body: 'Launch every review from Overview. Pick between Smart mix or Weakest first, choose a question count, and optionally add a time limit or Blind Recall.',
        selector: '[data-tour="start-review"]',
        placement: 'bottom',
        hint: '1–N pick · Enter confirm · Space pause & hide · F flag · E edit after reveal',
        navigateTo: 'dashboard',
      },
      {
        id: 'frq',
        title: 'FRQ Practice',
        body: 'Practice written free-response prompts and self-grade atomic rubric claims for partial credit that updates the exact same concept mastery used by quizzes.',
        selector: '[data-tour="nav-frq"]',
        placement: 'right',
        hint: '1–N keys toggle rubric claims · Self-grading is free forever',
        showWhen: () => frqEnabled,
      },
      {
        id: 'flashcards',
        title: 'Key-Point Cards',
        body: 'Each chapter sits on the table like a deck of cards. Pick a chapter, choose topics, and review one-sided takeaways Quizlet-style before drilling questions.',
        selector: '[data-tour="nav-flashcards"]',
        placement: 'right',
        hint: '← Still learning · Space Cycle · → Learned',
      },
      {
        id: 'library',
        title: 'Question Bank',
        body: 'Switch between collapsible grouped topics or the Excel-style Spreadsheet view to mass-edit questions and answers. Hit Add for free JSON imports or PDF processing.',
        selector: '[data-tour="nav-library"]',
        placement: 'right',
      },
      {
        id: 'insights',
        title: 'Knowledge Map',
        body: 'Visualize how concepts connect across chapters and spot weak or overdue topics before exam week.',
        selector: '[data-tour="nav-insights"]',
        placement: 'right',
      },
      {
        id: 'statistics',
        title: 'Statistics',
        body: 'Review session history, study streaks, retention trends, and reading-speed fluency. Imported recovery progress stays separated from real accuracy.',
        selector: '[data-tour="nav-statistics"]',
        placement: 'right',
      },
      {
        id: 'settings',
        title: 'Settings & Version',
        body: 'Adjust strictness presets, theme and accent color, sync across devices, hide the version number, or replay either tour anytime.',
        selector: '[data-tour="nav-settings"]',
        placement: 'right',
      },
      {
        id: 'version-changelog',
        title: 'Changelog & Feedback',
        body: 'Click the version number anytime to read release notes, replay the onboarding or "Show me what’s new", or send feedback with the mini Osmosis screen picker.',
        selector: '[data-tour="version-trigger"]',
        placement: 'right',
        badge: 'Always available',
        navigateTo: 'dashboard',
      },
    ];
    return all.filter((s) => (s.showWhen ? s.showWhen() : true));
  }, [frqEnabled]);

  const steps = mode === 'update' ? UPDATE_TOUR_STEPS : onboardingSteps;

  // Show full onboarding ONLY for first-time visitors (returning visitors get Changelog instead)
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

  // Navigate to the target screen for steps that highlight in-page controls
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
    const timer = window.setTimeout(updateRect, 120);
    window.addEventListener('resize', updateRect);
    window.addEventListener('scroll', updateRect, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(timer);
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect, true);
    };
  }, [open, updateRect]);

  const finishTour = useCallback(() => {
    writeOnboardingSeen();
    setOpen(false);
    setTargetRect(null);
  }, []);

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

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        finishTour();
      } else if (e.key === 'ArrowRight' || e.key === 'Enter' || e.code === 'NumpadEnter') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft' && stepIndex > 0) {
        e.preventDefault();
        handleBack();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, stepIndex, finishTour, handleNext, handleBack]);

  if (!open || !currentStep) return null;

  const isWelcome = mode === 'onboarding' && stepIndex === 0;
  const totalCount = mode === 'onboarding' ? steps.length - 1 : steps.length;
  const displayStep = mode === 'onboarding' ? stepIndex : stepIndex + 1;
  const isLast = stepIndex === steps.length - 1;
  const pad = 6;
  const cardWidth = Math.min(372, viewport.w - 32);

  let cardStyle: React.CSSProperties;
  if (!targetRect || currentStep.placement === 'center') {
    cardStyle = {
      top: '50%',
      left: '50%',
      transform: 'translate(-50%, -50%)',
      width: isWelcome ? Math.min(440, viewport.w - 32) : cardWidth,
    };
  } else if (currentStep.placement === 'right') {
    const rawLeft = targetRect.left + targetRect.width + 18;
    const left = Math.min(Math.max(16, rawLeft), viewport.w - cardWidth - 16);
    const rawTop = targetRect.top - 12;
    const top = Math.min(Math.max(16, rawTop), viewport.h - 240);
    cardStyle = { top, left, width: cardWidth };
  } else if (currentStep.placement === 'bottom') {
    const rawLeft = Math.min(targetRect.left, viewport.w - cardWidth - 16);
    const left = Math.max(16, rawLeft);
    const top = Math.min(targetRect.top + targetRect.height + 16, viewport.h - 240);
    cardStyle = { top, left, width: cardWidth };
  } else {
    const left = Math.min(
      Math.max(16, targetRect.left + targetRect.width - cardWidth),
      viewport.w - cardWidth - 16
    );
    const bottom = Math.min(
      Math.max(16, viewport.h - targetRect.top + 16),
      viewport.h - 240
    );
    cardStyle = { bottom, left, width: cardWidth };
  }

  return (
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
  );
}
