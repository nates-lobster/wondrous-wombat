import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Compass, MessageSquarePlus, Sparkles, X } from 'lucide-react';
import {
  APP_RELEASE_CHANNEL,
  APP_RELEASE_LABEL,
  TOUR_REPLAY_EVENT,
  TOUR_STORAGE_KEY,
} from '../core/version';
import { useOsmosis } from '../context/OsmosisContext';
import { OsmosisLogo } from './ui/OsmosisLogo';
import { Portal, Z_DIALOG } from './ui/Portal';

interface TourStep {
  id: string;
  title: string;
  body: string;
  selector?: string;
  placement?: 'right' | 'bottom' | 'top-left' | 'center';
  hint?: string;
  badge?: string;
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

function readSeenFlag(): boolean {
  try {
    return window.localStorage.getItem(TOUR_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeSeenFlag(): void {
  try {
    window.localStorage.setItem(TOUR_STORAGE_KEY, '1');
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export function WelcomeTour() {
  const { ready, shareToken, activeWorkspace } = useOsmosis();
  const [open, setOpen] = useState(false);
  const [stepIndex, setStepIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const [viewport, setViewport] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  });

  const frqEnabled = activeWorkspace.settings.frqEnabled !== false;

  const steps = useMemo<TourStep[]>(() => {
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
        body: 'Your daily command center. Track due reviews, mastery breakdown, and mark chapters or topics as Focus, Light, or Hidden to steer what shows up in your sessions.',
        selector: '[data-tour="nav-dashboard"]',
        placement: 'right',
      },
      {
        id: 'start-review',
        title: 'Start review',
        body: 'Launch a targeted, comprehensive, or timed quiz from any page—and enable Blind Recall before starting if you want to hide choices until you think through an answer.',
        selector: '[data-tour="start-review"]',
        placement: 'bottom',
      },
      {
        id: 'study',
        title: 'Study runner',
        body: 'Built for speed without mouse friction. Smart confidence checks appear only when needed (first exposure, surprise misses, graduation, or slow recalls).',
        selector: '[data-tour="nav-study"]',
        placement: 'right',
        hint: '1–N pick · Enter confirm · Space pause & hide · F flag · E edit after reveal',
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
        body: 'Concise topic briefs and bullet takeaways for quick pre-study or when a concept starts stalling during a quiz.',
        selector: '[data-tour="nav-flashcards"]',
        placement: 'right',
      },
      {
        id: 'library',
        title: 'Question Bank',
        body: 'Manage both Multiple Choice and FRQ prompts in one place. Hit Add to import JSON for free (with copyable AI prompt guides), process a PDF with credits, or write items manually.',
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
        title: 'Settings & Workspaces',
        body: 'Switch strictness presets, set an exam date to tighten review spacing, customize theme and accent color, sync across devices, or replay this walkthrough anytime.',
        selector: '[data-tour="nav-settings"]',
        placement: 'right',
      },
      {
        id: 'feedback',
        title: 'Share alpha feedback anytime',
        body: 'Because this is an alpha release, rough edges are expected—and super helpful to hear about. Click Feedback to type a note, auto-capture a screenshot, annotate right on it, and send bugs or ideas straight to the review inbox.',
        selector: '[data-tour="feedback-fab"]',
        placement: 'top-left',
        badge: 'Always available',
      },
    ];
    return all.filter((s) => (s.showWhen ? s.showWhen() : true));
  }, [frqEnabled]);

  // Show once on first visit (never on shared preview links)
  useEffect(() => {
    if (!ready || shareToken) return;
    if (!readSeenFlag()) {
      const timer = window.setTimeout(() => {
        setStepIndex(0);
        setOpen(true);
      }, 350);
      return () => window.clearTimeout(timer);
    }
  }, [ready, shareToken]);

  // Manual replay event (from Settings or Sidebar version badge)
  useEffect(() => {
    const handleReplay = () => {
      setStepIndex(0);
      setOpen(true);
    };
    window.addEventListener(TOUR_REPLAY_EVENT, handleReplay);
    return () => window.removeEventListener(TOUR_REPLAY_EVENT, handleReplay);
  }, []);

  const currentStep = steps[Math.min(stepIndex, Math.max(0, steps.length - 1))];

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
    window.addEventListener('resize', updateRect);
    window.addEventListener('scroll', updateRect, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect, true);
    };
  }, [open, updateRect]);

  const finishTour = useCallback(() => {
    writeSeenFlag();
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

  // Keyboard navigation while tour is active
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

  const isWelcome = stepIndex === 0;
  const isLast = stepIndex === steps.length - 1;
  const isFeedback = currentStep.id === 'feedback';

  const pad = 6;
  const cardWidth = Math.min(372, viewport.w - 32);

  // Compute safe popover coordinates relative to spotlight target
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
    const rawLeft = targetRect.left + targetRect.width - cardWidth;
    const left = Math.min(Math.max(16, rawLeft), viewport.w - cardWidth - 16);
    const top = Math.min(targetRect.top + targetRect.height + 16, viewport.h - 230);
    cardStyle = { top, left, width: cardWidth };
  } else {
    // top-left (for bottom-right Feedback FAB)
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
        {/* Backdrop or spotlight cutout */}
        {targetRect ? (
          <>
            <div
              className="fixed inset-0"
              onClick={finishTour}
              aria-hidden="true"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none fixed rounded-xl transition-all duration-200 ease-out"
              style={{
                top: targetRect.top - pad,
                left: targetRect.left - pad,
                width: targetRect.width + pad * 2,
                height: targetRect.height + pad * 2,
                boxShadow:
                  '0 0 0 9999px rgba(4, 5, 8, 0.72), 0 0 0 1.5px var(--stripe-accent), 0 0 28px rgba(255, 87, 87, 0.22)',
                borderRadius: isFeedback ? '9999px' : '12px',
              }}
            />
          </>
        ) : (
          <div
            className="fixed inset-0 bg-[#040508]/75 backdrop-blur-[3px]"
            onClick={finishTour}
            aria-hidden="true"
          />
        )}

        {/* Tour card */}
        <div
          className="glass-panel fixed rounded-2xl border border-[var(--glass-line-hover)] p-5 shadow-2xl transition-all duration-200 ease-out"
          style={cardStyle}
        >
          {isWelcome ? (
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]">
                    <OsmosisLogo size={26} className="text-[var(--text-primary)]" />
                  </div>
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
                  className="rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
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
                  <div className="flex items-center gap-2 font-mono text-[10.5px] uppercase tracking-wider text-[var(--text-muted)]">
                    <span>
                      Step {stepIndex} of {steps.length - 1}
                    </span>
                    {currentStep.badge && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[var(--accent-text)]">{currentStep.badge}</span>
                      </>
                    )}
                  </div>
                  <h2 className="font-display flex items-center gap-2 text-[17px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                    {isFeedback && (
                      <MessageSquarePlus className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
                    )}
                    <span>{currentStep.title}</span>
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={finishTour}
                  aria-label="Exit tour"
                  className="rounded-lg p-1 text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                {currentStep.body}
              </p>

              {currentStep.hint && (
                <div className="rounded-lg border border-[var(--glass-line)] bg-[var(--bg-canvas)]/55 px-3 py-2 font-mono text-[11px] leading-relaxed text-[var(--text-muted)]">
                  {currentStep.hint}
                </div>
              )}

              {/* Step progress bar */}
              <div className="h-[2px] w-full overflow-hidden rounded-full bg-[var(--border-hairline)]">
                <div
                  className="h-full bg-[var(--stripe-accent)] transition-all duration-200"
                  style={{ width: `${Math.round((stepIndex / (steps.length - 1)) * 100)}%` }}
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={finishTour}
                  className="text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)]"
                >
                  Skip tour
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleBack}
                    className="btn-glass inline-flex h-8 items-center gap-1 px-2.5 text-xs font-medium text-[var(--text-secondary)]"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Back
                  </button>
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
