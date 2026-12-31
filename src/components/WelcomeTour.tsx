import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Coins,
  Copy,
  FileUp,
  FolderPlus,
  Mail,
  MousePointer2,
  Play,
  SkipForward,
  X,
} from 'lucide-react';
import {
  TOUR_REPLAY_EVENT,
  UPDATE_TOUR_EVENT,
  readOnboardingProfile,
  readOnboardingSeen,
  requestOpenChangelog,
  writeOnboardingProfile,
  writeOnboardingSeen,
  type OnboardingGoal,
  type OnboardingProfile,
} from '../core/version';
import { UPDATE_TOUR_STEPS } from '../core/changelog';
import {
  DEMO_CHAPTER,
  DEMO_Q_EASY_ID,
  DEMO_Q_TYPO_ID,
  DEMO_Q_WRONG_ID,
  DEMO_TOPIC,
} from '../core/seed';
import { MCQ_PROMPT_GUIDE_MD } from '../core/promptGuides';
import {
  STRICTNESS_PRESETS,
  getEnabledModes,
  modesToSettingsPatch,
} from '../core/engine';
import type {
  RunCountOption,
  StrictnessPresetId,
  StudyContentMode,
  WorkspaceSettings,
} from '../core/types';
import { useOsmosis } from '../context/OsmosisContext';
import { OsmosisLogo } from './ui/OsmosisLogo';
import { Portal, Z_DIALOG } from './ui/Portal';
import { useToast } from './ui/ToastProvider';
import { ColorSwatchRow, StudyModeChecklist } from './ui/WorkspaceFormModal';
import { LiquidSegmented, LiquidSwitch } from './ui/LiquidControls';

type FlowPhase =
  | 'closed'
  | 'welcome'
  | 'calibrate'
  | 'demo'
  | 'account'
  | 'create_workspace'
  | 'credits'
  | 'update_tour';

type DemoStepId =
  | 'q1_select'
  | 'q1_next'
  | 'q2_select'
  | 'q2_card'
  | 'q2_explain'
  | 'q2_source'
  | 'q2_next'
  | 'q3_select'
  | 'q3_flag'
  | 'q3_edit'
  | 'q3_finish';

interface DemoStepDef {
  id: DemoStepId;
  title: string;
  body: string;
  selector: string;
}

const DEMO_STEPS: DemoStepDef[] = [
  {
    id: 'q1_select',
    title: 'Try an easy question',
    body: 'Pick the right answer, then press Confirm (or Enter).',
    selector: '[data-tour="study-options"]',
  },
  {
    id: 'q1_next',
    title: 'Right answer!',
    body: 'Notice "Next in Nd" — spaced repetition pushes correct items further out. Click Next to continue.',
    selector: '[data-tour="study-next"]',
  },
  {
    id: 'q2_select',
    title: 'Now try a tough one',
    body: 'Pick any option and confirm — you will miss this one on purpose so we can show the study tools.',
    selector: '[data-tour="study-options"]',
  },
  {
    id: 'q2_card',
    title: 'Open the Key-Point Card',
    body: 'Missed a question? Tap Card for a fast summary without leaving the quiz.',
    selector: '[data-tour="study-card"]',
  },
  {
    id: 'q2_explain',
    title: 'Try AI Explain',
    body: 'Tap Explain for a breakdown of every choice. (Free preview during this lesson.)',
    selector: '[data-tour="study-explain"]',
  },
  {
    id: 'q2_source',
    title: 'Verify the linked Source',
    body: 'Tap Source to jump straight to the exact excerpt your question came from.',
    selector: '[data-tour="study-source"]',
  },
  {
    id: 'q2_next',
    title: 'One last question',
    body: 'Click Next — keep an eye out for a sneaky mistake.',
    selector: '[data-tour="study-next"]',
  },
  {
    id: 'q3_select',
    title: 'Spot the mistake',
    body: 'Pick "Press E" and confirm. Notice how choice 3 is misspelled and wrongly marked correct.',
    selector: '[data-tour="study-options"]',
  },
  {
    id: 'q3_flag',
    title: 'Flag it for review',
    body: 'Tap Flag (or press F) to bookmark this question in your Question Bank so you can revisit it later.',
    selector: '[data-tour="study-flag"]',
  },
  {
    id: 'q3_edit',
    title: 'Fix it with Edit',
    body: 'Tap Edit (or press E) to fix the spelling of "panceake" and mark "Press E" as the correct answer.',
    selector: '[data-tour="study-edit"]',
  },
  {
    id: 'q3_finish',
    title: 'Nice fix!',
    body: 'You know the full Osmosis loop. Click View summary to set up your own workspace.',
    selector: '[data-tour="study-next"]',
  },
];

const USE_CASE_OPTIONS: Array<{ id: OnboardingGoal; label: string; desc: string }> = [
  { id: 'exam_prep', label: 'Upcoming exam', desc: 'Midterms, finals, or standardized tests' },
  { id: 'coursework', label: 'Ongoing course', desc: 'Weekly lectures & textbooks' },
  { id: 'boards', label: 'Boards / certification', desc: 'MCAT, USMLE, bar, or licensing' },
  { id: 'self_study', label: 'Self-study', desc: 'Learning a subject at your own pace' },
  { id: 'other', label: 'Just exploring', desc: 'Trying out Osmosis first' },
];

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
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      return { top: r.top, left: r.left, width: r.width, height: r.height };
    }
  }
  return null;
}

function overlapArea(a: TargetRect, b: TargetRect): number {
  const xOverlap = Math.max(0, Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left));
  const yOverlap = Math.max(0, Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top));
  return xOverlap * yOverlap;
}

export function WelcomeTour() {
  const {
    ready,
    shareToken,
    activeWorkspace,
    updateWorkspaceSettings,
    createWorkspace,
    startRun,
    user,
    openAuthModal,
    openPdfUpload,
    setView,
  } = useOsmosis();
  const { pushToast } = useToast();

  const [phase, setPhase] = useState<FlowPhase>('closed');
  const [calStep, setCalStep] = useState(0);
  const [demoStepIdx, setDemoStepIdx] = useState(0);
  const [updateStepIdx, setUpdateStepIdx] = useState(0);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const [contentRect, setContentRect] = useState<TargetRect | null>(null);
  const [modalObscuring, setModalObscuring] = useState(false);
  const [viewport, setViewport] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 720,
  });

  // Calibration state (carried into both starter workspace & new user workspace)
  const existingProfile = useMemo(() => readOnboardingProfile(), []);
  const [useCase, setUseCase] = useState<OnboardingGoal>(existingProfile?.useCase || 'exam_prep');
  const [subject, setSubject] = useState(existingProfile?.subject || '');
  const [examDate, setExamDate] = useState(
    existingProfile?.examDate || activeWorkspace.settings.targetExamDate || ''
  );
  const [passesToMaster, setPassesToMaster] = useState(
    existingProfile?.passesToMaster || activeWorkspace.settings.passesToMasterOverride || 2
  );
  const [enabledModes, setEnabledModes] = useState<StudyContentMode[]>(() => {
    if (existingProfile?.enabledModes?.length) return existingProfile.enabledModes;
    return getEnabledModes(activeWorkspace.settings);
  });
  const [wsColor, setWsColor] = useState<string | null>(
    existingProfile?.accentColor ?? activeWorkspace.settings.accentColor ?? null
  );
  const [strictnessPreset, setStrictnessPreset] = useState<StrictnessPresetId>(
    activeWorkspace.settings.strictnessPreset || 'standard'
  );
  const [defaultCount, setDefaultCount] = useState<RunCountOption>(
    activeWorkspace.settings.defaultCount || 10
  );
  const [confidenceEnabled, setConfidenceEnabled] = useState(
    Boolean(activeWorkspace.settings.confidenceEnabled)
  );
  const [shuffleOptions, setShuffleOptions] = useState(
    activeWorkspace.settings.shuffleOptions !== false
  );
  const [blindRecallDefault, setBlindRecallDefault] = useState(
    Boolean(activeWorkspace.settings.blindRecallDefault)
  );

  // Create-workspace form state
  const [wsName, setWsName] = useState('');
  const [wsCreated, setWsCreated] = useState(false);
  const awaitingAuthRef = useRef(false);

  // Trigger welcoming onboarding automatically on first visit (no sign-up wall)
  useEffect(() => {
    if (!ready || shareToken) return;
    if (!readOnboardingSeen()) {
      const timer = window.setTimeout(() => {
        setCalStep(0);
        setPhase('welcome');
      }, 280);
      return () => window.clearTimeout(timer);
    }
  }, [ready, shareToken]);

  // Manual replay / update tour listeners
  useEffect(() => {
    const onReplay = () => {
      setCalStep(0);
      setWsCreated(false);
      setPhase('welcome');
    };
    const onUpdate = () => {
      setUpdateStepIdx(0);
      setPhase('update_tour');
    };
    window.addEventListener(TOUR_REPLAY_EVENT, onReplay);
    window.addEventListener(UPDATE_TOUR_EVENT, onUpdate);
    return () => {
      window.removeEventListener(TOUR_REPLAY_EVENT, onReplay);
      window.removeEventListener(UPDATE_TOUR_EVENT, onUpdate);
    };
  }, []);

  // Auto-advance from account step once user finishes signing in / registering
  useEffect(() => {
    if (user && awaitingAuthRef.current) {
      awaitingAuthRef.current = false;
      setWsName(subject.trim() || 'My Course');
      setPhase('create_workspace');
      pushToast('Account connected — free trial credits ready!', 'success');
    }
  }, [user, subject, pushToast]);

  const currentDemoStep = DEMO_STEPS[Math.min(demoStepIdx, DEMO_STEPS.length - 1)];

  // Track whether a modal dialog (Card / Explain / Source / Edit) is open during the demo
  useEffect(() => {
    if (phase !== 'demo') {
      setModalObscuring(false);
      return;
    }
    const check = () => {
      const modal = document.querySelector('[role="dialog"][aria-modal="true"]');
      setModalObscuring(Boolean(modal));
    };
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [phase]);

  // Listen for real StudyView actions to auto-advance the interactive demo
  useEffect(() => {
    if (phase !== 'demo') return;
    const onDemoEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ type?: string; questionId?: string }>).detail;
      if (!detail?.type) return;
      const step = DEMO_STEPS[demoStepIdx];
      if (!step) return;

      if (detail.type === 'answered' && detail.questionId === DEMO_Q_EASY_ID && step.id === 'q1_select') {
        setDemoStepIdx(DEMO_STEPS.findIndex((s) => s.id === 'q1_next'));
      } else if (detail.type === 'answered' && detail.questionId === DEMO_Q_WRONG_ID && step.id === 'q2_select') {
        setDemoStepIdx(DEMO_STEPS.findIndex((s) => s.id === 'q2_card'));
      } else if (detail.type === 'card-opened' && step.id === 'q2_card') {
        setDemoStepIdx(DEMO_STEPS.findIndex((s) => s.id === 'q2_explain'));
      } else if (detail.type === 'explain-opened' && step.id === 'q2_explain') {
        setDemoStepIdx(DEMO_STEPS.findIndex((s) => s.id === 'q2_source'));
      } else if (detail.type === 'source-opened' && step.id === 'q2_source') {
        setDemoStepIdx(DEMO_STEPS.findIndex((s) => s.id === 'q2_next'));
      } else if (detail.type === 'answered' && detail.questionId === DEMO_Q_TYPO_ID && step.id === 'q3_select') {
        setDemoStepIdx(DEMO_STEPS.findIndex((s) => s.id === 'q3_flag'));
      } else if (detail.type === 'flagged' && step.id === 'q3_flag') {
        setDemoStepIdx(DEMO_STEPS.findIndex((s) => s.id === 'q3_edit'));
      } else if (detail.type === 'edit-saved' && step.id === 'q3_edit') {
        setDemoStepIdx(DEMO_STEPS.findIndex((s) => s.id === 'q3_finish'));
      }
    };
    window.addEventListener('osmosis:demo-event', onDemoEvent);
    return () => window.removeEventListener('osmosis:demo-event', onDemoEvent);
  }, [phase, demoStepIdx]);

  // Advance demo cursor automatically when user clicks Next inside StudyView
  useEffect(() => {
    if (phase !== 'demo') return;
    const cursor = activeWorkspace.activeDraft?.cursor;
    const activeQ = activeWorkspace.activeDraft?.items[cursor ?? -1]?.questionId;
    if (!activeWorkspace.activeDraft && currentDemoStep?.id === 'q3_finish') {
      setWsName(subject.trim() || 'My Course');
      setPhase(user ? 'create_workspace' : 'account');
      return;
    }
    if (activeQ === DEMO_Q_WRONG_ID && currentDemoStep?.id === 'q1_next') {
      setDemoStepIdx(DEMO_STEPS.findIndex((s) => s.id === 'q2_select'));
    } else if (activeQ === DEMO_Q_TYPO_ID && currentDemoStep?.id === 'q2_next') {
      setDemoStepIdx(DEMO_STEPS.findIndex((s) => s.id === 'q3_select'));
    }
  }, [phase, activeWorkspace.activeDraft, currentDemoStep, subject, user]);

  // Compute target element + main study content bounding rects so bubble avoids blocking content
  const activeSelector =
    phase === 'demo' && !modalObscuring
      ? currentDemoStep?.selector
      : phase === 'update_tour'
      ? UPDATE_TOUR_STEPS[updateStepIdx]?.selector
      : undefined;

  const updateRect = useCallback(() => {
    setViewport({ w: window.innerWidth, h: window.innerHeight });
    if (!activeSelector) {
      setTargetRect(null);
      setContentRect(null);
      return;
    }
    setTargetRect(findVisibleRect(activeSelector));
    setContentRect(findVisibleRect('[data-tour="study-article"]'));
  }, [activeSelector]);

  useEffect(() => {
    if (phase !== 'demo' && phase !== 'update_tour') return;
    updateRect();
    const raf = window.requestAnimationFrame(updateRect);
    const id = window.setInterval(updateRect, 300);
    window.addEventListener('resize', updateRect);
    window.addEventListener('scroll', updateRect, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearInterval(id);
      window.removeEventListener('resize', updateRect);
      window.removeEventListener('scroll', updateRect, true);
    };
  }, [phase, updateRect]);

  useEffect(() => {
    if (phase !== 'update_tour') return;
    const step = UPDATE_TOUR_STEPS[updateStepIdx];
    if (step?.navigateTo) setView(step.navigateTo);
  }, [phase, updateStepIdx, setView]);

  const buildSettingsPatch = useCallback((): Partial<WorkspaceSettings> => {
    return {
      ...modesToSettingsPatch(enabledModes),
      accentColor: wsColor,
      strictnessPreset,
      passesToMasterOverride: passesToMaster,
      targetExamDate: examDate || null,
      examDate: examDate || null,
      defaultCount,
      confidenceEnabled,
      shuffleOptions,
      blindRecallDefault,
    };
  }, [
    enabledModes,
    wsColor,
    strictnessPreset,
    passesToMaster,
    examDate,
    defaultCount,
    confidenceEnabled,
    shuffleOptions,
    blindRecallDefault,
  ]);

  const persistProfile = useCallback(() => {
    const modePatch = modesToSettingsPatch(enabledModes);
    const profile: OnboardingProfile = {
      useCase,
      subject: subject.trim(),
      examDate: examDate || null,
      questionFormat: modePatch.questionFormat || 'both',
      enabledModes,
      accentColor: wsColor,
      passesToMaster,
      updatedAt: new Date().toISOString(),
    };
    writeOnboardingProfile(profile);
  }, [useCase, subject, examDate, enabledModes, wsColor, passesToMaster]);

  const handleStartDemoLesson = useCallback(() => {
    persistProfile();
    updateWorkspaceSettings(buildSettingsPatch());

    // Start scripted 3-question Osmosis lesson in exact order (no shuffle)
    const demoIds = [DEMO_Q_EASY_ID, DEMO_Q_WRONG_ID, DEMO_Q_TYPO_ID].filter((id) =>
      activeWorkspace.questions.some((q) => q.id === id)
    );
    const started =
      demoIds.length === 3
        ? startRun({
            mode: 'targeted',
            count: 'all',
            questionIds: demoIds,
            chapters: [DEMO_CHAPTER],
            topic: DEMO_TOPIC,
            label: 'Osmosis interactive lesson',
          })
        : startRun({
            mode: 'targeted',
            count: 5,
            label: 'Osmosis interactive lesson',
          });

    if (started) {
      setDemoStepIdx(0);
      setPhase('demo');
    } else {
      setWsName(subject.trim() || 'My Course');
      setPhase(user ? 'create_workspace' : 'account');
    }
  }, [
    persistProfile,
    updateWorkspaceSettings,
    buildSettingsPatch,
    activeWorkspace.questions,
    startRun,
    subject,
    user,
  ]);

  const handleFinishOnboarding = useCallback(() => {
    writeOnboardingSeen();
    setPhase('closed');
    setTargetRect(null);
    setContentRect(null);
  }, []);

  const handleSkipDemo = useCallback(() => {
    setWsName(subject.trim() || 'My Course');
    setPhase(user ? 'create_workspace' : 'account');
  }, [subject, user]);

  const handleCreateOwnWorkspace = useCallback(
    (nextAction: 'pdf' | 'prompt' | 'skip') => {
      const cleanName = wsName.trim() || subject.trim() || 'My Course';
      if (!wsCreated) {
        createWorkspace(cleanName, buildSettingsPatch());
        setWsCreated(true);
      }
      if (nextAction === 'pdf') {
        writeOnboardingSeen();
        setPhase('closed');
        setView('library');
        window.setTimeout(() => openPdfUpload(), 120);
      } else if (nextAction === 'prompt') {
        void navigator.clipboard.writeText(MCQ_PROMPT_GUIDE_MD).catch(() => {});
        pushToast('Free prompt guide copied! Paste it into any AI tool, then import JSON.', 'success');
        writeOnboardingSeen();
        setPhase('closed');
        setView('library');
      } else {
        setPhase(user ? 'credits' : 'closed');
        if (!user) {
          writeOnboardingSeen();
          setView('dashboard');
        }
      }
    },
    [wsName, subject, wsCreated, createWorkspace, buildSettingsPatch, setView, openPdfUpload, pushToast, user]
  );

  // Live exam-date preview inside calibration
  const examPreview = useMemo(() => {
    if (!examDate) return null;
    const ms = Date.parse(`${examDate}T23:59:59Z`) - Date.now();
    if (!Number.isFinite(ms)) return null;
    const daysToExam = Math.ceil(ms / 86_400_000);
    if (daysToExam < 0) return { daysToExam, studyDays: 0, sampleDaily: 0, isPast: true, inBuffer: false };
    const inBuffer = daysToExam <= 7;
    const studyDays = Math.max(1, daysToExam - 7);
    const sampleBank = 100;
    const sampleDaily = Math.ceil((sampleBank * passesToMaster) / studyDays);
    return { daysToExam, studyDays, sampleDaily, isPast: false, inBuffer };
  }, [examDate, passesToMaster]);

  // Non-blocking walkthrough bubble positioning:
  // Always dock in an open viewport edge/corner that avoids BOTH the highlighted
  // target and the main study question card so content is never covered.
  const margin = 16;
  const estBubbleH = 148;
  const isCompactViewport = viewport.w < 1024;
  const bubbleWidth = isCompactViewport
    ? Math.min(viewport.w - margin * 2, 460)
    : Math.min(284, Math.max(230, viewport.w * 0.22));

  let cursorPos: { top: number; left: number } | null = null;
  let bubbleStyle: React.CSSProperties = {
    bottom: margin,
    right: margin,
    width: bubbleWidth,
  };

  if (phase === 'demo' && !modalObscuring) {
    if (targetRect) {
      const cx = targetRect.left + Math.min(targetRect.width * 0.55, targetRect.width - 14);
      const cy = targetRect.top + Math.min(targetRect.height * 0.65, targetRect.height - 6);
      cursorPos = {
        top: Math.max(8, Math.min(viewport.h - 28, cy)),
        left: Math.max(8, Math.min(viewport.w - 28, cx)),
      };
    }

    if (isCompactViewport) {
      // On narrow/tablet viewports, dock neatly at bottom edge (or top-right if target is near bottom)
      const targetLow = targetRect ? targetRect.top + targetRect.height > viewport.h - estBubbleH - 36 : false;
      bubbleStyle = targetLow
        ? {
            top: 64,
            left: Math.max(margin, (viewport.w - bubbleWidth) / 2),
            width: bubbleWidth,
          }
        : {
            bottom: margin,
            left: Math.max(margin, (viewport.w - bubbleWidth) / 2),
            width: bubbleWidth,
          };
    } else {
      // Desktop: evaluate open corners/margins outside the main question card
      const candidates: Array<{ style: React.CSSProperties; rect: TargetRect; pref: number }> = [
        {
          style: { bottom: margin, right: margin, width: bubbleWidth },
          rect: { top: viewport.h - margin - estBubbleH, left: viewport.w - margin - bubbleWidth, width: bubbleWidth, height: estBubbleH },
          pref: 0,
        },
        {
          style: { top: 72, right: margin, width: bubbleWidth },
          rect: { top: 72, left: viewport.w - margin - bubbleWidth, width: bubbleWidth, height: estBubbleH },
          pref: 1,
        },
        {
          style: { bottom: margin, left: margin, width: bubbleWidth },
          rect: { top: viewport.h - margin - estBubbleH, left: margin, width: bubbleWidth, height: estBubbleH },
          pref: 2,
        },
        {
          style: { top: 72, left: margin, width: bubbleWidth },
          rect: { top: 72, left: margin, width: bubbleWidth, height: estBubbleH },
          pref: 3,
        },
      ];

      let best = candidates[0];
      let bestScore = Infinity;
      for (const c of candidates) {
        const targetOverlap = targetRect ? overlapArea(c.rect, targetRect) : 0;
        const articleOverlap = contentRect ? overlapArea(c.rect, contentRect) : 0;
        // Heavily penalize overlapping either the target or the question card
        const score = targetOverlap * 10 + articleOverlap * 2 + c.pref;
        if (score < bestScore) {
          bestScore = score;
          best = c;
        }
      }
      bubbleStyle = best.style;
    }
  }

  if (phase === 'closed') return null;

  return (
    <Portal>
      {/* ===================== PHASE 0: WELCOMING ARRIVAL ===================== */}
      {phase === 'welcome' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Welcome to Osmosis"
          className="fixed inset-0 flex items-center justify-center bg-[var(--modal-scrim)] p-4"
          style={{ zIndex: Z_DIALOG }}
        >
          <div className="glass-overlay w-full max-w-md overflow-hidden">
            <div className="flex items-center justify-between px-6 pt-5">
              <div className="flex items-center gap-2.5">
                <OsmosisLogo size={32} className="shrink-0" />
                <span className="font-display text-base font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                  Osmosis
                </span>
              </div>
              <button
                type="button"
                onClick={handleFinishOnboarding}
                aria-label="Close welcome screen"
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 px-6 py-6">
              <h2 className="font-display text-2xl font-semibold tracking-[-0.025em] text-[var(--text-primary)] text-balance">
                Welcome — study at a pace that sticks.
              </h2>
              <p className="text-sm leading-relaxed text-[var(--text-secondary)]">
                You’re starting inside <strong className="text-[var(--text-primary)]">Osmosis Basics</strong>, a tiny starter workspace that walks you through how cards, active recall, and spaced repetition fit together. No sign-up needed to explore.
              </p>
              <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                Whenever you’re ready, we’ll take a minute to pick the study modes you want and try three quick sample questions.
              </p>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-[var(--glass-line)] px-6 py-4">
              <button
                type="button"
                onClick={handleFinishOnboarding}
                className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                I’ll explore on my own
              </button>
              <button
                type="button"
                onClick={() => {
                  setCalStep(0);
                  setPhase('calibrate');
                }}
                className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium"
              >
                Get started
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================== PHASE 1: GENTLE CALIBRATION ===================== */}
      {phase === 'calibrate' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Personalize Osmosis"
          className="fixed inset-0 flex items-center justify-center bg-[var(--modal-scrim)] p-4"
          style={{ zIndex: Z_DIALOG }}
        >
          <div className="glass-overlay w-full max-w-lg overflow-hidden">
            <div className="flex items-start justify-between gap-3 border-b border-[var(--glass-line)] px-5 py-4">
              <div className="flex items-center gap-3">
                <OsmosisLogo size={32} className="shrink-0" />
                <div>
                  <div className="font-mono text-[10.5px] text-[var(--accent-text)] tabular-nums">
                    Step {calStep + 1} of 4 · Optional preferences
                  </div>
                  <h2 className="font-display text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                    {calStep === 0 && 'What brings you here?'}
                    {calStep === 1 && 'Exam date & mastery passes'}
                    {calStep === 2 && 'Pick what you want to use'}
                    {calStep === 3 && 'Study feel & color'}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                onClick={handleFinishOnboarding}
                aria-label="Close setup"
                className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {calStep === 0 && (
                <>
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    Pick whichever fits best so we can keep your workspace focused on what matters.
                  </p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {USE_CASE_OPTIONS.map((opt) => {
                      const active = useCase === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setUseCase(opt.id)}
                          className={`border p-3 text-left transition-colors ${
                            active
                              ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
                              : 'border-[var(--border-base)] bg-[var(--bg-canvas)]/45 hover:border-[var(--border-strong)]'
                          }`}
                        >
                          <div className="text-xs font-semibold text-[var(--text-primary)]">{opt.label}</div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">{opt.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                  <label className="block pt-1 text-xs font-medium text-[var(--text-secondary)]">
                    Subject or course name (optional)
                    <input
                      type="text"
                      value={subject}
                      onChange={(e) => setSubject(e.target.value)}
                      placeholder="e.g. Organic Chemistry, MCAT Biology, Bar Exam"
                      maxLength={60}
                      className="glass-input mt-1.5 w-full px-3 py-2 text-sm"
                    />
                  </label>
                </>
              )}

              {calStep === 1 && (
                <>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-medium text-[var(--text-secondary)]">
                      Do you have an exam date? (optional)
                      <div className="mt-1.5 flex items-center gap-2">
                        <input
                          type="date"
                          value={examDate}
                          onChange={(e) => setExamDate(e.target.value)}
                          className="glass-input h-9 flex-1 px-3 font-mono text-xs"
                        />
                        {examDate && (
                          <button
                            type="button"
                            onClick={() => setExamDate('')}
                            className="btn-glass h-9 px-3 text-xs"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                    </label>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      If set, a quiet daily goal bar paces your review so you finish 1 week before your exam.
                    </p>
                  </div>

                  <div className="space-y-2 border-t border-[var(--border-hairline)] pt-4">
                    <div className="text-xs font-medium text-[var(--text-secondary)]">
                      Passes through the material
                    </div>
                    <LiquidSegmented<number>
                      ariaLabel="Passes through the material"
                      fullWidth
                      tone="accent"
                      value={passesToMaster}
                      onChange={setPassesToMaster}
                      options={[
                        { value: 1, label: '1 pass', hint: 'Faster refresh' },
                        { value: 2, label: '2 passes', hint: 'Recommended' },
                        { value: 3, label: '3 passes', hint: 'Thorough prep' },
                      ]}
                    />
                  </div>

                  {examPreview && !examPreview.isPast && (
                    <div className="border border-[var(--border-base)] bg-[var(--bg-canvas)]/55 px-3.5 py-2.5 text-xs text-[var(--text-secondary)] tabular-nums">
                      {examPreview.inBuffer ? (
                        <span>Exam in {examPreview.daysToExam}d — you’re in the final review week.</span>
                      ) : (
                        <span>
                          Exam in <strong>{examPreview.daysToExam}d</strong> ({examPreview.studyDays}d before 1-week buffer) · e.g. 100 questions at {passesToMaster} pass{passesToMaster === 1 ? '' : 'es'} ≈ <strong>{examPreview.sampleDaily} reviews/day</strong>.
                        </span>
                      )}
                    </div>
                  )}
                </>
              )}

              {calStep === 2 && (
                <>
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    Check the study modes you want in your workspace. Unused modes stay out of your way.
                  </p>
                  <StudyModeChecklist selected={enabledModes} onChange={setEnabledModes} />
                </>
              )}

              {calStep === 3 && (
                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="text-xs font-medium text-[var(--text-secondary)]">Workspace color (optional)</div>
                    <ColorSwatchRow value={wsColor} onChange={setWsColor} />
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <div className="text-xs font-medium text-[var(--text-secondary)]">Review strictness</div>
                      <LiquidSegmented<StrictnessPresetId>
                        ariaLabel="Review strictness"
                        fullWidth
                        size="sm"
                        tone="accent"
                        value={strictnessPreset}
                        onChange={setStrictnessPreset}
                        options={Object.values(STRICTNESS_PRESETS).map((preset) => ({
                          value: preset.id,
                          label: preset.label,
                        }))}
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="text-xs font-medium text-[var(--text-secondary)]">Default session length</div>
                      <LiquidSegmented<RunCountOption>
                        ariaLabel="Default session length"
                        fullWidth
                        circular
                        size="sm"
                        tone="accent"
                        value={defaultCount}
                        onChange={setDefaultCount}
                        options={([5, 10, 20, 'all'] as RunCountOption[]).map((cnt) => ({
                          value: cnt,
                          label: <span className="font-mono tabular-nums">{cnt === 'all' ? 'All' : cnt}</span>,
                        }))}
                      />
                    </div>
                  </div>

                  <div className="divide-y divide-[var(--border-hairline)] overflow-hidden rounded-xl border border-[var(--glass-line)] bg-[var(--bg-canvas)]/40">
                    {[
                      {
                        label: 'Shuffle answer choices',
                        desc: 'Prevents memorizing option letters.',
                        val: shuffleOptions,
                        set: setShuffleOptions,
                      },
                      {
                        label: 'Confidence rating',
                        desc: 'Ask Guess / Unsure / Sure before reveal.',
                        val: confidenceEnabled,
                        set: setConfidenceEnabled,
                      },
                      {
                        label: 'Blind Recall by default',
                        desc: 'Hide options until you recall first.',
                        val: blindRecallDefault,
                        set: setBlindRecallDefault,
                      },
                    ].map((row) => (
                      <div key={row.label} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                        <div>
                          <div className="text-xs font-medium text-[var(--text-primary)]">{row.label}</div>
                          <div className="text-[11px] text-[var(--text-muted)]">{row.desc}</div>
                        </div>
                        <LiquidSwitch
                          checked={row.val}
                          onChange={row.set}
                          ariaLabel={row.label}
                          size="sm"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="h-1 w-full overflow-hidden rounded-full border border-[var(--glass-line)] bg-[var(--bg-canvas)]/70">
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-all duration-200"
                  style={{ width: `${Math.round(((calStep + 1) / 4) * 100)}%` }}
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-[var(--glass-line)] px-5 py-3.5">
              <button
                type="button"
                onClick={() => {
                  if (calStep === 0) setPhase('welcome');
                  else setCalStep((s) => Math.max(0, s - 1));
                }}
                className="btn-glass inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>

              {calStep < 3 ? (
                <button
                  type="button"
                  onClick={() => setCalStep((s) => s + 1)}
                  className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium"
                >
                  Next
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStartDemoLesson}
                  className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-xs font-medium"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Try quick demo
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ===================== PHASE 2: NON-BLOCKING WALKTHROUGH ===================== */}
      {phase === 'demo' && !modalObscuring && (
        <div
          data-feedback-ignore="true"
          className="pointer-events-none fixed inset-0"
          style={{ zIndex: Z_DIALOG - 5 }}
        >
          {/* Glowing ring directly around the real interactive element */}
          {targetRect && (
            <div
              aria-hidden="true"
              className="onboarding-glow-ring fixed transition-all duration-200 ease-out"
              style={{
                top: Math.max(0, targetRect.top - 5),
                left: Math.max(0, targetRect.left - 5),
                width: targetRect.width + 10,
                height: targetRect.height + 10,
              }}
            />
          )}

          {/* Floating pointer cursor near the target */}
          {cursorPos && (
            <div
              aria-hidden="true"
              className="onboarding-cursor-bob fixed text-[var(--accent-text)] drop-shadow-[0_2px_6px_rgba(0,0,0,0.6)] transition-all duration-200"
              style={{ top: cursorPos.top, left: cursorPos.left }}
            >
              <MousePointer2 className="h-6 w-6 fill-[var(--accent)] text-white" />
            </div>
          )}

          {/* Docked corner bubble positioned strictly clear of active content */}
          <div
            className="pointer-events-auto fixed border border-[var(--accent-border)] bg-[var(--bg-elevated)] p-3.5 shadow-[var(--tactile-shadow-lg)] transition-all duration-200"
            style={bubbleStyle}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-mono text-[10px] text-[var(--accent-text)] tabular-nums">
                  Lesson {demoStepIdx + 1} / {DEMO_STEPS.length}
                </div>
                <h3 className="font-display text-sm font-semibold text-[var(--text-primary)]">
                  {currentDemoStep.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={handleSkipDemo}
                aria-label="Skip demo"
                className="p-0.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
              {currentDemoStep.body}
            </p>

            <div className="mt-3 flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2">
              <button
                type="button"
                onClick={handleSkipDemo}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <SkipForward className="h-3 w-3" />
                Skip demo
              </button>
              <button
                type="button"
                onClick={() => {
                  if (demoStepIdx >= DEMO_STEPS.length - 1) {
                    setWsName(subject.trim() || 'My Course');
                    setPhase(user ? 'create_workspace' : 'account');
                  } else {
                    setDemoStepIdx((i) => i + 1);
                  }
                }}
                className="text-[11px] font-medium text-[var(--accent-text)] hover:underline"
              >
                {demoStepIdx >= DEMO_STEPS.length - 1 ? 'Continue →' : 'Next tip →'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================== PHASE 3A: ACCOUNT & TRIAL CREDITS (BEFORE SPENDING) ===================== */}
      {phase === 'account' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Save progress and unlock free trial credits"
          className="fixed inset-0 flex items-center justify-center bg-[var(--modal-scrim)] p-4"
          style={{ zIndex: Z_DIALOG }}
        >
          <div className="glass-overlay w-full max-w-md p-6 space-y-5">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--accent-text)]">
                <Mail className="h-3.5 w-3.5" />
                <span>Optional · Before you generate chapters</span>
              </div>
              <h2 className="font-display text-xl font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                Claim free trial credits first
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Create an account now to sync across devices and receive <strong>50 free trial credits</strong> (+50 more with a verified <span className="font-mono">.edu</span> email) before creating your question bank. Prefer offline? Stay local for free forever.
              </p>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  awaitingAuthRef.current = true;
                  openAuthModal('register');
                }}
                className="btn-primary flex w-full items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium"
              >
                <Mail className="h-3.5 w-3.5" />
                Create account &amp; claim credits
              </button>
              <button
                type="button"
                onClick={() => {
                  setWsName(subject.trim() || 'My Course');
                  setPhase('create_workspace');
                }}
                className="btn-glass flex w-full items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-[var(--text-secondary)]"
              >
                Continue locally (free forever)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================== PHASE 3B: CREATE YOUR OWN WORKSPACE (SAME OPTIONAL FORM) ===================== */}
      {phase === 'create_workspace' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Create your workspace"
          className="fixed inset-0 flex items-center justify-center bg-[var(--modal-scrim)] p-4"
          style={{ zIndex: Z_DIALOG }}
        >
          <div className="glass-overlay w-full max-w-lg max-h-[92vh] overflow-y-auto p-6 space-y-4">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--accent-text)]">
                <FolderPlus className="h-3.5 w-3.5" />
                <span>Your workspace</span>
              </div>
              <h2 className="font-display text-xl font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                Create your workspace
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Pre-filled from your choices — tweak anything optionally, then add material or skip for now.
              </p>
            </div>

            <div className="space-y-3.5">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Workspace name
                <input
                  type="text"
                  value={wsName}
                  onChange={(e) => setWsName(e.target.value)}
                  placeholder="e.g. Biochemistry 201"
                  maxLength={60}
                  className="glass-input mt-1.5 w-full px-3 py-2 text-sm"
                />
              </label>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[var(--text-secondary)]">Study modes</div>
                <StudyModeChecklist selected={enabledModes} onChange={setEnabledModes} compact />
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[var(--text-secondary)]">Accent color (optional)</div>
                <ColorSwatchRow value={wsColor} onChange={setWsColor} />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Exam date (optional)
                  <input
                    type="date"
                    value={examDate}
                    onChange={(e) => setExamDate(e.target.value)}
                    className="glass-input mt-1.5 h-9 w-full px-2.5 font-mono text-xs"
                  />
                </label>

                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-[var(--text-secondary)]">Passes to master</div>
                  <LiquidSegmented<number>
                    ariaLabel="Passes to master"
                    fullWidth
                    circular
                    size="sm"
                    tone="accent"
                    value={passesToMaster}
                    onChange={setPassesToMaster}
                    options={[1, 2, 3].map((p) => ({
                      value: p,
                      label: `${p}×`,
                    }))}
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2 border-t border-[var(--glass-line)] pt-4">
              <button
                type="button"
                onClick={() => handleCreateOwnWorkspace('pdf')}
                className="btn-primary flex w-full items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium"
              >
                <FileUp className="h-3.5 w-3.5" />
                Upload PDF (use free trial credits)
              </button>
              <button
                type="button"
                onClick={() => handleCreateOwnWorkspace('prompt')}
                className="btn-glass flex w-full items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-[var(--text-primary)]"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy free AI prompt guide (JSON)
              </button>
              <button
                type="button"
                onClick={() => handleCreateOwnWorkspace('skip')}
                className="w-full py-2 text-center text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                Skip for now — open my workspace
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================== PHASE 3C: OPTIONAL CREDITS SUMMARY ===================== */}
      {phase === 'credits' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Optional AI credits"
          className="fixed inset-0 flex items-center justify-center bg-[var(--modal-scrim)] p-4"
          style={{ zIndex: Z_DIALOG }}
        >
          <div className="glass-overlay w-full max-w-md p-6 space-y-5">
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--accent-text)]">
                <Coins className="h-3.5 w-3.5" />
                <span>You’re all set</span>
              </div>
              <h2 className="font-display text-xl font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                Need more AI credits later?
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Studying, spaced repetition, and JSON imports stay free forever. You can top up AI credits anytime from the top bar whenever you want to process more chapters.
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-[var(--glass-line)] pt-4">
              <button
                type="button"
                onClick={() => {
                  handleFinishOnboarding();
                  setView('settings');
                }}
                className="btn-glass px-3.5 py-2 text-xs font-medium"
              >
                View credit packs
              </button>
              <button
                type="button"
                onClick={() => {
                  handleFinishOnboarding();
                  setView('dashboard');
                }}
                className="btn-primary px-4 py-2 text-xs font-medium"
              >
                Continue for free
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================== RETURNING USER UPDATE TOUR ===================== */}
      {phase === 'update_tour' && UPDATE_TOUR_STEPS[updateStepIdx] && (() => {
        const step = UPDATE_TOUR_STEPS[updateStepIdx];
        const isLast = updateStepIdx >= UPDATE_TOUR_STEPS.length - 1;
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-label={step.title}
            className="fixed inset-0 flex items-center justify-center bg-[var(--modal-scrim)] p-4"
            style={{ zIndex: Z_DIALOG }}
          >
            <div className="glass-overlay w-full max-w-md p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="font-mono text-[10.5px] text-[var(--accent-text)] tabular-nums">
                    Update {updateStepIdx + 1} of {UPDATE_TOUR_STEPS.length}
                  </div>
                  <h2 className="font-display text-lg font-semibold text-[var(--text-primary)]">
                    {step.title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={handleFinishOnboarding}
                  aria-label="Close update tour"
                  className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">{step.body}</p>
              <div className="flex items-center justify-between gap-2 border-t border-[var(--glass-line)] pt-3">
                <button
                  type="button"
                  onClick={() => {
                    handleFinishOnboarding();
                    requestOpenChangelog('changelog');
                  }}
                  className="text-xs font-medium text-[var(--accent-text)] hover:underline"
                >
                  Changelog
                </button>
                <div className="flex items-center gap-2">
                  {updateStepIdx > 0 && (
                    <button
                      type="button"
                      onClick={() => setUpdateStepIdx((i) => Math.max(0, i - 1))}
                      className="btn-glass px-3 py-1.5 text-xs"
                    >
                      Back
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (isLast) handleFinishOnboarding();
                      else setUpdateStepIdx((i) => i + 1);
                    }}
                    className="btn-primary px-4 py-1.5 text-xs font-medium"
                  >
                    {isLast ? 'Done' : 'Next'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </Portal>
  );
}
