import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  Coins,
  FileUp,
  FolderPlus,
  Globe,
  GraduationCap,
  GripHorizontal,
  Loader2,
  Mail,
  Moon,
  MousePointer2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import {
  ONBOARDING_PDF_DONE_EVENT,
  ONBOARDING_PDF_STEP_EVENT,
  ONBOARDING_WIZARD_POS_KEY,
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
import { modesToSettingsPatch } from '../core/engine';
import { api } from '../core/storage';
import type { RewardStatus, SharedLibrarySetSummary } from '../core/rewards';
import type { StudyContentMode, ThemeMode, WorkspaceSettings } from '../core/types';
import { useOsmosis } from '../context/OsmosisContext';
import { OsmosisLogo } from './ui/OsmosisLogo';
import { Portal, Z_DIALOG } from './ui/Portal';
import { useToast } from './ui/ToastProvider';
import { ColorSwatchRow, StudyModeChecklist } from './ui/WorkspaceFormModal';
import { LiquidSegmented } from './ui/LiquidControls';

type FlowPhase =
  | 'closed'
  | 'basics'
  | 'verify_email'
  | 'workspace_choice'
  | 'workspace_custom'
  | 'pdf_guest_choice'
  | 'wizard'
  | 'update_tour';

type WizardStepId =
  | 'choose_source'
  | 'manual_nav_library'
  | 'manual_open_upload'
  | 'manual_copy_guide'
  | 'manual_upload_json'
  | 'pdf_upload'
  | 'pdf_sync'
  | 'pdf_config'
  | 'pdf_generating'
  | 'demo_ready'
  | 'demo'
  | 'done';

type DemoStepId =
  | 'answer'
  | 'explain'
  | 'source'
  | 'card'
  | 'next';

interface DemoStepDef {
  id: DemoStepId;
  title: string;
  body: string;
  selector: string;
}

const REAL_DEMO_STEPS: DemoStepDef[] = [
  {
    id: 'answer',
    title: 'Answer your first question',
    body: 'Pick an option and press Confirm (or Enter) to check your recall.',
    selector: '[data-tour="study-options"]',
  },
  {
    id: 'explain',
    title: 'See why it works',
    body: 'Tap Explanation anytime you want the reasoning behind the answer.',
    selector: '[data-tour="study-explain"]',
  },
  {
    id: 'source',
    title: 'Jump back to the source',
    body: 'Open Source to check the exact page from your material.',
    selector: '[data-tour="study-source"]',
  },
  {
    id: 'card',
    title: 'Review the key card',
    body: 'Peek at the matching note card to reinforce the concept fast.',
    selector: '[data-tour="study-card"]',
  },
  {
    id: 'next',
    title: 'Move to the next question',
    body: 'Spaced repetition schedules this item automatically. Tap Next to keep going.',
    selector: '[data-tour="study-next"]',
  },
];

const USE_CASE_OPTIONS: Array<{ id: OnboardingGoal; label: string; hint: string }> = [
  { id: 'exam_prep', label: 'Exam prep', hint: 'Midterm or final coming up' },
  { id: 'coursework', label: 'Coursework', hint: 'Keep up week by week' },
  { id: 'boards', label: 'Board / license exam', hint: 'MCAT, USMLE, bar, CPA' },
  { id: 'self_study', label: 'Self-study', hint: 'Learning at my own pace' },
  { id: 'other', label: 'Something else', hint: 'Flexible study setup' },
];

const EDU_REGEX = /@[^@\s]+\.(edu(\.[a-z]{2,})?|ac\.[a-z]{2,})$/i;

function isLikelyStudentEmail(email: string): boolean {
  return EDU_REGEX.test(email.trim());
}

interface TargetRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function findVisibleRect(selector: string): TargetRect | null {
  if (typeof document === 'undefined' || !selector) return null;
  const nodes = Array.from(document.querySelectorAll(selector)) as HTMLElement[];
  for (const el of nodes) {
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;
    const r = el.getBoundingClientRect();
    if (r.width >= 6 && r.height >= 6) {
      return {
        top: r.top,
        left: r.left,
        width: r.width,
        height: r.height,
      };
    }
  }
  return null;
}

interface WizardPos {
  x: number;
  y: number;
}

const ICON_SIZE = 54;
const EDGE_MARGIN = 16;

function clampWizardPos(pos: WizardPos): WizardPos {
  if (typeof window === 'undefined') return pos;
  const isMobile = window.innerWidth < 1024;
  const maxX = Math.max(EDGE_MARGIN, window.innerWidth - ICON_SIZE - EDGE_MARGIN);
  const bottomSafe = isMobile ? 108 : EDGE_MARGIN;
  const maxY = Math.max(EDGE_MARGIN, window.innerHeight - ICON_SIZE - bottomSafe);
  return {
    x: Math.min(Math.max(EDGE_MARGIN, pos.x), maxX),
    y: Math.min(Math.max(EDGE_MARGIN, pos.y), maxY),
  };
}

function defaultWizardPos(): WizardPos {
  if (typeof window === 'undefined') return { x: 24, y: 24 };
  const isMobile = window.innerWidth < 1024;
  const bottomSafe = isMobile ? 116 : 24;
  return clampWizardPos({
    x: window.innerWidth - ICON_SIZE - 20,
    y: window.innerHeight - ICON_SIZE - bottomSafe,
  });
}

function loadSavedWizardPos(): WizardPos {
  if (typeof window === 'undefined') return { x: 24, y: 24 };
  try {
    const raw = window.localStorage.getItem(ONBOARDING_WIZARD_POS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WizardPos>;
      if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
        return clampWizardPos({ x: parsed.x, y: parsed.y });
      }
    }
  } catch {
    // ignore storage errors
  }
  return defaultWizardPos();
}

function saveWizardPos(pos: WizardPos): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(ONBOARDING_WIZARD_POS_KEY, JSON.stringify(pos));
  } catch {
    // ignore storage errors
  }
}

export function WelcomeTour() {
  const {
    ready,
    activeWorkspace,
    view,
    setView,
    themeMode,
    setThemeMode,
    accentColor,
    setAccentColor,
    user,
    smtpConfigured,
    loginWithEmail,
    registerWithEmail,
    refreshAccount,
    updateAccountProfile,
    createWorkspace,
    renameWorkspace,
    updateWorkspaceSettings,
    cloneSharedWorkspace,
    openPdfUpload,
    pdfUploadOpen,
  } = useOsmosis();
  const { pushToast } = useToast();

  const [phase, setPhase] = useState<FlowPhase>('closed');
  const [wizardStep, setWizardStep] = useState<WizardStepId>('choose_source');
  const [demoStepIdx, setDemoStepIdx] = useState(0);
  const [updateStepIdx, setUpdateStepIdx] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const [wizardPos, setWizardPos] = useState<WizardPos>(() => loadSavedWizardPos());
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Stage 1: Basics
  const [displayName, setDisplayName] = useState('');
  const [useCase, setUseCase] = useState<OnboardingGoal>('exam_prep');
  const [subject, setSubject] = useState('');
  const [isStudent, setIsStudent] = useState(false);

  // Stage 2: Email verification / student bonus
  const [authTab, setAuthTab] = useState<'register' | 'login'>('register');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [verifyBusy, setVerifyBusy] = useState(false);
  const [verifySentMsg, setVerifySentMsg] = useState<string | null>(null);
  const [eduEmailInput, setEduEmailInput] = useState('');
  const [eduCodeSentTo, setEduCodeSentTo] = useState<string | null>(null);
  const [eduCodeInput, setEduCodeInput] = useState('');
  const [eduVerifyBusy, setEduVerifyBusy] = useState(false);
  const [refreshingAccount, setRefreshingAccount] = useState(false);

  // Stage 3: Workspace choice (Upload your own + Shared Library on one page)
  const [wsName, setWsName] = useState('');
  const [enabledModes, setEnabledModes] = useState<StudyContentMode[]>(['mcq', 'cards']);
  const [examDate, setExamDate] = useState('');
  const [wsColor, setWsColor] = useState<string | null>(null);
  const [selectedTheme, setSelectedTheme] = useState<ThemeMode>('system');
  const [libSets, setLibSets] = useState<SharedLibrarySetSummary[]>([]);
  const [libLoading, setLibLoading] = useState(false);
  const [libError, setLibError] = useState<string | null>(null);
  const [libQuery, setLibQuery] = useState('');
  const [libClaimingId, setLibClaimingId] = useState<string | null>(null);
  const [rewardStatus, setRewardStatus] = useState<RewardStatus | null>(null);
  const [pendingDemoChapterTitle, setPendingDemoChapterTitle] = useState<string | null>(null);
  const [pendingLibrarySet, setPendingLibrarySet] = useState<SharedLibrarySetSummary | null>(null);

  const dragStateRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startPosX: number;
    startPosY: number;
    moved: boolean;
  } | null>(null);

  const hydrateFromProfile = useCallback(() => {
    const existing = readOnboardingProfile();
    if (existing) {
      if (existing.displayName) setDisplayName(existing.displayName);
      if (existing.useCase) setUseCase(existing.useCase);
      if (existing.subject) setSubject(existing.subject);
      if (typeof existing.isStudent === 'boolean') setIsStudent(existing.isStudent);
      if (existing.examDate) setExamDate(existing.examDate);
      if (existing.enabledModes?.length) setEnabledModes(existing.enabledModes);
      if (existing.accentColor) setWsColor(existing.accentColor);
      if (existing.themeMode) setSelectedTheme(existing.themeMode);
    } else {
      setSelectedTheme(themeMode);
      setWsColor(accentColor || null);
    }
    if (!displayName && user?.displayName && user.displayName !== user.email.split('@')[0]) {
      setDisplayName(user.displayName);
    }
    if (user?.eduEmail) {
      setEduEmailInput(user.eduEmail);
    }
  }, [accentColor, displayName, themeMode, user]);

  // Initial auto-open for brand-new users
  useEffect(() => {
    if (!ready) return;
    if (phase !== 'closed') return;
    const seen = readOnboardingSeen();
    if (!seen) {
      hydrateFromProfile();
      setPhase('basics');
    }
  }, [ready]);

  // Replay & update tour events
  useEffect(() => {
    const onReplay = () => {
      hydrateFromProfile();
      setCollapsed(false);
      setWizardStep('choose_source');
      setDemoStepIdx(0);
      setPhase('basics');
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
  }, [hydrateFromProfile]);

  // Keep icon inside viewport on resize
  useEffect(() => {
    const onResize = () => {
      setWizardPos((prev) => clampWizardPos(prev));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Auto-reopen the floating wizard card whenever advancing to a new step
  useEffect(() => {
    if (phase === 'wizard') {
      setCollapsed(false);
    }
  }, [phase, wizardStep, demoStepIdx]);

  // Load Shared Library sets immediately when visiting Stage 3
  useEffect(() => {
    if (phase !== 'workspace_choice') return;
    let active = true;
    setLibLoading(true);
    setLibError(null);
    api
      .listLibrarySets()
      .then((res) => {
        if (!active) return;
        setLibSets(Array.isArray(res.sets) ? res.sets : []);
      })
      .catch((err) => {
        if (!active) return;
        setLibError((err as Error).message || 'Could not load the Shared Library.');
      })
      .finally(() => {
        if (active) setLibLoading(false);
      });

    if (user) {
      api
        .getRewardStatus()
        .then((s) => {
          if (active) setRewardStatus(s);
        })
        .catch(() => {
          if (active) setRewardStatus(null);
        });
    } else {
      setRewardStatus(null);
    }
    return () => {
      active = false;
    };
  }, [phase, user]);

  // Sync wizard step with PdfUploadQuoteModal progress
  useEffect(() => {
    if (phase !== 'wizard') return;
    const onPdfStep = (ev: Event) => {
      const detail = (ev as CustomEvent<{ step?: number; onboardingMode?: boolean }>).detail;
      if (!detail || typeof detail.step !== 'number') return;
      if (detail.step === 1) setWizardStep('pdf_upload');
      else if (detail.step === 2) setWizardStep('pdf_sync');
      else if (detail.step === 3) setWizardStep('pdf_config');
      else if (detail.step === 4) setWizardStep('pdf_generating');
    };
    const onPdfDone = (ev: Event) => {
      const detail = (ev as CustomEvent<{ chapterTitle?: string }>).detail;
      setPendingDemoChapterTitle(detail?.chapterTitle || null);
      setWizardStep('demo_ready');
    };
    window.addEventListener(ONBOARDING_PDF_STEP_EVENT, onPdfStep);
    window.addEventListener(ONBOARDING_PDF_DONE_EVENT, onPdfDone);
    return () => {
      window.removeEventListener(ONBOARDING_PDF_STEP_EVENT, onPdfStep);
      window.removeEventListener(ONBOARDING_PDF_DONE_EVENT, onPdfDone);
    };
  }, [phase]);

  // If user closes PDF modal while on pdf_* steps before finishing, return to choose_source cleanly
  useEffect(() => {
    if (phase !== 'wizard') return;
    if (
      !pdfUploadOpen &&
      (wizardStep === 'pdf_upload' ||
        wizardStep === 'pdf_sync' ||
        wizardStep === 'pdf_config')
    ) {
      setWizardStep('choose_source');
    }
  }, [pdfUploadOpen, phase, wizardStep]);

  // Sync wizard step with Free JSON manual upload modal events
  useEffect(() => {
    if (phase !== 'wizard') return;
    const onManualEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ type?: string }>).detail;
      if (!detail?.type) return;
      if (detail.type === 'modal-opened') {
        setWizardStep((cur) =>
          cur === 'choose_source' ||
          cur === 'manual_nav_library' ||
          cur === 'manual_open_upload' ||
          cur === 'pdf_upload'
            ? 'manual_copy_guide'
            : cur
        );
      } else if (detail.type === 'modal-closed') {
        setWizardStep((cur) =>
          cur === 'manual_copy_guide' || cur === 'manual_upload_json'
            ? 'manual_open_upload'
            : cur
        );
      } else if (detail.type === 'guide-copied') {
        setWizardStep((cur) =>
          cur === 'manual_copy_guide' || cur === 'manual_open_upload'
            ? 'manual_upload_json'
            : cur
        );
      } else if (detail.type === 'json-imported') {
        setPendingDemoChapterTitle(null);
        setWizardStep('demo_ready');
      }
    };
    window.addEventListener('osmosis:manual-event', onManualEvent);
    return () => window.removeEventListener('osmosis:manual-event', onManualEvent);
  }, [phase]);

  // Auto-advance cursor-guided steps when the user navigates to the target page or starts studying
  useEffect(() => {
    if (phase !== 'wizard') return;
    if (wizardStep === 'manual_nav_library' && view === 'library') {
      setWizardStep('manual_open_upload');
    } else if (wizardStep === 'manual_open_upload' && view !== 'library' && !pdfUploadOpen) {
      setWizardStep('manual_nav_library');
    } else if (wizardStep === 'demo_ready') {
      const hasMcq = (activeWorkspace.questions?.length ?? 0) > 0;
      if (hasMcq && view === 'study') {
        setDemoStepIdx(0);
        setWizardStep('demo');
      } else if (!hasMcq && (activeWorkspace.cards?.length ?? 0) > 0 && view === 'flashcards') {
        setWizardStep('done');
      } else if (!hasMcq && (activeWorkspace.frqPrompts?.length ?? 0) > 0 && view === 'frq') {
        setWizardStep('done');
      }
    }
  }, [phase, wizardStep, view, pdfUploadOpen, activeWorkspace.questions, activeWorkspace.cards, activeWorkspace.frqPrompts]);

  // Listen to real StudyView events during the post-generation lesson demo
  useEffect(() => {
    if (phase !== 'wizard' || wizardStep !== 'demo') return;
    const onDemoEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ type?: string }>).detail;
      if (!detail?.type) return;
      const current = REAL_DEMO_STEPS[demoStepIdx];
      if (!current) return;

      if (current.id === 'answer' && (detail.type === 'answered' || detail.type === 'answer')) {
        setDemoStepIdx(1);
      } else if (current.id === 'explain' && (detail.type === 'explain-opened' || detail.type === 'explain' || detail.type === 'explanation')) {
        setDemoStepIdx(2);
      } else if (current.id === 'source' && (detail.type === 'source-opened' || detail.type === 'source')) {
        setDemoStepIdx(3);
      } else if (current.id === 'card' && (detail.type === 'card-opened' || detail.type === 'card')) {
        setDemoStepIdx(4);
      } else if (current.id === 'next' && detail.type === 'next') {
        setWizardStep('done');
      }
    };
    window.addEventListener('osmosis:demo-event', onDemoEvent);
    return () => window.removeEventListener('osmosis:demo-event', onDemoEvent);
  }, [phase, wizardStep, demoStepIdx]);

  // Compute pointing-cursor target element rectangle (moves cursor across pages/controls)
  const currentTargetSelector = useMemo(() => {
    if (phase !== 'wizard') return '';
    if (wizardStep === 'choose_source') {
      if (view !== 'library') return '[data-tour="nav-library"]';
      return user ? '[data-tour="library-add"]' : '[data-tour="library-free-json"]';
    }
    if (wizardStep === 'manual_nav_library') return '[data-tour="nav-library"]';
    if (wizardStep === 'manual_open_upload') {
      if (pdfUploadOpen) return '[data-tour="free-json-trigger"]';
      return view === 'library' ? '[data-tour="library-free-json"]' : '[data-tour="nav-library"]';
    }
    if (wizardStep === 'manual_copy_guide') return '[data-tour="manual-guide-copy"]';
    if (wizardStep === 'manual_upload_json') return '[data-tour="manual-json-fields"]';
    if (wizardStep === 'pdf_sync') return '[data-tour="pdf-sync-controls"]';
    if (wizardStep === 'demo') return REAL_DEMO_STEPS[demoStepIdx]?.selector || '';
    if (wizardStep === 'demo_ready') {
      const hasMcq = (activeWorkspace.questions?.length ?? 0) > 0;
      if (hasMcq) {
        return view === 'dashboard' ? '[data-tour="start-review"]' : '[data-tour="nav-dashboard"]';
      }
      if ((activeWorkspace.cards?.length ?? 0) > 0) return '[data-tour="nav-flashcards"]';
      if ((activeWorkspace.frqPrompts?.length ?? 0) > 0) return '[data-tour="nav-frq"]';
      return '[data-tour="nav-dashboard"]';
    }
    return '';
  }, [
    phase,
    wizardStep,
    demoStepIdx,
    view,
    user,
    pdfUploadOpen,
    activeWorkspace.questions,
    activeWorkspace.cards,
    activeWorkspace.frqPrompts,
  ]);

  useEffect(() => {
    if (!currentTargetSelector) {
      setTargetRect(null);
      return;
    }
    const update = () => setTargetRect(findVisibleRect(currentTargetSelector));
    update();
    const id = window.setInterval(update, 280);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [currentTargetSelector]);

  const persistProfile = useCallback(
    (patch?: Partial<OnboardingProfile>) => {
      const profile: OnboardingProfile = {
        displayName: displayName.trim() || undefined,
        useCase,
        subject: subject.trim(),
        isStudent,
        emailChecked: Boolean(user?.emailVerifiedAt || user?.eduEmailVerifiedAt),
        examDate: examDate || null,
        questionFormat:
          enabledModes.includes('mcq') && enabledModes.includes('frq')
            ? 'both'
            : enabledModes.includes('frq')
              ? 'frq'
              : 'mcq',
        enabledModes,
        accentColor: wsColor || accentColor,
        themeMode: selectedTheme,
        passesToMaster: 2,
        workspaceReady: true,
        updatedAt: new Date().toISOString(),
        ...patch,
      };
      writeOnboardingProfile(profile);
    },
    [accentColor, displayName, enabledModes, examDate, isStudent, selectedTheme, subject, useCase, user, wsColor]
  );

  const handleFinishOnboarding = useCallback(() => {
    writeOnboardingSeen();
    setPhase('closed');
    setCollapsed(false);
    setTargetRect(null);
  }, []);

  const handleBasicsContinue = (e: React.FormEvent) => {
    e.preventDefault();
    persistProfile({ workspaceReady: false });
    if (subject.trim() && !wsName.trim()) {
      setWsName(subject.trim());
    }
    setPhase('verify_email');
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const trimmedEmail = authEmail.trim();
    if (!trimmedEmail || !authPassword) {
      setAuthError('Please enter your email and password.');
      return;
    }
    setAuthBusy(true);
    try {
      if (authTab === 'register') {
        const regRes = await registerWithEmail(trimmedEmail, authPassword, displayName.trim() || undefined);
        const eduDetected = isLikelyStudentEmail(trimmedEmail);
        if (eduDetected) {
          setIsStudent(true);
          setEduEmailInput(trimmedEmail);
        }
        setEduCodeSentTo(trimmedEmail);
        setEduCodeInput('');
        setVerifySentMsg(
          regRes.verificationCodeSent || regRes.eduCodeSent
            ? eduDetected
              ? `Account created! Enter the 6-digit code sent to ${trimmedEmail} to verify your student email and unlock +50 bonus credits.`
              : `Account created! Enter the 6-digit verification code sent to ${trimmedEmail}.`
            : regRes.devCode
            ? `Account created! (Testing code: ${regRes.devCode})`
            : `Account created! Enter the 6-digit verification code sent to ${trimmedEmail}.`
        );
      } else {
        await loginWithEmail(trimmedEmail, authPassword);
        setVerifySentMsg(null);
      }
      setAuthPassword('');
    } catch (err) {
      setAuthError((err as Error).message || 'Could not sign in.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSendVerification = async () => {
    setVerifyBusy(true);
    setAuthError(null);
    setVerifySentMsg(null);
    try {
      const targetEdu = eduEmailInput.trim() || (user?.email && isLikelyStudentEmail(user.email) ? user.email : '');
      if (targetEdu && isLikelyStudentEmail(targetEdu) && !user?.eduEmailVerifiedAt) {
        const res = await api.requestEduVerification(targetEdu);
        const sentTo = res.eduEmail || targetEdu;
        setEduCodeSentTo(sentTo);
        setEduCodeInput('');
        setVerifySentMsg(`6-digit code sent to ${sentTo}. Enter it below to unlock +50 bonus credits.`);
      } else if (user && !user.emailVerifiedAt) {
        const res = await api.requestVerification();
        setEduCodeSentTo(user.email);
        setEduCodeInput('');
        setVerifySentMsg(
          res.devCode
            ? `Outbound email is not configured. For testing, your code is ${res.devCode}.`
            : `6-digit verification code sent to ${user.email}. Enter it below.`
        );
      }
    } catch (err) {
      setAuthError((err as Error).message || 'Could not send verification email.');
    } finally {
      setVerifyBusy(false);
    }
  };

  const handleVerifyEduOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = eduCodeInput.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleanCode)) {
      setAuthError('Enter the 6-digit verification code.');
      return;
    }
    setEduVerifyBusy(true);
    setAuthError(null);
    try {
      const targetEdu = eduCodeSentTo || eduEmailInput.trim() || undefined;
      const res = await api.verifyCode(cleanCode, targetEdu);
      await refreshAccount();
      setEduCodeSentTo(null);
      setEduCodeInput('');
      setVerifySentMsg(
        res.eduBonusGranted
          ? `Student email verified! +${res.creditsGranted || 50} credits unlocked.`
          : 'Email verified successfully!'
      );
      pushToast(
        res.eduBonusGranted ? `+${res.creditsGranted || 50} credits unlocked!` : 'Email verified.',
        'success'
      );
    } catch (err) {
      setAuthError((err as Error).message || 'Invalid verification code.');
    } finally {
      setEduVerifyBusy(false);
    }
  };

  const handleRefreshAccount = async () => {
    setRefreshingAccount(true);
    try {
      await refreshAccount();
      pushToast('Account status refreshed.', 'info');
    } catch {
      // ignore
    } finally {
      setRefreshingAccount(false);
    }
  };

  const handleContinueFromEmail = () => {
    if (user && displayName.trim() && user.displayName !== displayName.trim()) {
      void updateAccountProfile({ displayName: displayName.trim() }).catch(() => {});
    }
    if (user?.eduEmail && isLikelyStudentEmail(user.eduEmail)) {
      setIsStudent(true);
    } else if (user?.email && isLikelyStudentEmail(user.email)) {
      setIsStudent(true);
    }
    persistProfile({
      workspaceReady: false,
      emailChecked: Boolean(user?.emailVerifiedAt || user?.eduEmailVerifiedAt),
    });
    if (!wsName.trim() && subject.trim()) {
      setWsName(subject.trim());
    }
    setPhase('workspace_choice');
  };

  const handleThemePick = (mode: ThemeMode) => {
    setSelectedTheme(mode);
    setThemeMode(mode);
  };

  const handleAccentPick = (hex: string | null) => {
    setWsColor(hex);
    if (hex) setAccentColor(hex);
  };

  const filteredLibSets = useMemo(() => {
    const q = libQuery.trim().toLowerCase();
    if (!q) return libSets;
    return libSets.filter((s) =>
      `${s.title} ${s.description} ${s.subject}`.toLowerCase().includes(q)
    );
  }, [libSets, libQuery]);

  const handleStartManualGuide = () => {
    persistProfile({ workspaceReady: true });
    setWizardStep(view === 'library' ? 'manual_open_upload' : 'manual_nav_library');
    setCollapsed(false);
    setPhase('wizard');
  };

  const handleGuestInlineAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const trimmedEmail = authEmail.trim();
    if (!trimmedEmail || !authPassword) {
      setAuthError('Please enter your email and password.');
      return;
    }
    setAuthBusy(true);
    try {
      if (authTab === 'register') {
        await registerWithEmail(trimmedEmail, authPassword, displayName.trim() || undefined);
        if (isLikelyStudentEmail(trimmedEmail)) {
          setIsStudent(true);
          setEduEmailInput(trimmedEmail);
        }
      } else {
        await loginWithEmail(trimmedEmail, authPassword);
      }
      setAuthPassword('');

      if (pendingLibrarySet) {
        const chosen = pendingLibrarySet;
        const status = await api.getRewardStatus().catch(() => null);
        if (status) setRewardStatus(status);
        if ((status?.freeLibraryUnlocks ?? 0) > 0 || chosen.creditPrice <= 0) {
          const claimRes = await api.claimLibrarySet(chosen.id, chosen.creditPrice > 0);
          if (claimRes.rewardStatus) setRewardStatus(claimRes.rewardStatus);
          cloneSharedWorkspace(claimRes.snapshot);
          if (wsColor) setAccentColor(wsColor);
          setThemeMode(selectedTheme);
          persistProfile({ workspaceReady: true });
          setPendingLibrarySet(null);
          setPendingDemoChapterTitle(null);
          setWizardStep((claimRes.snapshot.questionCount || 0) > 0 ? 'demo_ready' : 'choose_source');
          setCollapsed(false);
          setPhase('wizard');
          pushToast(
            `Claimed "${chosen.title}" free! Your 50 free credits and Chapter 1 upload trial are still yours to use later.`,
            'success'
          );
          return;
        }
        setPendingLibrarySet(null);
        setPhase('workspace_choice');
        pushToast('You already used your 1 free Shared Library pack on this account.', 'info');
        return;
      }

      pushToast(
        authTab === 'register'
          ? 'Account created with 50 free credits! Opening PDF upload…'
          : 'Signed in! Opening PDF upload…',
        'success'
      );
      persistProfile({ workspaceReady: true });
      setWizardStep('pdf_upload');
      setCollapsed(false);
      setPhase('wizard');
      openPdfUpload({ onboardingSingleChapter: true });
    } catch (err) {
      setAuthError((err as Error).message || 'Could not sign in.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleClaimLibrarySet = async (item: SharedLibrarySetSummary, useFreeUnlock = false) => {
    if (item.creditPrice > 0 && !user) {
      setPendingLibrarySet(item);
      setAuthError(null);
      setAuthTab('register');
      setPhase('pdf_guest_choice');
      return;
    }
    setLibClaimingId(item.id);
    try {
      const res = await api.claimLibrarySet(item.id, useFreeUnlock);
      if (res.rewardStatus) setRewardStatus(res.rewardStatus);
      cloneSharedWorkspace(res.snapshot);
      if (wsColor) setAccentColor(wsColor);
      setThemeMode(selectedTheme);
      persistProfile({ workspaceReady: true });
      setPendingLibrarySet(null);
      setPendingDemoChapterTitle(null);
      setWizardStep((res.snapshot.questionCount || 0) > 0 ? 'demo_ready' : 'choose_source');
      setCollapsed(false);
      setPhase('wizard');
      pushToast(`Added "${item.title}" to your workspaces.`, 'success');
    } catch (err) {
      pushToast((err as Error).message || 'Could not add this library set.', 'error');
    } finally {
      setLibClaimingId(null);
    }
  };

  const handleCreateOwnWorkspace = (e: React.FormEvent) => {
    e.preventDefault();
    const finalName = wsName.trim() || subject.trim() || (displayName.trim() ? `${displayName.trim()}'s Study` : 'My Study');
    const modePatch = modesToSettingsPatch(enabledModes);
    const settingsPatch: Partial<WorkspaceSettings> = {
      ...modePatch,
      examDate: examDate || null,
      accentColor: wsColor || undefined,
    };

    const currentBlank =
      activeWorkspace.questions.length === 0 &&
      (activeWorkspace.cards?.length ?? 0) === 0 &&
      (activeWorkspace.frqPrompts?.length ?? 0) === 0;

    if (currentBlank) {
      renameWorkspace(activeWorkspace.id, finalName);
      updateWorkspaceSettings(settingsPatch);
    } else {
      createWorkspace(finalName, settingsPatch);
    }

    if (wsColor) setAccentColor(wsColor);
    setThemeMode(selectedTheme);
    if (user) {
      void updateAccountProfile({
        displayName: displayName.trim() || undefined,
        themeMode: selectedTheme,
        accentColor: wsColor || undefined,
      }).catch(() => {});
    }

    persistProfile({ workspaceReady: true });

    if (user) {
      // Guide signed-in users with the pointing cursor to Question Bank -> Process PDF
      setWizardStep('choose_source');
      setCollapsed(false);
      setPhase('wizard');
    } else {
      // Guests choose between signing up for AI PDF upload or entering the manual JSON guide
      setAuthError(null);
      setAuthTab('register');
      setPhase('pdf_guest_choice');
    }
  };

  // Dragging handlers for the floating wizard icon
  const onPointerDownIcon = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startPosX: wizardPos.x,
      startPosY: wizardPos.y,
      moved: false,
    };
  };

  const onPointerMoveIcon = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startClientX;
    const dy = e.clientY - st.startClientY;
    if (!st.moved && Math.hypot(dx, dy) > 6) {
      st.moved = true;
      setIsDragging(true);
    }
    if (st.moved) {
      setWizardPos(clampWizardPos({ x: st.startPosX + dx, y: st.startPosY + dy }));
    }
  };

  const onPointerUpIcon = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    dragStateRef.current = null;
    if (st.moved) {
      setIsDragging(false);
      saveWizardPos(wizardPos);
    } else {
      setCollapsed((c) => !c);
    }
  };

  if (phase === 'closed') return null;

  const detectedEmailEdu =
    isLikelyStudentEmail(authEmail) ||
    isLikelyStudentEmail(user?.email || '') ||
    isLikelyStudentEmail(eduEmailInput);

  const isEmailAlreadyVerified = Boolean(user?.emailVerifiedAt || user?.eduEmailVerifiedAt);
  const greetingName = displayName.trim() || user?.displayName || '';

  // Compute popover card position relative to floating wizard icon
  const cardWidth = typeof window !== 'undefined' ? Math.min(312, window.innerWidth - 32) : 300;
  const openLeft = typeof window !== 'undefined' && wizardPos.x + ICON_SIZE / 2 > window.innerWidth / 2;
  const openAbove = typeof window !== 'undefined' && wizardPos.y + ICON_SIZE / 2 > window.innerHeight * 0.45;

  const popoverStyle: React.CSSProperties = {
    position: 'fixed',
    width: `${cardWidth}px`,
    zIndex: Z_DIALOG + 20,
    left: openLeft
      ? Math.max(EDGE_MARGIN, wizardPos.x + ICON_SIZE - cardWidth)
      : Math.min(
          typeof window !== 'undefined' ? window.innerWidth - cardWidth - EDGE_MARGIN : EDGE_MARGIN,
          wizardPos.x
        ),
    ...(openAbove
      ? {
          bottom:
            typeof window !== 'undefined'
              ? Math.max(EDGE_MARGIN, window.innerHeight - wizardPos.y + 12)
              : 80,
        }
      : {
          top: wizardPos.y + ICON_SIZE + 12,
        }),
  };

  const renderWizardCopy = (): {
    eyebrow: string;
    title: string;
    body: string;
    secondaryLabel?: string;
    onSecondary?: () => void;
    primaryLabel?: string;
    onPrimary?: () => void;
  } | null => {
    if (wizardStep === 'demo') {
      const def = REAL_DEMO_STEPS[demoStepIdx] || REAL_DEMO_STEPS[0];
      return {
        eyebrow: `Lesson demo · ${demoStepIdx + 1}/${REAL_DEMO_STEPS.length}`,
        title: def.title,
        body: def.body,
        secondaryLabel: 'Skip demo',
        onSecondary: handleFinishOnboarding,
      };
    }

    const hasMcq = (activeWorkspace.questions?.length ?? 0) > 0;
    const hasCards = (activeWorkspace.cards?.length ?? 0) > 0;
    const hasFrq = (activeWorkspace.frqPrompts?.length ?? 0) > 0;

    switch (wizardStep) {
      case 'choose_source':
        return {
          eyebrow: 'Guided setup',
          title: view !== 'library' ? 'Head to Question Bank' : user ? 'Upload your PDF' : 'Open Free JSON',
          body:
            view !== 'library'
              ? 'Follow the cursor to Question Bank to upload a PDF or import free JSON.'
              : user
                ? 'Click the highlighted Process PDF button to generate Chapter 1 with your free credits — or switch to the Free JSON guide.'
                : 'Click the highlighted Free JSON button to copy a prompt guide and import JSON.',
          secondaryLabel: 'Guide me through Free JSON instead',
          onSecondary: () => {
            setWizardStep(view === 'library' ? 'manual_open_upload' : 'manual_nav_library');
          },
        };
      case 'manual_nav_library':
        return {
          eyebrow: 'Manual setup · Step 1 of 4',
          title: 'Go to Question Bank',
          body: 'Click the highlighted Question Bank tab to open your bank and start the free JSON import.',
        };
      case 'manual_open_upload':
        return {
          eyebrow: 'Manual setup · Step 2 of 4',
          title: 'Open Free JSON upload',
          body: pdfUploadOpen
            ? 'Click the highlighted Free JSON link below the PDF dropzone.'
            : 'Click the highlighted Free JSON button in Question Bank.',
        };
      case 'manual_copy_guide':
        return {
          eyebrow: 'Manual setup · Step 3 of 4',
          title: 'Copy a prompt guide',
          body: 'Pick MCQ, FRQ, or Card guide and click to copy it. Paste it with your notes into any AI tool.',
        };
      case 'manual_upload_json':
        return {
          eyebrow: 'Manual setup · Step 4 of 4',
          title: 'Upload or paste your JSON',
          body: 'Drop your .json file or paste the AI response into the highlighted fields, then click Import.',
        };
      case 'pdf_upload':
        return {
          eyebrow: 'Step 1 of 4 · Upload',
          title: 'Drop in your PDF',
          body: 'Choose a textbook or notes PDF. We will preview it right beside the chapter setup so you never have to switch tabs.',
        };
      case 'pdf_sync':
        return {
          eyebrow: 'Step 2 of 4 · Sync pages',
          title: 'Match the printed page number',
          body: 'Look at the embedded PDF preview (or tap Preview PDF on mobile). Enter the page number printed on the page shown and pick 1 or 2 pages per sheet — no math required.',
        };
      case 'pdf_config':
        return {
          eyebrow: 'Step 3 of 4 · Free Chapter 1',
          title: 'Generate Chapter 1',
          body: 'We will use your free credits to build just Chapter 1 first so you can try a real lesson right away.',
        };
      case 'pdf_generating':
        return {
          eyebrow: 'Step 4 of 4 · Building',
          title: 'Generating Chapter 1…',
          body: 'Sit tight for a moment. As soon as Chapter 1 finishes, you will be guided to your first lesson.',
        };
      case 'demo_ready':
        return {
          eyebrow: 'Ready to learn',
          title: pendingDemoChapterTitle
            ? `${pendingDemoChapterTitle} is ready!`
            : !hasMcq && hasCards
            ? 'Your cards are ready!'
            : !hasMcq && hasFrq
            ? 'Your FRQs are ready!'
            : 'Your first lesson is ready!',
          body: !hasMcq && hasCards
            ? 'Follow the cursor to Key-Point Cards to review your imported deck.'
            : !hasMcq && hasFrq
            ? 'Follow the cursor to Free Response to practice your imported prompts.'
            : view !== 'dashboard'
            ? 'Follow the cursor to Overview so we can start your first lesson.'
            : 'Click the highlighted Start button on Overview to begin your first lesson.',
          secondaryLabel: 'Skip for now',
          onSecondary: handleFinishOnboarding,
        };
      case 'done':
        return {
          eyebrow: 'All set',
          title: greetingName ? `You are all set, ${greetingName}!` : 'You are all set!',
          body: 'Your workspace is ready. You can replay this guide anytime from Settings.',
          primaryLabel: 'Finish',
          onPrimary: handleFinishOnboarding,
        };
      default:
        return null;
    }
  };

  const wizardContent = phase === 'wizard' ? renderWizardCopy() : null;

  return (
    <Portal>
      {/* ===================== STAGE 1: ARRIVAL & BASIC INFO ===================== */}
      {phase === 'basics' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Welcome to Osmosis"
          className="fixed inset-0 flex items-center justify-center bg-[var(--modal-scrim)] p-4"
          style={{ zIndex: Z_DIALOG }}
        >
          <form
            onSubmit={handleBasicsContinue}
            className="glass-overlay relative w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-[28px] p-6 space-y-5"
          >
            <div className="relative z-10 flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <OsmosisLogo size={32} />
                <div>
                  <h2 className="font-display text-xl font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                    Welcome to Osmosis
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Tell me a little about yourself so I can tailor your setup.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleFinishOnboarding}
                aria-label="Skip setup"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)]/70 hover:text-[var(--text-primary)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="relative z-10 space-y-4">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                What should I call you?
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Alex"
                  maxLength={40}
                  autoFocus
                  className="glass-input mt-1.5 w-full px-3.5 py-2.5 text-sm"
                />
              </label>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[var(--text-secondary)]">
                  What are you studying for?
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {USE_CASE_OPTIONS.map((opt) => {
                    const active = useCase === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setUseCase(opt.id)}
                        className={`rounded-2xl border px-3.5 py-2.5 text-left transition-colors ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent)]/12 text-[var(--text-primary)]'
                            : 'border-[var(--glass-line)] bg-[var(--bg-surface)]/50 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/60'
                        }`}
                      >
                        <div className="text-xs font-semibold text-[var(--text-primary)]">
                          {opt.label}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)]">{opt.hint}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Main subject or class (optional)
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Organic Chemistry, Anatomy, Bar Exam"
                  maxLength={60}
                  className="glass-input mt-1.5 w-full px-3.5 py-2.5 text-sm"
                />
              </label>

              <button
                type="button"
                onClick={() => setIsStudent((s) => !s)}
                className={`flex w-full items-center justify-between rounded-2xl border px-3.5 py-2.5 text-left transition-colors ${
                  isStudent
                    ? 'border-[var(--accent)] bg-[var(--accent)]/12'
                    : 'border-[var(--glass-line)] bg-[var(--bg-surface)]/45 hover:bg-[var(--bg-subtle)]/60'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <GraduationCap
                    className={`h-4 w-4 ${isStudent ? 'text-[var(--accent-text)]' : 'text-[var(--text-muted)]'}`}
                  />
                  <span>
                    <span className="block text-xs font-medium text-[var(--text-primary)]">
                      I am a student
                    </span>
                    <span className="block text-[11px] text-[var(--text-muted)]">
                      Verify a .edu / .ac email next for +50 bonus credits
                    </span>
                  </span>
                </span>
                <span
                  className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                    isStudent
                      ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                      : 'border-[var(--glass-line-strong)]'
                  }`}
                >
                  {isStudent && <Check className="h-3 w-3" />}
                </span>
              </button>
            </div>

            <div className="relative z-10 flex items-center justify-between gap-2 border-t border-[var(--glass-line)] pt-4">
              <button
                type="button"
                onClick={handleFinishOnboarding}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                Skip setup
              </button>
              <button
                type="submit"
                className="btn-primary inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-5 py-2.5 text-xs font-semibold"
              >
                Continue
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================== STAGE 2: EMAIL VERIFICATION FIRST (STUDENT BONUS) ===================== */}
      {phase === 'verify_email' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Verify your email"
          className="fixed inset-0 flex items-center justify-center bg-[var(--modal-scrim)] p-4"
          style={{ zIndex: Z_DIALOG }}
        >
          <div className="glass-overlay relative w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-[28px] p-6 space-y-5">
            <div className="relative z-10 space-y-1">
              <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--accent-text)]">
                <Mail className="h-3.5 w-3.5" />
                <span>Step 2 of 3 · Verify email</span>
              </div>
              <h2 className="font-display text-xl font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                {greetingName ? `Check for your student bonus, ${greetingName}` : 'Check for your student bonus'}
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Every new account gets 50 free credits. Verify a <span className="font-medium text-[var(--text-primary)]">.edu</span> or <span className="font-medium text-[var(--text-primary)]">.ac</span> school email to unlock +50 bonus credits.
              </p>
            </div>

            <div className="relative z-10 space-y-4">
              {!user ? (
                <div className="space-y-3.5">
                  <LiquidSegmented<'register' | 'login'>
                    ariaLabel="Account mode"
                    fullWidth
                    circular
                    size="sm"
                    tone="accent"
                    value={authTab}
                    onChange={(v) => {
                      setAuthTab(v);
                      setAuthError(null);
                    }}
                    options={[
                      { value: 'register', label: 'Create account' },
                      { value: 'login', label: 'Sign in' },
                    ]}
                  />

                  <form onSubmit={handleAuthSubmit} className="space-y-3">
                    <label className="block text-xs font-medium text-[var(--text-secondary)]">
                      Email address
                      <input
                        type="email"
                        value={authEmail}
                        onChange={(e) => setAuthEmail(e.target.value)}
                        placeholder={isStudent ? 'you@university.edu' : 'you@example.com'}
                        autoComplete="email"
                        required
                        className="glass-input mt-1.5 w-full px-3.5 py-2.5 text-sm"
                      />
                    </label>

                    {authEmail.trim() && isLikelyStudentEmail(authEmail) && (
                      <div className="flex items-center gap-2 text-xs text-[var(--accent-text)]">
                        <GraduationCap className="h-4 w-4 shrink-0" />
                        <span>Student email detected — eligible for +50 bonus credits after verification.</span>
                      </div>
                    )}

                    <label className="block text-xs font-medium text-[var(--text-secondary)]">
                      Password
                      <input
                        type="password"
                        value={authPassword}
                        onChange={(e) => setAuthPassword(e.target.value)}
                        placeholder={authTab === 'register' ? 'At least 8 characters' : 'Your password'}
                        autoComplete={authTab === 'register' ? 'new-password' : 'current-password'}
                        required
                        className="glass-input mt-1.5 w-full px-3.5 py-2.5 text-sm"
                      />
                    </label>

                    {authError && (
                      <p className="text-xs text-rose-500">{authError}</p>
                    )}

                    <button
                      type="submit"
                      disabled={authBusy}
                      className="btn-primary flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-xs font-semibold"
                    >
                      {authBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      {authTab === 'register' ? 'Create account & claim 50 free credits' : 'Sign in'}
                    </button>
                  </form>
                </div>
              ) : (
                <div className="space-y-3.5 rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-surface)]/50 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {user.email}
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {user.eduEmailVerifiedAt
                          ? 'Student email verified (+50 bonus unlocked)'
                          : user.emailVerifiedAt
                            ? 'Email verified'
                            : smtpConfigured
                              ? 'Not verified yet'
                              : 'Email verification is unavailable right now — you can continue'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleRefreshAccount()}
                      disabled={refreshingAccount}
                      className="btn-glass inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                      aria-label="Refresh verification status"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${refreshingAccount ? 'animate-spin' : ''}`} />
                    </button>
                  </div>

                  {(!user.emailVerifiedAt || (!user.eduEmailVerifiedAt && (isStudent || detectedEmailEdu))) && (
                    <div className="space-y-2.5 border-t border-[var(--glass-line)] pt-3">
                      {isStudent || detectedEmailEdu ? (
                        <label className="block text-xs font-medium text-[var(--text-secondary)]">
                          School email (.edu / .ac) for +50 bonus credits (one-time per address)
                          <input
                            type="email"
                            value={eduEmailInput}
                            onChange={(e) => setEduEmailInput(e.target.value)}
                            placeholder="you@university.edu"
                            className="glass-input mt-1.5 w-full px-3 py-2 text-xs"
                          />
                        </label>
                      ) : (
                        <div className="text-xs text-[var(--text-secondary)]">
                          Enter the 6-digit verification code sent to <strong className="text-[var(--text-primary)]">{user.email}</strong> to verify your account.
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleSendVerification()}
                          disabled={verifyBusy}
                          className="btn-glass inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-medium"
                        >
                          {verifyBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
                          {eduCodeSentTo
                            ? 'Resend 6-digit code'
                            : eduEmailInput.trim() && isLikelyStudentEmail(eduEmailInput)
                            ? 'Send 6-digit code'
                            : 'Send verification code'}
                        </button>
                      </div>
                      {(eduCodeSentTo || !user.emailVerifiedAt || ((eduEmailInput.trim() && isLikelyStudentEmail(eduEmailInput)) || detectedEmailEdu)) && (
                        <form onSubmit={handleVerifyEduOtp} className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            type="text"
                            inputMode="numeric"
                            autoComplete="one-time-code"
                            maxLength={6}
                            value={eduCodeInput}
                            onChange={(e) => setEduCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                            placeholder="6-digit code"
                            disabled={eduVerifyBusy}
                            className="glass-input w-36 px-3 py-1.5 font-mono text-xs tracking-widest"
                          />
                          <button
                            type="submit"
                            disabled={eduVerifyBusy || eduCodeInput.length !== 6}
                            className="btn-primary rounded-full px-3.5 py-1.5 text-xs font-semibold disabled:opacity-50"
                          >
                            {eduVerifyBusy ? 'Verifying...' : 'Verify code'}
                          </button>
                        </form>
                      )}
                    </div>
                  )}

                  {verifySentMsg && (
                    <p className="text-xs text-[var(--accent-text)]">{verifySentMsg}</p>
                  )}
                  {authError && (
                    <p className="text-xs text-rose-500">{authError}</p>
                  )}
                </div>
              )}
            </div>

            {!user && (
              <p className="relative z-10 text-center text-[11px] leading-relaxed text-[var(--text-muted)]">
                Continuing as a guest limits you to the <span className="font-medium text-[var(--text-secondary)]">Shared Library</span> and <span className="font-medium text-[var(--text-secondary)]">manual processing</span>. Create a free account anytime for AI PDF uploads.
              </p>
            )}

            <div className="relative z-10 flex items-center justify-between gap-2 border-t border-[var(--glass-line)] pt-4">
              <button
                type="button"
                onClick={() => setPhase('basics')}
                className="btn-glass inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
              <button
                type="button"
                onClick={handleContinueFromEmail}
                className={`${user ? 'btn-primary' : 'btn-glass'} inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-4 py-2 text-xs font-semibold`}
              >
                {user ? 'Next: Workspace' : 'Continue as guest'}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================== STAGE 3: UPLOAD YOUR OWN + ALL SHARED LIBRARY SETS ===================== */}
      {phase === 'workspace_choice' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Choose a workspace"
          className="fixed inset-0 flex items-center justify-center bg-[var(--modal-scrim)] p-4"
          style={{ zIndex: Z_DIALOG }}
        >
          <div className="glass-overlay relative w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-[28px] p-6 space-y-5">
            <div className="relative z-10 space-y-1">
              <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--accent-text)]">
                <FolderPlus className="h-3.5 w-3.5" />
                <span>Step 3 of 3 · Choose your workspace</span>
              </div>
              <h2 className="font-display text-xl font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                Upload your own or pick from the Shared Library
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {!user || (rewardStatus?.freeLibraryUnlocks ?? 0) > 0
                  ? 'Pick any Shared Library pack free as your first pack, or choose Upload your own. Both welcome offers stay valid—you can still use free credits and your Chapter 1 PDF trial later.'
                  : 'You already used your 1 free Shared Library pack. Pick any set below at normal credit pricing or upload your own.'}
              </p>
            </div>

            {/* Prominent first option: Upload your own */}
            <button
              type="button"
              onClick={() => {
                setPendingLibrarySet(null);
                setPhase('workspace_custom');
              }}
              className="relative z-10 flex w-full items-center justify-between gap-4 rounded-2xl border-2 border-[var(--accent)] bg-[var(--accent)]/10 p-4 text-left transition-colors hover:bg-[var(--accent)]/15"
            >
              <div className="flex items-start gap-3.5">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--accent)] text-white shadow-sm">
                  <FileUp className="h-5 w-5" />
                </div>
                <div className="space-y-0.5">
                  <div className="text-sm font-semibold text-[var(--text-primary)]">
                    Upload your own
                  </div>
                  <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                    Create a custom workspace, pick your colors & study modes, then upload a PDF or use manual processing.
                  </p>
                </div>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0 text-[var(--accent-text)]" />
            </button>

            {/* Full Shared Library browser immediately visible below */}
            <div className="relative z-10 space-y-3 border-t border-[var(--glass-line)] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-semibold text-[var(--text-primary)]">
                  Or pick a Shared Library pack
                </div>
                <div className="relative w-full sm:w-56">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    type="search"
                    value={libQuery}
                    onChange={(e) => setLibQuery(e.target.value)}
                    placeholder="Filter library..."
                    className="glass-input w-full py-1.5 pl-8 pr-3 text-xs"
                  />
                </div>
              </div>

              {libLoading ? (
                <div className="flex items-center justify-center gap-2 py-8 text-xs text-[var(--text-muted)]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Loading Shared Library…
                </div>
              ) : libError ? (
                <div className="py-6 text-center text-xs text-rose-500">{libError}</div>
              ) : filteredLibSets.length === 0 ? (
                <div className="space-y-1.5 py-6 text-center">
                  <Globe className="mx-auto h-5 w-5 text-[var(--text-muted)]" />
                  <p className="text-xs text-[var(--text-secondary)]">
                    No shared sets match your search.
                  </p>
                </div>
              ) : (
                <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                  {filteredLibSets.map((item) => {
                    const freeEligible = Boolean(
                      item.creditPrice > 0 && (!user || (rewardStatus?.freeLibraryUnlocks ?? 0) > 0)
                    );
                    const signedInUseFree = Boolean(
                      item.creditPrice > 0 && user && (rewardStatus?.freeLibraryUnlocks ?? 0) > 0
                    );
                    return (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-surface)]/55 p-3.5"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-xs font-semibold text-[var(--text-primary)]">
                              {item.title}
                            </span>
                            {item.creditPrice > 0 && (
                              <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[10.5px] tabular-nums">
                                {freeEligible ? (
                                  <>
                                    <span className="line-through text-[var(--text-muted)]">
                                      {item.creditPrice} cr
                                    </span>
                                    <span className="font-semibold text-[var(--state-mastered)]">
                                      Free
                                    </span>
                                  </>
                                ) : (
                                  <span className="text-amber-300">{item.creditPrice} cr</span>
                                )}
                              </span>
                            )}
                          </div>
                          <div className="line-clamp-1 text-[11px] text-[var(--text-secondary)]">
                            {item.description || item.subject || 'Shared study bank'}
                          </div>
                          <div className="font-mono text-[10.5px] text-[var(--text-muted)] tabular-nums">
                            {item.questionCount} MCQ · {item.cardCount} cards · {item.chapterCount} ch
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={libClaimingId === item.id}
                          onClick={() => void handleClaimLibrarySet(item, signedInUseFree)}
                          className={`${freeEligible ? 'btn-primary' : 'btn-glass'} inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-medium`}
                        >
                          {libClaimingId === item.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : item.creditPrice > 0 && !freeEligible ? (
                            <Coins className="h-3.5 w-3.5" />
                          ) : (
                            <BookOpen className="h-3.5 w-3.5" />
                          )}
                          {freeEligible
                            ? 'Claim free'
                            : item.creditPrice > 0
                              ? `${item.creditPrice} cr`
                              : 'Use set'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="relative z-10 flex items-center justify-between gap-2 border-t border-[var(--glass-line)] pt-4">
              <button
                type="button"
                onClick={() => setPhase('verify_email')}
                className="btn-glass inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
              <button
                type="button"
                onClick={handleFinishOnboarding}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                Skip for now
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================== STAGE 3B: CUSTOMIZE YOUR OWN WORKSPACE ===================== */}
      {phase === 'workspace_custom' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Customize your workspace"
          className="fixed inset-0 flex items-center justify-center bg-[var(--modal-scrim)] p-4"
          style={{ zIndex: Z_DIALOG }}
        >
          <form
            onSubmit={handleCreateOwnWorkspace}
            className="glass-overlay relative w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-[28px] p-6 space-y-4"
          >
            <div className="relative z-10 space-y-1">
              <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--accent-text)]">
                <FolderPlus className="h-3.5 w-3.5" />
                <span>Your workspace</span>
              </div>
              <h2 className="font-display text-xl font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                Set up your workspace
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Pick a name, study modes, optional exam date, and your look. Next we will open the upload workflow.
              </p>
            </div>

            <div className="relative z-10 space-y-4">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Workspace name
                <input
                  type="text"
                  value={wsName}
                  onChange={(e) => setWsName(e.target.value)}
                  placeholder={subject.trim() || 'e.g. Biochemistry 201'}
                  maxLength={60}
                  autoFocus
                  className="glass-input mt-1.5 w-full px-3.5 py-2.5 text-sm"
                />
              </label>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[var(--text-secondary)]">Study modes</div>
                <StudyModeChecklist selected={enabledModes} onChange={setEnabledModes} compact />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Exam date (optional)
                  <input
                    type="date"
                    value={examDate}
                    onChange={(e) => setExamDate(e.target.value)}
                    className="glass-input mt-1.5 h-10 w-full px-3 font-mono text-xs"
                  />
                </label>

                <div className="space-y-1.5">
                  <div className="text-xs font-medium text-[var(--text-secondary)]">Appearance</div>
                  <LiquidSegmented<ThemeMode>
                    ariaLabel="Theme mode"
                    fullWidth
                    circular
                    size="sm"
                    tone="accent"
                    value={selectedTheme}
                    onChange={handleThemePick}
                    options={[
                      { value: 'light', label: 'Light' },
                      { value: 'dark', label: 'Dark' },
                      { value: 'system', label: 'Auto' },
                    ]}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs font-medium text-[var(--text-secondary)]">
                  <span>Theme color</span>
                  <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                    {selectedTheme === 'dark' ? <Moon className="h-3 w-3" /> : <Sun className="h-3 w-3" />}
                    Live preview
                  </span>
                </div>
                <ColorSwatchRow value={wsColor} onChange={handleAccentPick} />
              </div>
            </div>

            <div className="relative z-10 flex items-center justify-between gap-2 border-t border-[var(--glass-line)] pt-4">
              <button
                type="button"
                onClick={() => setPhase('workspace_choice')}
                className="btn-glass inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
              <button
                type="submit"
                className="btn-primary inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-5 py-2.5 text-xs font-semibold"
              >
                {user ? 'Continue to PDF upload' : 'Continue to upload options'}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ===================== STAGE 3C: GUEST PDF WORKFLOW (SIGN UP OR MANUAL) ===================== */}
      {phase === 'pdf_guest_choice' && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Choose how to add your PDF"
          className="fixed inset-0 flex items-center justify-center bg-[var(--modal-scrim)] p-4"
          style={{ zIndex: Z_DIALOG }}
        >
          <div className="glass-overlay relative w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-[28px] p-6 space-y-5">
            <div className="relative z-10 space-y-1">
              <div className="inline-flex items-center gap-1.5 font-mono text-[11px] text-[var(--accent-text)]">
                <FileUp className="h-3.5 w-3.5" />
                <span>{pendingLibrarySet ? 'Shared Library offer' : 'Add your material'}</span>
              </div>
              <h2 className="font-display text-xl font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                {pendingLibrarySet
                  ? `Claim "${pendingLibrarySet.title}" free`
                  : 'Sign up for AI PDF upload, or go manual'}
              </h2>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {pendingLibrarySet
                  ? 'Create a free account to claim your 1 free Shared Library pack (and keep 50 free credits + your Chapter 1 trial). If an existing account already used its free pack, normal credit pricing applies.'
                  : 'Guest mode only supports free packs and manual processing. Sign up free to upload a PDF directly (50 free credits, +50 bonus for verified .edu / .ac students).'}
              </p>
            </div>

            <div className="relative z-10 space-y-3 rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-surface)]/50 p-4">
              <LiquidSegmented<'register' | 'login'>
                ariaLabel="Account mode"
                fullWidth
                circular
                size="sm"
                tone="accent"
                value={authTab}
                onChange={(v) => {
                  setAuthTab(v);
                  setAuthError(null);
                }}
                options={[
                  { value: 'register', label: 'Create free account' },
                  { value: 'login', label: 'Sign in' },
                ]}
              />

              <form onSubmit={handleGuestInlineAuthSubmit} className="space-y-3">
                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Email address
                  <input
                    type="email"
                    value={authEmail}
                    onChange={(e) => setAuthEmail(e.target.value)}
                    placeholder={isStudent ? 'you@university.edu' : 'you@example.com'}
                    autoComplete="email"
                    required
                    className="glass-input mt-1.5 w-full px-3.5 py-2.5 text-sm"
                  />
                </label>

                {authEmail.trim() && isLikelyStudentEmail(authEmail) && (
                  <div className="flex items-center gap-2 text-xs text-[var(--accent-text)]">
                    <GraduationCap className="h-4 w-4 shrink-0" />
                    <span>Student email detected — +50 bonus credits after verification.</span>
                  </div>
                )}

                <label className="block text-xs font-medium text-[var(--text-secondary)]">
                  Password
                  <input
                    type="password"
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    placeholder={authTab === 'register' ? 'At least 8 characters' : 'Your password'}
                    autoComplete={authTab === 'register' ? 'new-password' : 'current-password'}
                    required
                    className="glass-input mt-1.5 w-full px-3.5 py-2.5 text-sm"
                  />
                </label>

                {authError && <p className="text-xs text-rose-500">{authError}</p>}

                <button
                  type="submit"
                  disabled={authBusy}
                  className="btn-primary flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-xs font-semibold"
                >
                  {authBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {pendingLibrarySet
                    ? authTab === 'register'
                      ? 'Sign up & claim free pack'
                      : 'Sign in & claim pack'
                    : authTab === 'register'
                      ? 'Sign up & upload my PDF'
                      : 'Sign in & upload my PDF'}
                </button>
              </form>
            </div>

            {!pendingLibrarySet && (
              <div className="relative z-10 space-y-2.5">
                <div className="text-center text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                  or stay as a guest
                </div>
                <button
                  type="button"
                  onClick={handleStartManualGuide}
                  className="btn-glass flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-xs font-medium text-[var(--text-primary)]"
                >
                  <MousePointer2 className="h-3.5 w-3.5 text-[var(--accent-text)]" />
                  Go manual (guided free JSON upload)
                </button>
              </div>
            )}

            <div className="relative z-10 flex items-center justify-between gap-2 border-t border-[var(--glass-line)] pt-4">
              <button
                type="button"
                onClick={() => {
                  setPendingLibrarySet(null);
                  setPhase('workspace_choice');
                }}
                className="btn-glass inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Shared Library
              </button>
              <button
                type="button"
                onClick={handleFinishOnboarding}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                Open workspace
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===================== STAGE 4: FLOATING DRAGGABLE WIZARD ICON + POINTING CURSOR ===================== */}
      {phase === 'wizard' && wizardContent && (
        <>
          {/* Highlight ring + animated pointing cursor over target element */}
          {targetRect && (
            <div className="pointer-events-none fixed inset-0" style={{ zIndex: Z_DIALOG + 15 }}>
              <div
                className="onboarding-glow-ring fixed rounded-2xl border-2 border-[var(--accent)]"
                style={{
                  top: Math.max(4, targetRect.top - 6),
                  left: Math.max(4, targetRect.left - 6),
                  width: targetRect.width + 12,
                  height: targetRect.height + 12,
                }}
              />
              <div
                className="onboarding-cursor-bob fixed flex items-center justify-center rounded-full bg-[var(--accent)] p-2 text-white shadow-lg"
                style={{
                  top: Math.min(
                    typeof window !== 'undefined' ? window.innerHeight - 48 : targetRect.top,
                    Math.max(12, targetRect.top + Math.min(targetRect.height, 44) - 6)
                  ),
                  left: Math.min(
                    typeof window !== 'undefined' ? window.innerWidth - 48 : targetRect.left,
                    Math.max(12, targetRect.left + Math.min(targetRect.width - 8, 28))
                  ),
                }}
              >
                <MousePointer2 className="h-4 w-4 -rotate-12" />
              </div>
            </div>
          )}

          {/* Expanded explanation card */}
          {!collapsed && (
            <div
              role="region"
              aria-label="Onboarding guide"
              style={popoverStyle}
              className="glass-overlay rounded-[24px] p-4 shadow-2xl space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-mono text-[10.5px] text-[var(--accent-text)]">
                    {wizardContent.eyebrow}
                  </div>
                  <h3 className="font-display text-sm font-semibold leading-snug text-[var(--text-primary)]">
                    {wizardContent.title}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setCollapsed(true)}
                  aria-label="Collapse guide"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)]/70 hover:text-[var(--text-primary)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                {wizardContent.body}
              </p>

              {(wizardContent.primaryLabel || wizardContent.secondaryLabel) && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {wizardContent.primaryLabel && wizardContent.onPrimary && (
                    <button
                      type="button"
                      onClick={wizardContent.onPrimary}
                      className="btn-primary inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-semibold"
                    >
                      {wizardStep === 'demo_ready' && <Play className="h-3.5 w-3.5" />}
                      {wizardContent.primaryLabel}
                    </button>
                  )}
                  {wizardContent.secondaryLabel && wizardContent.onSecondary && (
                    <button
                      type="button"
                      onClick={wizardContent.onSecondary}
                      className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:underline"
                    >
                      {wizardContent.secondaryLabel}
                    </button>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between border-t border-[var(--glass-line)] pt-2 text-[10.5px] text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-1">
                  <GripHorizontal className="h-3 w-3" />
                  Drag icon to move
                </span>
                <button
                  type="button"
                  onClick={handleFinishOnboarding}
                  className="hover:text-[var(--text-primary)] hover:underline"
                >
                  End guide
                </button>
              </div>
            </div>
          )}

          {/* Draggable floating wizard corner icon */}
          <button
            type="button"
            onPointerDown={onPointerDownIcon}
            onPointerMove={onPointerMoveIcon}
            onPointerUp={onPointerUpIcon}
            onPointerCancel={onPointerUpIcon}
            aria-label={collapsed ? 'Open onboarding guide' : 'Collapse onboarding guide'}
            title="Tap to expand or collapse · Drag to move"
            style={{
              position: 'fixed',
              left: wizardPos.x,
              top: wizardPos.y,
              width: ICON_SIZE,
              height: ICON_SIZE,
              zIndex: Z_DIALOG + 21,
              touchAction: 'none',
            }}
            className={`group flex items-center justify-center rounded-full border border-white/25 bg-[var(--accent)] text-white shadow-xl transition-transform ${
              isDragging ? 'scale-105 cursor-grabbing' : 'cursor-grab hover:scale-105'
            }`}
          >
            {wizardStep === 'pdf_generating' ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Sparkles className="h-5 w-5" />
            )}
            {collapsed && (
              <span className="absolute -right-0.5 -top-0.5 h-3.5 w-3.5 rounded-full border-2 border-[var(--bg-canvas)] bg-emerald-400" />
            )}
            {/* Subtle pointing cursor badge attached to the hovering wizard icon */}
            <MousePointer2 className="pointer-events-none absolute -bottom-1 -right-1 h-4 w-4 -rotate-12 text-white drop-shadow" />
          </button>
        </>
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
            <div className="glass-overlay relative w-full max-w-md overflow-hidden rounded-[28px] p-5 space-y-4">
              <div className="relative z-10 flex items-start justify-between gap-3">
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
                  className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)]/70 hover:text-[var(--text-primary)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="relative z-10 text-xs leading-relaxed text-[var(--text-secondary)]">
                {step.body}
              </p>
              <div className="relative z-10 flex items-center justify-between gap-2 border-t border-[var(--glass-line)] pt-3">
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
                      className="btn-glass rounded-full px-3.5 py-1.5 text-xs"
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
                    className="btn-primary rounded-full px-4 py-1.5 text-xs font-medium"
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
