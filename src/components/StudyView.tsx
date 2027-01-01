import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  Eye,
  Flag,
  Layers,
  Loader2,
  MoreHorizontal,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { ConfidenceLevel, RunCountOption, StudySession } from '../core/types';
import {
  STUDY_MODE_META,
  computeAggregateStats,
  computeLatencyLogRatio,
  computeTopicStats,
  computeWordCount,
  formatDuration,
  formatTimerClock,
  getNextChapterFlowStep,
  isChapterCompleted,
  isModeEnabled,
  overrideKey,
  readChapterFlow,
  resolveEffectiveConfig,
  shouldPromptConfidence,
  shouldSuggestGist,
  topicCompositeKey,
  writeChapterFlow,
} from '../core/engine';
import { getShortcutDigit, isEnterKey } from '../core/platform';
import { DEMO_Q_TYPO_ID, DEMO_Q_WRONG_ID } from '../core/seed';
import { api } from '../core/storage';
import {
  claimDailyStreakAnimation,
  enqueueRewardSequences,
  type RewardModalSequence,
} from '../core/rewards';
import { useOsmosis } from '../context/OsmosisContext';
import { Modal } from './ui/Modal';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { AnchoredPopover } from './ui/AnchoredPopover';
import { triggerCelebration } from './ui/ConfettiBurst';
import {
  STUDY_DOCK_CMD_EVENT,
  STUDY_DOCK_STATE_EVENT,
  type StudyDockCommand,
  type StudyDockState,
} from './MobileDock';

type StudyPhase = 'selecting' | 'confidence' | 'revealed';

interface FeedbackState {
  questionKey: string;
  selectedIndex: number;
  correct: boolean;
  triggeredLeech: boolean;
  promotedToMastered: boolean;
  activeSeconds: number;
  latencyLogRatio: number | null;
  answerSwitches: number;
  switchedAnswer: boolean;
  confidence: ConfidenceLevel | null;
}

export function StudyView() {
  const {
    activeWorkspace,
    openRunSetup,
    startRun,
    submitAnswer,
    advanceRunCursor,
    updateDraftRemaining,
    extendTimeboxedRun,
    completeActiveRun,
    discardDraft,
    mutateActiveWorkspace,
    openCardsForTopic,
    saveQuestionOverride,
    clearQuestionOverride,
    acknowledgeLeech,
    openCitationViewer,
    setView,
    user,
    openAuthModal,
  } = useOsmosis();

  const draft = activeWorkspace.activeDraft;
  const settings = activeWorkspace.settings;

  const [phase, setPhase] = useState<StudyPhase>('selecting');
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [firstSelectedIndex, setFirstSelectedIndex] = useState<number | null>(null);
  const [answerSwitches, setAnswerSwitches] = useState(0);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [pendingSeconds, setPendingSeconds] = useState(0);

  const [manualPaused, setManualPaused] = useState(false);
  const [autoPauseReason, setAutoPauseReason] = useState<'hidden' | 'blur' | 'idle' | null>(null);
  const [questionElapsedMs, setQuestionElapsedMs] = useState(0);
  const [sessionRemainingMs, setSessionRemainingMs] = useState(draft?.remainingMs || 0);
  const [optionsRevealed, setOptionsRevealed] = useState(false);
  const [completedSession, setCompletedSession] = useState<StudySession | null>(null);
  const [completedResults, setCompletedResults] = useState<
    Array<{ questionId: string; chapter: string; topic: string; correct: boolean }>
  >([]);

  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [finishConfirmOpen, setFinishConfirmOpen] = useState(false);
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  const [askAiOpen, setAskAiOpen] = useState(false);
  const [aiFollowUp, setAiFollowUp] = useState('');
  const [aiExplainBusy, setAiExplainBusy] = useState(false);
  const [aiExplainError, setAiExplainError] = useState<string | null>(null);
  const [aiExplainResult, setAiExplainResult] = useState<{
    explanation: string;
    optionNotes: string[];
    balanceCredits: number;
  } | null>(null);
  const [relevantCardsOpen, setRelevantCardsOpen] = useState(false);
  const [relevantCardIdx, setRelevantCardIdx] = useState(0);
  const moreBtnRef = useRef<HTMLButtonElement>(null);

  // Inline editor modal (only accessible after answer is revealed)
  const [editOpen, setEditOpen] = useState(false);
  const [editStem, setEditStem] = useState('');
  const [editOptions, setEditOptions] = useState<string[]>([]);
  const [editAnswer, setEditAnswer] = useState(0);
  const [editExplanation, setEditExplanation] = useState('');

  const lastActivityRef = useRef<number>(Date.now());
  const lastTickRef = useRef<number>(Date.now());
  const sessionRemRef = useRef<number>(draft?.remainingMs || 0);
  const totalActiveRef = useRef<number>(draft?.activeDurationMs || 0);
  const advancingRef = useRef<boolean>(false);
  const [questionAnim, setQuestionAnim] = useState<'idle' | 'exit' | 'enter'>('idle');

  const isOverlayOpen =
    editOpen || finishConfirmOpen || discardConfirmOpen || askAiOpen || relevantCardsOpen;
  const isTimerPaused =
    manualPaused || autoPauseReason !== null || phase !== 'selecting' || isOverlayOpen;
  const hideForPause = (manualPaused || autoPauseReason !== null) && phase !== 'revealed';

  const currentItem = draft ? draft.items[draft.cursor] : null;
  const currentQuestion = useMemo(() => {
    if (!currentItem) return null;
    return activeWorkspace.questions.find((q) => q.id === currentItem.questionId) || null;
  }, [activeWorkspace.questions, currentItem]);

  const matchingCards = useMemo(() => {
    if (!currentQuestion) return [];
    const key = topicCompositeKey(currentQuestion.chapter, currentQuestion.topic);
    return activeWorkspace.cards.filter((c) => topicCompositeKey(c.chapter, c.topic) === key);
  }, [activeWorkspace.cards, currentQuestion]);
  const matchingCardCount = matchingCards.length;

  const effectiveConfig = useMemo(
    () => resolveEffectiveConfig(settings, draft?.presetUsed),
    [settings, draft?.presetUsed]
  );

  // Sync timer refs when draft starts
  useEffect(() => {
    if (!draft) return;
    sessionRemRef.current = draft.remainingMs;
    totalActiveRef.current = draft.activeDurationMs;
    setSessionRemainingMs(draft.remainingMs);
  }, [draft?.id]);

  // Reset per-question state cleanly on question change
  useEffect(() => {
    setPhase('selecting');
    setSelectedIndex(null);
    setFirstSelectedIndex(null);
    setAnswerSwitches(0);
    setFeedback(null);
    setPendingSeconds(0);
    setOptionsRevealed(false);
    setQuestionElapsedMs(0);
    setAskAiOpen(false);
    setAiFollowUp('');
    setAiExplainBusy(false);
    setAiExplainError(null);
    setAiExplainResult(null);
    setMoreMenuOpen(false);
    lastTickRef.current = Date.now();
    lastActivityRef.current = Date.now();
  }, [draft?.id, draft?.cursor]);

  // Idle, blur, and visibilitychange listeners
  useEffect(() => {
    if (!draft) return;

    const markActivity = () => {
      lastActivityRef.current = Date.now();
      setAutoPauseReason((prev) => (prev === 'idle' ? null : prev));
    };

    const onVisibility = () => {
      if (document.hidden) setAutoPauseReason('hidden');
      else {
        lastActivityRef.current = Date.now();
        lastTickRef.current = Date.now();
        setAutoPauseReason((prev) => (prev === 'hidden' ? null : prev));
      }
    };

    const onBlur = () => setAutoPauseReason('blur');
    const onFocus = () => {
      lastActivityRef.current = Date.now();
      lastTickRef.current = Date.now();
      setAutoPauseReason((prev) => (prev === 'blur' ? null : prev));
    };

    const events = ['pointerdown', 'keydown', 'mousemove', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, markActivity, { passive: true }));
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, markActivity));
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  }, [draft?.id]);

  const handleFinishSession = useCallback(() => {
    if (!draft) return;
    updateDraftRemaining(sessionRemRef.current, totalActiveRef.current);
    const snapResults = draft.results.map((r) => ({
      questionId: r.questionId,
      chapter: r.chapter,
      topic: r.topic,
      correct: r.correct,
    }));
    const sess = completeActiveRun();
    if (sess) {
      setCompletedSession(sess);
      setCompletedResults(snapResults);
      const touchedChapters = Array.from(new Set(snapResults.map((r) => r.chapter || 'Unsorted')));
      const completedChapterName = touchedChapters.find((ch) => isChapterCompleted(activeWorkspace, ch));
      const completedChapter = Boolean(completedChapterName);
      const acc = sess.totalCount > 0 ? sess.correctCount / sess.totalCount : 0;
      const pct = Math.round(acc * 100);

      const sequence: RewardModalSequence[] = [];
      const streakCheck = claimDailyStreakAnimation();
      if (streakCheck.shouldPlay) {
        const stats = computeAggregateStats({
          ...activeWorkspace,
          sessions: [...activeWorkspace.sessions, sess],
        });
        sequence.push({
          kind: 'streak',
          streakDays: Math.max(1, stats.streak.current || 1),
          variantIndex: streakCheck.variantIndex,
        });
      }

      if (completedChapter && completedChapterName) {
        const chapterTotal =
          activeWorkspace.questions.filter((q) => (q.chapter || 'Unsorted') === completedChapterName).length +
          activeWorkspace.cards.filter((c) => (c.chapter || 'Unsorted') === completedChapterName).length +
          (activeWorkspace.frqPrompts || []).filter((f) => (f.chapter || 'Unsorted') === completedChapterName).length;
        sequence.push({
          kind: 'mastery',
          title: completedChapterName,
          subtitle: `You finished every item in this chapter (${pct}% on this run).`,
          isChapter: true,
        });
        sequence.push({
          kind: 'chest',
          trigger: 'chapter_complete',
          label: `${completedChapterName} Vault`,
          claimKey: `ch:${completedChapterName}:${sess.id}`,
          totalItems: Math.max(1, chapterTotal),
          isGuest: !user,
        });
      } else {
        if (pct === 100 && sess.totalCount >= 1) {
          const masteredTitle =
            sess.scope?.topic ||
            (sess.scope?.chapters && sess.scope.chapters.length === 1 ? sess.scope.chapters[0] : '') ||
            'Perfect run';
          sequence.push({
            kind: 'mastery',
            title: masteredTitle,
            subtitle: `${sess.correctCount} of ${sess.totalCount} correct (100%). Nailed it!`,
            isChapter: false,
          });
        }
        if (pct === 100 && sess.totalCount >= 10) {
          sequence.push({
            kind: 'chest',
            trigger: 'perfect_run',
            label: 'Perfect Run Vault',
            claimKey: `run:${sess.id}`,
            scorePct: pct,
            questionCount: sess.totalCount,
            isGuest: !user,
          });
        }
      }

      if (sequence.length > 0) {
        enqueueRewardSequences(sequence);
      } else if (acc >= 0.8) {
        triggerCelebration('lesson');
      }
    } else {
      setView('dashboard');
    }
  }, [draft, completeActiveRun, updateDraftRemaining, setView, activeWorkspace, user]);

  // Monotonic tick loop
  useEffect(() => {
    if (!draft || isTimerPaused) {
      lastTickRef.current = Date.now();
      return;
    }

    const idleLimitMs = Math.max(30, settings.idleTimeoutSec || 90) * 1000;
    const id = window.setInterval(() => {
      const now = Date.now();
      if (now - lastActivityRef.current > idleLimitMs) {
        setAutoPauseReason('idle');
        return;
      }
      const delta = Math.min(1000, Math.max(0, now - lastTickRef.current));
      lastTickRef.current = now;
      setQuestionElapsedMs((prev) => prev + delta);
      totalActiveRef.current += delta;

      if (draft.timed) {
        sessionRemRef.current = Math.max(0, sessionRemRef.current - delta);
        setSessionRemainingMs(sessionRemRef.current);
        if (sessionRemRef.current <= 0) {
          window.clearInterval(id);
          handleFinishSession();
        }
      }
    }, 250);

    return () => window.clearInterval(id);
  }, [draft?.id, draft?.timed, isTimerPaused, settings.idleTimeoutSec, handleFinishSession]);

  const blindRecallActive = Boolean(draft?.blindRecall) && !optionsRevealed && phase === 'selecting';

  // Step 1: Select an option WITHOUT locking it in (tracks answer switching!)
  const handleSelectOption = useCallback(
    (idx: number) => {
      if (!currentItem || phase !== 'selecting' || hideForPause || isOverlayOpen || blindRecallActive) {
        return;
      }
      if (idx < 0 || idx >= currentItem.options.length) return;
      if (firstSelectedIndex === null) {
        setFirstSelectedIndex(idx);
      } else if (selectedIndex !== null && selectedIndex !== idx) {
        setAnswerSwitches((s) => s + 1);
      }
      setSelectedIndex(idx);
    },
    [
      currentItem,
      phase,
      hideForPause,
      isOverlayOpen,
      blindRecallActive,
      firstSelectedIndex,
      selectedIndex,
    ]
  );

  const finalizeSubmit = useCallback(
    (idx: number, conf: ConfidenceLevel | null, activeSeconds: number) => {
      if (!currentItem || !draft) return;
      const switched =
        answerSwitches > 0 || (firstSelectedIndex !== null && firstSelectedIndex !== idx);
      const outcome = submitAnswer(currentItem.questionId, idx, activeSeconds, conf, {
        usedBlindRecall: Boolean(draft.blindRecall),
        firstSelectedIndex: firstSelectedIndex ?? idx,
        answerSwitches,
        switchedAnswer: switched,
      });
      if (!outcome) return;
      const forceWrong = currentItem.questionId === DEMO_Q_WRONG_ID;
      const isCorrectEffective = forceWrong ? false : outcome.correct;
      setFeedback({
        questionKey: `${currentItem.questionId}:${draft.cursor}`,
        selectedIndex: idx,
        correct: isCorrectEffective,
        triggeredLeech: outcome.triggeredLeech,
        promotedToMastered: forceWrong ? false : outcome.promotedToMastered,
        activeSeconds,
        latencyLogRatio: outcome.latencyLogRatio,
        answerSwitches,
        switchedAnswer: switched,
        confidence: conf,
      });
      setPhase('revealed');
      window.dispatchEvent(
        new CustomEvent('osmosis:demo-event', {
          detail: { type: 'answered', questionId: currentItem.questionId, correct: isCorrectEffective },
        })
      );
    },
    [currentItem, draft, answerSwitches, firstSelectedIndex, submitAnswer]
  );

  // Step 2: Confirm selected option with Enter — pops up confidence check ONLY under defined rules
  const handleConfirmSelection = useCallback(() => {
    if (!currentItem || !currentQuestion || phase !== 'selecting' || selectedIndex === null || hideForPause) {
      return;
    }
    const activeSeconds = Math.max(0.5, questionElapsedMs / 1000);
    const isCorrect = selectedIndex === currentItem.answer;
    const wordCount = computeWordCount(currentItem.question, currentItem.options);
    const liveLatency = computeLatencyLogRatio(
      activeSeconds,
      wordCount,
      settings.baselineWpm ?? 220
    );

    const needsConfidence = shouldPromptConfidence(
      currentQuestion.progress,
      isCorrect,
      effectiveConfig,
      settings,
      liveLatency
    );

    if (needsConfidence) {
      setPendingSeconds(activeSeconds);
      setPhase('confidence');
    } else {
      finalizeSubmit(selectedIndex, null, activeSeconds);
    }
  }, [
    currentItem,
    currentQuestion,
    phase,
    selectedIndex,
    hideForPause,
    questionElapsedMs,
    settings,
    effectiveConfig,
    finalizeSubmit,
  ]);

  // Step 3: Pick confidence 1..3 inside popup -> immediately lock in and reveal answer
  const handlePickConfidence = useCallback(
    (conf: ConfidenceLevel) => {
      if (phase !== 'confidence' || selectedIndex === null) return;
      finalizeSubmit(selectedIndex, conf, Math.max(0.5, pendingSeconds || questionElapsedMs / 1000));
    },
    [phase, selectedIndex, pendingSeconds, questionElapsedMs, finalizeSubmit]
  );

  const handleNext = useCallback(() => {
    if (!draft || advancingRef.current) return;
    window.dispatchEvent(
      new CustomEvent('osmosis:demo-event', {
        detail: { type: 'next', questionId: currentItem?.questionId },
      })
    );
    advancingRef.current = true;
    setQuestionAnim('exit');
    window.setTimeout(() => {
      // Clear per-question feedback/phase BEFORE advancing cursor so the next
      // question never renders a single frame with stale green/red highlights.
      setPhase('selecting');
      setSelectedIndex(null);
      setFirstSelectedIndex(null);
      setAnswerSwitches(0);
      setFeedback(null);
      setPendingSeconds(0);
      setOptionsRevealed(false);
      setQuestionElapsedMs(0);
      setAskAiOpen(false);
      setMoreMenuOpen(false);

      if (draft.cursor + 1 >= draft.items.length) {
        if (draft.timeboxed && sessionRemRef.current > 0) {
          const extended = extendTimeboxedRun();
          if (extended) {
            advanceRunCursor(0);
            setQuestionAnim('enter');
            advancingRef.current = false;
            return;
          }
        }
        setQuestionAnim('idle');
        advancingRef.current = false;
        handleFinishSession();
        return;
      }
      advanceRunCursor(0);
      setQuestionAnim('enter');
      advancingRef.current = false;
    }, 240);
  }, [draft, currentItem?.questionId, extendTimeboxedRun, advanceRunCursor, handleFinishSession]);

  const toggleFlagForReview = useCallback(() => {
    if (!currentItem || !currentQuestion) return;
    const existing = activeWorkspace.questionOverrides?.[overrideKey(currentQuestion.id, currentItem.variantIndex)];
    if (existing?.flagged) {
      clearQuestionOverride(currentQuestion.id, currentItem.variantIndex);
      window.dispatchEvent(
        new CustomEvent('osmosis:demo-event', {
          detail: { type: 'unflagged', questionId: currentQuestion.id },
        })
      );
    } else {
      saveQuestionOverride({
        questionId: currentQuestion.id,
        variantIndex: currentItem.variantIndex,
        flagged: true,
        flagReason: 'other',
        note: 'Flagged for review',
        status: 'active',
      });
      window.dispatchEvent(
        new CustomEvent('osmosis:demo-event', {
          detail: { type: 'flagged', questionId: currentQuestion.id },
        })
      );
    }
  }, [activeWorkspace.questionOverrides, currentItem, currentQuestion, saveQuestionOverride, clearQuestionOverride]);

  const openInlineEditor = useCallback(() => {
    if (phase !== 'revealed' || !currentQuestion || !currentItem) return;
    const isVariant = currentItem.variantIndex >= 0 && currentQuestion.variants[currentItem.variantIndex];
    if (isVariant) {
      const v = currentQuestion.variants[currentItem.variantIndex];
      setEditStem(v.question);
      setEditOptions([...v.options]);
      setEditAnswer(v.answer);
      setEditExplanation(v.explanation || currentQuestion.explanation || '');
    } else {
      setEditStem(currentQuestion.question);
      setEditOptions([...currentQuestion.options]);
      setEditAnswer(currentQuestion.answer);
      setEditExplanation(currentQuestion.explanation || '');
    }
    setMoreMenuOpen(false);
    setEditOpen(true);
  }, [phase, currentQuestion, currentItem]);

  const openExplainModal = useCallback(() => {
    if (!currentItem) return;
    setAiExplainError(null);
    if (currentItem.questionId.startsWith('osmosis-demo-') && !aiExplainResult) {
      setAiExplainResult({
        explanation:
          currentItem.questionId === DEMO_Q_WRONG_ID
            ? 'Every option here was a playful trick! Osmosis never asks you to memorize arbitrary Greek constants. Instead, its scheduler adapts from your real recall speed, accuracy, and confidence—bringing missed items back sooner and spacing mastered ones further out.'
            : currentItem.questionId === DEMO_Q_TYPO_ID
            ? 'This question deliberately shipped with a typo ("panceake") and the wrong answer key so you can practice fixing your bank. Click Edit to spell it right and select "Press E".'
            : 'Correct answers expand the review interval using spaced repetition so you spend less time reviewing things you already know.',
        optionNotes:
          currentItem.questionId === DEMO_Q_WRONG_ID
            ? [
                'α = 0.618 is the golden ratio, not an Osmosis penalty exponent.',
                'β = 1.414 is √2 — unrelated to FSRS scheduling.',
                'γ = 2.718 is Euler’s number e — not used as a lapse reset.',
                'δ = 3.141 is π — included just to make this question unmistakably missable.',
              ]
            : [],
        balanceCredits: 0,
      });
    }
    setAskAiOpen(true);
    window.dispatchEvent(
      new CustomEvent('osmosis:demo-event', {
        detail: { type: 'explain-opened', questionId: currentItem.questionId },
      })
    );
  }, [currentItem, aiExplainResult]);

  // Sync active MCQ runner state to MobileDock
  const currentHasCitation = Boolean(
    currentItem?.citation &&
      (currentItem.citation.pageNum ||
        currentItem.citation.figureId ||
        currentItem.citation.documentId)
  );
  const currentIsLast = Boolean(
    draft && draft.cursor + 1 >= draft.items.length && !(draft.timeboxed && sessionRemRef.current > 0)
  );

  useEffect(() => {
    const active = Boolean(draft && !completedSession && currentItem && currentQuestion);
    const detail: StudyDockState = {
      active,
      phase,
      hasSelection: selectedIndex !== null,
      blindRecallActive,
      paused: hideForPause,
      revealedCorrect:
        phase === 'revealed' && feedback ? feedback.correct : null,
      hasCitation: currentHasCitation,
      matchingCardCount,
      isLast: currentIsLast,
    };
    window.dispatchEvent(new CustomEvent(STUDY_DOCK_STATE_EVENT, { detail }));
  }, [
    draft,
    completedSession,
    currentItem,
    currentQuestion,
    phase,
    selectedIndex,
    blindRecallActive,
    hideForPause,
    feedback,
    currentHasCitation,
    matchingCardCount,
    currentIsLast,
  ]);

  useEffect(() => {
    return () => {
      window.dispatchEvent(
        new CustomEvent(STUDY_DOCK_STATE_EVENT, {
          detail: {
            active: false,
            phase: 'selecting',
            hasSelection: false,
            blindRecallActive: false,
            paused: false,
            revealedCorrect: null,
            hasCitation: false,
            matchingCardCount: 0,
            isLast: false,
          } satisfies StudyDockState,
        })
      );
    };
  }, []);

  // Listen to MobileDock commands for MCQ runner
  useEffect(() => {
    const onDockCmd = (e: Event) => {
      const cmd = (e as CustomEvent<{ cmd?: StudyDockCommand }>).detail?.cmd;
      if (!cmd || !draft || completedSession) return;
      if (cmd === 'resume') {
        setManualPaused(false);
        setAutoPauseReason(null);
      } else if (cmd === 'reveal' && blindRecallActive) {
        setOptionsRevealed(true);
      } else if (cmd === 'confirm' && phase === 'selecting' && selectedIndex !== null) {
        handleConfirmSelection();
      } else if (cmd === 'next' && phase === 'revealed') {
        handleNext();
      } else if (cmd === 'explain' && phase === 'revealed') {
        openExplainModal();
      } else if (cmd === 'card' && matchingCardCount > 0) {
        setRelevantCardIdx(0);
        setRelevantCardsOpen(true);
        if (currentItem) {
          window.dispatchEvent(
            new CustomEvent('osmosis:demo-event', {
              detail: { type: 'card-opened', questionId: currentItem.questionId },
            })
          );
        }
      } else if (cmd === 'source' && currentItem?.citation) {
        openCitationViewer(currentItem.citation);
        window.dispatchEvent(
          new CustomEvent('osmosis:demo-event', {
            detail: { type: 'source-opened', questionId: currentItem.questionId },
          })
        );
      } else if (cmd === 'edit' && phase === 'revealed') {
        openInlineEditor();
        if (currentItem) {
          window.dispatchEvent(
            new CustomEvent('osmosis:demo-event', {
              detail: { type: 'edit-opened', questionId: currentItem.questionId },
            })
          );
        }
      }
    };
    window.addEventListener(STUDY_DOCK_CMD_EVENT, onDockCmd);
    return () => window.removeEventListener(STUDY_DOCK_CMD_EVENT, onDockCmd);
  }, [
    draft,
    completedSession,
    blindRecallActive,
    phase,
    selectedIndex,
    matchingCardCount,
    currentItem,
    handleConfirmSelection,
    handleNext,
    openExplainModal,
    openCitationViewer,
    openInlineEditor,
  ]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!draft || isOverlayOpen) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      // Space always pauses / resumes during selecting or confidence phases
      if (e.key === ' ' && phase !== 'revealed') {
        e.preventDefault();
        if (autoPauseReason !== null) {
          setAutoPauseReason(null);
          setManualPaused(false);
        } else {
          setManualPaused((p) => !p);
        }
        return;
      }

      if (hideForPause) return;

      // F toggles Flag for review anytime
      if (e.key === 'f' || e.key === 'F') {
        if (currentItem) {
          e.preventDefault();
          toggleFlagForReview();
        }
        return;
      }

      // E edits ONLY after answer is revealed
      if ((e.key === 'e' || e.key === 'E') && phase === 'revealed') {
        e.preventDefault();
        openInlineEditor();
        return;
      }

      // R reveals options in Blind Recall mode
      if ((e.key === 'r' || e.key === 'R') && blindRecallActive) {
        e.preventDefault();
        setOptionsRevealed(true);
        return;
      }

      // Confidence popup keys: 1 Guess, 2 Unsure, 3 Sure, Escape back to choices
      if (phase === 'confidence') {
        const digit = getShortcutDigit(e);
        if (digit === 1) {
          e.preventDefault();
          handlePickConfidence('guess');
        } else if (digit === 2) {
          e.preventDefault();
          handlePickConfidence('unsure');
        } else if (digit === 3) {
          e.preventDefault();
          handlePickConfidence('sure');
        } else if (e.key === 'Escape') {
          e.preventDefault();
          setPhase('selecting');
        }
        return;
      }

      // Enter confirms choice (selecting) or advances (revealed)
      if (isEnterKey(e)) {
        if (phase === 'selecting' && selectedIndex !== null && !blindRecallActive) {
          e.preventDefault();
          handleConfirmSelection();
          return;
        }
        if (phase === 'revealed') {
          e.preventDefault();
          handleNext();
          return;
        }
      }

      // 1..N selects/switches option without locking in
      if (phase === 'selecting' && !blindRecallActive && currentItem) {
        const digit = getShortcutDigit(e);
        if (digit !== null) {
          const idx = digit - 1;
          if (idx >= 0 && idx < currentItem.options.length) {
            e.preventDefault();
            handleSelectOption(idx);
          }
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    draft,
    isOverlayOpen,
    phase,
    hideForPause,
    autoPauseReason,
    currentItem,
    selectedIndex,
    blindRecallActive,
    toggleFlagForReview,
    openInlineEditor,
    handlePickConfidence,
    handleConfirmSelection,
    handleNext,
    handleSelectOption,
  ]);

  const saveInlineEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentQuestion || !currentItem) return;
    const cleanStem = editStem.trim();
    const cleanOpts = editOptions.map((o) => o.trim());
    if (!cleanStem || cleanOpts.some((o) => !o)) return;
    const safeAns = Math.max(0, Math.min(cleanOpts.length - 1, editAnswer));
    const isVariant = currentItem.variantIndex >= 0 && Boolean(currentQuestion.variants[currentItem.variantIndex]);

    mutateActiveWorkspace((ws) => ({
      ...ws,
      questions: ws.questions.map((q) => {
        if (q.id !== currentQuestion.id) return q;
        if (isVariant) {
          const nextVariants = q.variants.map((v, idx) =>
            idx === currentItem.variantIndex
              ? { ...v, question: cleanStem, options: cleanOpts, answer: safeAns, explanation: editExplanation.trim() }
              : v
          );
          return { ...q, variants: nextVariants, updatedAt: new Date().toISOString() };
        }
        return {
          ...q,
          question: cleanStem,
          options: cleanOpts,
          answer: safeAns,
          explanation: editExplanation.trim(),
          updatedAt: new Date().toISOString(),
        };
      }),
      activeDraft: ws.activeDraft
        ? {
            ...ws.activeDraft,
            items: ws.activeDraft.items.map((item, idx) => {
              if (idx !== ws.activeDraft!.cursor) return item;
              const reordered = item.optionOrder
                .filter((origIdx) => origIdx < cleanOpts.length)
                .map((origIdx) => cleanOpts[origIdx]);
              const nextOrder =
                reordered.length === cleanOpts.length
                  ? item.optionOrder
                  : cleanOpts.map((_, i) => i);
              return {
                ...item,
                question: cleanStem,
                optionOrder: nextOrder,
                options: nextOrder.map((origIdx) => cleanOpts[origIdx]),
                answer: nextOrder.indexOf(safeAns),
                explanation: editExplanation.trim(),
              };
            }),
          }
        : null,
    }));
    setEditOpen(false);
    window.dispatchEvent(
      new CustomEvent('osmosis:demo-event', {
        detail: { type: 'edit-saved', questionId: currentQuestion.id },
      })
    );
  };

  // --- Completed Session Summary View ---
  if (completedSession) {
    const pct =
      completedSession.totalCount > 0
        ? Math.round((completedSession.correctCount / completedSession.totalCount) * 100)
        : 0;
    const missedIds = Array.from(
      new Set(completedResults.filter((r) => !r.correct).map((r) => r.questionId))
    );
    const missedCount = completedSession.totalCount - completedSession.correctCount;
    const byTopic = new Map<string, { chapter: string; topic: string; total: number; correct: number }>();
    for (const r of completedResults) {
      const k = topicCompositeKey(r.chapter, r.topic);
      const cur = byTopic.get(k) || { chapter: r.chapter, topic: r.topic, total: 0, correct: 0 };
      cur.total += 1;
      if (r.correct) cur.correct += 1;
      byTopic.set(k, cur);
    }
    const weakTopics = Array.from(byTopic.values())
      .map((t) => ({ ...t, pct: Math.round((t.correct / t.total) * 100) }))
      .sort((a, b) => a.pct - b.pct);

    const scopedChapters = completedSession.scope?.chapters || [];
    const scopedTopic = completedSession.scope?.topic || '';
    const retryLabel = scopedTopic
      ? `Retry ${scopedTopic}`
      : scopedChapters.length === 1
      ? `Retry ${scopedChapters[0]}`
      : 'Retry session';

    // Find next unfinished topic/chapter in sorted order
    const allTopicRows = computeTopicStats(activeWorkspace)
      .filter((r) => r.importance !== 'skip' && r.mastered < r.total)
      .sort((a, b) => a.chapter.localeCompare(b.chapter) || a.topic.localeCompare(b.topic));

    let nextTarget: { label: string; chapters: string[]; topic?: string } | null = null;
    if (scopedTopic && scopedChapters.length === 1) {
      const currentKey = topicCompositeKey(scopedChapters[0], scopedTopic);
      const otherInChapter = allTopicRows.find(
        (r) => r.chapter === scopedChapters[0] && r.key !== currentKey
      );
      const nextAny = otherInChapter || allTopicRows.find((r) => r.key !== currentKey);
      if (nextAny) {
        nextTarget = {
          label: nextAny.topic,
          chapters: [nextAny.chapter],
          topic: nextAny.topic,
        };
      }
    } else if (scopedChapters.length === 1) {
      const unfinishedChapters = Array.from(
        new Set(allTopicRows.map((r) => r.chapter))
      ).filter((ch) => ch !== scopedChapters[0]);
      if (unfinishedChapters.length > 0) {
        nextTarget = { label: unfinishedChapters[0], chapters: [unfinishedChapters[0]] };
      }
    } else if (allTopicRows.length > 0) {
      const firstUnfinished = allTopicRows[0];
      nextTarget = {
        label: firstUnfinished.topic,
        chapters: [firstUnfinished.chapter],
        topic: firstUnfinished.topic,
      };
    }

    const modeLabel =
      completedSession.mode === 'comprehensive'
        ? 'Missed & weakest'
        : completedSession.mode === 'timeboxed'
        ? 'Timed session'
        : 'Review';

    return (
      <div className="mx-auto max-w-2xl space-y-6 p-4 sm:p-6">
        <div className="glass-panel p-6 sm:p-7">
          <p className="text-xs font-medium text-[var(--text-muted)]">
            Session complete · {modeLabel}
          </p>
          <h2 className="mt-1.5 font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            {completedSession.correctCount} of {completedSession.totalCount} correct ({pct}%)
          </h2>
          <p className="mt-1 text-sm text-[var(--text-secondary)] tabular-nums">
            {missedIds.length > 0
              ? `${missedCount} missed · Review them now while they're fresh.`
              : 'All questions answered correctly.'}
          </p>

          <div className="mt-5 grid grid-cols-3 gap-4 border-t border-[var(--border-hairline)] pt-5">
            <div>
              <div className="text-xs text-[var(--text-muted)]">Score</div>
              <div className="mt-0.5 font-mono text-xl font-semibold tabular-nums text-[var(--text-primary)]">
                {pct}%
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--text-muted)]">Missed</div>
              <div
                className={`mt-0.5 font-mono text-xl font-semibold tabular-nums ${
                  missedCount > 0 ? 'text-[var(--state-due)]' : 'text-[var(--state-mastered)]'
                }`}
              >
                {missedCount}
              </div>
            </div>
            <div>
              <div className="text-xs text-[var(--text-muted)]">Time</div>
              <div className="mt-0.5 font-mono text-xl font-semibold tabular-nums text-[var(--text-primary)]">
                {formatDuration(completedSession.activeDurationMs)}
              </div>
            </div>
          </div>

          {weakTopics.length > 0 && (
            <div className="mt-6 border-t border-[var(--border-hairline)] pt-5">
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">Topics in this session</h3>
              <div className="mt-2 divide-y divide-[var(--border-hairline)]">
                {weakTopics.map((t) => (
                  <div
                    key={topicCompositeKey(t.chapter, t.topic)}
                    className="flex items-center justify-between gap-3 py-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-[var(--text-primary)]">{t.topic}</span>
                      <span className="ml-2 text-xs text-[var(--text-muted)]">{t.chapter}</span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`font-mono text-xs tabular-nums ${
                          t.pct < 70 ? 'text-[var(--state-due)]' : 'text-[var(--text-secondary)]'
                        }`}
                      >
                        {t.correct}/{t.total} ({t.pct}%)
                      </span>
                      {t.pct < 70 && (
                        <button
                          type="button"
                          onClick={() => {
                            setCompletedSession(null);
                            startRun({
                              mode: 'targeted',
                              count: 'all',
                              chapters: [t.chapter],
                              topic: t.topic,
                              prioritizeUnmastered: true,
                              label: t.topic,
                            });
                          }}
                          className="text-xs font-medium text-[var(--accent-text)] hover:underline whitespace-nowrap"
                        >
                          Practice
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-2.5 border-t border-[var(--border-hairline)] pt-5">
            {(() => {
              const flow = readChapterFlow();
              const flowChapter = scopedChapters.length === 1 ? scopedChapters[0] : null;
              const matchesFlow = Boolean(flow && flowChapter && flow.chapter === flowChapter);
              const nextStep = matchesFlow ? getNextChapterFlowStep(flow, 'mcq') : null;
              const hasFrqForChapter =
                Boolean(flowChapter) &&
                isModeEnabled(activeWorkspace.settings, 'frq') &&
                (activeWorkspace.frqPrompts || []).some(
                  (p) => (p.chapter || 'Unsorted') === flowChapter
                );

              const canContinueFrq = nextStep === 'frq' && flowChapter && hasFrqForChapter;
              const goToFrq = () => {
                if (!flowChapter) return;
                setCompletedSession(null);
                writeChapterFlow({ ...flow!, currentStep: 'frq' });
                try {
                  window.sessionStorage.setItem(
                    'osmosis:frqLaunch',
                    JSON.stringify({ chapters: [flowChapter], count: 'all' })
                  );
                } catch {
                  // ignore storage errors
                }
                setView('frq');
              };

              if (missedIds.length > 0) {
                return (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setCompletedSession(null);
                        startRun({
                          mode: 'comprehensive',
                          count: 'all',
                          questionIds: missedIds,
                          chapters: scopedChapters,
                          topic: scopedTopic,
                          label: `Missed questions (${missedIds.length})`,
                        });
                      }}
                      className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Repeat missed ({missedIds.length})
                    </button>
                    {canContinueFrq && (
                      <button
                        type="button"
                        onClick={goToFrq}
                        className="btn-glass inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] whitespace-nowrap shrink-0"
                      >
                        Skip to {STUDY_MODE_META.frq.label}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </>
                );
              }

              if (canContinueFrq) {
                return (
                  <button
                    type="button"
                    onClick={goToFrq}
                    className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm whitespace-nowrap shrink-0"
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                    Continue to {STUDY_MODE_META.frq.label}
                  </button>
                );
              }

              if (nextTarget) {
                return (
                  <button
                    type="button"
                    onClick={() => {
                      setCompletedSession(null);
                      startRun({
                        mode: 'targeted',
                        count: 'all',
                        chapters: nextTarget!.chapters,
                        topic: nextTarget!.topic,
                        prioritizeUnmastered: true,
                        label: nextTarget!.label,
                      });
                    }}
                    className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm whitespace-nowrap shrink-0"
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                    Next: {nextTarget.label}
                  </button>
                );
              }

              return (
                <button
                  type="button"
                  onClick={() => {
                    setCompletedSession(null);
                    openRunSetup();
                  }}
                  className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm whitespace-nowrap shrink-0"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  New session
                </button>
              );
            })()}

            <button
              type="button"
              onClick={() => {
                setCompletedSession(null);
                const retryCount: RunCountOption =
                  scopedChapters.length || scopedTopic
                    ? 'all'
                    : completedSession.totalCount === 5 ||
                      completedSession.totalCount === 10 ||
                      completedSession.totalCount === 20 ||
                      completedSession.totalCount === 50
                    ? completedSession.totalCount
                    : 'all';
                startRun({
                  mode: 'targeted',
                  count: retryCount,
                  chapters: scopedChapters,
                  topic: scopedTopic,
                  prioritizeUnmastered: false,
                  label: scopedTopic || (scopedChapters.length === 1 ? scopedChapters[0] : 'Retry session'),
                });
              }}
              className="btn-glass inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[var(--text-primary)] whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span className="truncate max-w-[180px]">{retryLabel}</span>
            </button>

            {missedIds.length > 0 && nextTarget && (
              <button
                type="button"
                onClick={() => {
                  setCompletedSession(null);
                  startRun({
                    mode: 'targeted',
                    count: 'all',
                    chapters: nextTarget!.chapters,
                    topic: nextTarget!.topic,
                    prioritizeUnmastered: true,
                    label: nextTarget!.label,
                  });
                }}
                className="btn-glass inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0"
              >
                <ArrowRight className="h-3.5 w-3.5" />
                <span className="truncate max-w-[180px]">Next: {nextTarget.label}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setCompletedSession(null);
                setView('dashboard');
              }}
              className="ml-auto px-3 py-2 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap shrink-0"
            >
              Back to overview
            </button>
          </div>
        </div>
      </div>
    );
  }

  // --- Empty launcher when no draft is active ---
  if (!draft || !currentItem || !currentQuestion) {
    return (
      <div className="mx-auto max-w-2xl p-4 sm:p-6">
        <div className="glass-panel rounded-2xl p-8 sm:p-10 text-center">
          <h2 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            No active session
          </h2>
          <p className="mt-1.5 text-sm text-[var(--text-secondary)] tabular-nums">
            {activeWorkspace.questions.length} question{activeWorkspace.questions.length === 1 ? '' : 's'} ready in {activeWorkspace.name}.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => openRunSetup()}
              className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-sm whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Start session
            </button>
            <button
              type="button"
              onClick={() => setView('dashboard')}
              className="btn-glass px-4 py-2.5 text-sm font-medium text-[var(--text-secondary)] whitespace-nowrap shrink-0"
            >
              Back to overview
            </button>
          </div>
        </div>
      </div>
    );
  }

  const progressPct =
    draft.items.length > 0
      ? Math.round(((draft.cursor + (phase === 'revealed' ? 1 : 0)) / draft.items.length) * 100)
      : 0;
  const isLeech =
    (currentQuestion.progress.leechFlag && !currentQuestion.progress.leechAcknowledged) ||
    Boolean(feedback?.triggeredLeech);
  const activeOverride = activeWorkspace.questionOverrides?.[overrideKey(currentQuestion.id, currentItem.variantIndex)];
  const suggestBrief = shouldSuggestGist(draft.results, currentQuestion.chapter, currentQuestion.topic);
  const hasCitation = Boolean(currentItem.citation && (currentItem.citation.pageNum || currentItem.citation.figureId || currentItem.citation.documentId));

  return (
    <div className="mx-auto max-w-3xl space-y-2.5 px-3 py-2.5 sm:space-y-4 sm:p-6">
      {/* Decluttered session bar: Back · Counter · Timer · Pause · Flag · Menu */}
      <div className="flex items-center justify-between gap-2 sm:gap-3">
        <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
          <button
            type="button"
            onClick={() => setView('dashboard')}
            title="Leave session and return to overview"
            aria-label="Leave session and return to overview"
            className="btn-glass inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text-secondary)]"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <span className="font-mono text-xs tabular-nums text-[var(--text-primary)] shrink-0">
            {draft.cursor + 1} <span className="text-[var(--text-muted)]">/ {draft.items.length}</span>
          </span>
          <span className="hidden truncate text-xs text-[var(--text-muted)] sm:inline">
            · {draft.label}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--glass-line)] bg-[var(--bg-elevated)]/80 px-2.5 py-1 font-mono text-xs tabular-nums text-[var(--text-secondary)]">
            <Clock className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            {draft.timed ? formatTimerClock(sessionRemainingMs) : formatTimerClock(questionElapsedMs)}
          </span>

          {phase !== 'revealed' && (
            <button
              type="button"
              onClick={() => {
                if (autoPauseReason !== null) {
                  setAutoPauseReason(null);
                  setManualPaused(false);
                } else {
                  setManualPaused((p) => !p);
                }
              }}
              aria-label={hideForPause ? 'Resume quiz' : 'Pause quiz'}
              title={hideForPause ? 'Resume (Space)' : 'Pause & hide question (Space)'}
              className="btn-glass inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)]"
            >
              {hideForPause ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            </button>
          )}

          <button
            type="button"
            data-tour="study-flag"
            onClick={toggleFlagForReview}
            aria-pressed={Boolean(activeOverride?.flagged)}
            aria-label={activeOverride?.flagged ? 'Remove review flag' : 'Flag question for review'}
            title={activeOverride?.flagged ? 'Flagged for review' : 'Flag for review'}
            className={`btn-glass inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium ${
              activeOverride?.flagged
                ? 'border-[var(--state-learning)] bg-[var(--state-learning-soft)] text-[var(--state-learning)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <Flag className={`h-3.5 w-3.5 ${activeOverride?.flagged ? 'fill-current' : ''}`} />
            <span className="hidden sm:inline">{activeOverride?.flagged ? 'Flagged' : 'Flag'}</span>
          </button>

          <button
            ref={moreBtnRef}
            type="button"
            onClick={() => setMoreMenuOpen((o) => !o)}
            aria-haspopup="menu"
            aria-expanded={moreMenuOpen}
            aria-label="Session options"
            className="btn-glass inline-flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)]"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>

          <AnchoredPopover
            open={moreMenuOpen}
            onClose={() => setMoreMenuOpen(false)}
            anchorRef={moreBtnRef}
            side="bottom"
            align="end"
            minWidth={210}
          >
            <div className="p-1.5 space-y-0.5" role="menu">
              {phase === 'revealed' && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={openInlineEditor}
                    className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  >
                    <Pencil className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                    <span>Edit question</span>
                    <kbd className="keycap ml-auto hidden font-mono text-[10px] xl:inline-flex">E</kbd>
                  </button>
                  <div className="my-1 border-t border-[var(--glass-line)]" />
                </>
              )}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setFinishConfirmOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
              >
                <CheckCircle2 className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                <span>Finish &amp; save session</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMoreMenuOpen(false);
                  setDiscardConfirmOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-left text-xs text-[var(--state-due)] hover:bg-red-500/10"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Discard session</span>
              </button>
            </div>
          </AnchoredPopover>
        </div>
      </div>

      {/* Hairline progress rail */}
      <div className="h-1.5 w-full overflow-hidden rounded-full border border-[var(--border-base)] bg-[var(--bg-canvas)]">
        <div
          className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-200 ease-out"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Leech notice (hidden while paused) */}
      {isLeech && !hideForPause && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--wrong)] bg-[var(--state-due-soft)] px-3.5 py-2 text-xs text-[var(--wrong)]">
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            Frequently missed ({currentQuestion.progress.lapses}×)
          </span>
          <div className="flex items-center gap-3">
            {matchingCardCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setRelevantCardIdx(0);
                  setRelevantCardsOpen(true);
                }}
                className="inline-flex items-center gap-1 font-medium underline underline-offset-2 hover:opacity-80"
              >
                <Layers className="h-3.5 w-3.5" />
                {matchingCardCount} card{matchingCardCount === 1 ? '' : 's'}
              </button>
            )}
            <button
              type="button"
              onClick={() => acknowledgeLeech(currentQuestion.id)}
              className="rounded-full border border-[var(--state-due)]/50 px-2.5 py-0.5 font-medium hover:bg-[var(--state-due)]/15"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Quiet key-point card suggestion */}
      {suggestBrief && matchingCardCount > 0 && !isLeech && !hideForPause && (
        <div className="hidden sm:flex items-center justify-between gap-2 px-1 text-xs text-[var(--text-muted)]">
          <span>Missed a few in {currentQuestion.topic} — check the key card?</span>
          <button
            type="button"
            onClick={() => {
              setRelevantCardIdx(0);
              setRelevantCardsOpen(true);
            }}
            className="font-medium text-[var(--accent-text)] hover:underline"
          >
            View card →
          </button>
        </div>
      )}

      {/* Question Card — completely hidden while paused */}
      {hideForPause ? (
        <div className="glass-panel flex min-h-[280px] sm:min-h-[320px] flex-col items-center justify-center rounded-2xl p-6 sm:p-8 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--glass-line)] bg-[var(--bg-subtle)] text-[var(--text-secondary)]">
            <Pause className="h-5 w-5" />
          </div>
          <h2 className="mt-4 text-lg font-medium text-[var(--text-primary)]">Session paused</h2>
          <p className="mt-1 max-w-sm text-sm text-[var(--text-muted)]">
            {manualPaused
              ? 'Question hidden while the timer is stopped.'
              : autoPauseReason === 'idle'
              ? 'Paused after inactivity. Question hidden to protect active timing.'
              : 'Paused while tab was unfocused. Question hidden to protect active timing.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setManualPaused(false);
              setAutoPauseReason(null);
            }}
            className="btn-primary mt-5 hidden xl:inline-flex items-center gap-2 rounded-full px-5 py-2 text-sm"
          >
            <Play className="h-4 w-4 fill-current" />
            Resume <kbd className="keycap ml-1 font-mono text-[10px]">Space</kbd>
          </button>
        </div>
      ) : (
        <article
          key={`${currentQuestion.id}-${draft.cursor}`}
          data-tour="study-article"
          className={`glass-panel relative overflow-hidden rounded-2xl p-4 sm:p-8 ${
            questionAnim === 'exit'
              ? 'animate-question-exit-left'
              : questionAnim === 'enter'
              ? 'animate-question-enter-right'
              : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs text-[var(--text-muted)]">
            <span className="truncate">
              {currentQuestion.chapter} · {currentQuestion.topic}
            </span>
            {draft.blindRecall && phase === 'selecting' && (
              <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--accent-text)] shrink-0">
                Blind
              </span>
            )}
          </div>

          <h2 className="mt-2 sm:mt-4 text-[15.5px] sm:text-[21px] font-medium leading-snug tracking-[-0.015em] text-[var(--text-primary)]">
            {currentItem.question}
          </h2>

          {/* Options (or Blind Recall cover) */}
          {blindRecallActive ? (
            <div className="mt-4 sm:mt-6 rounded-2xl border border-dashed border-[var(--glass-line-hover)] bg-[var(--bg-canvas)]/45 p-6 sm:p-7 text-center">
              <p className="text-sm text-[var(--text-secondary)]">
                Recall the answer first, then tap below to reveal choices.
              </p>
              <button
                type="button"
                onClick={() => setOptionsRevealed(true)}
                className="btn-primary mt-4 hidden xl:inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm"
              >
                <Eye className="h-4 w-4" />
                Reveal options <kbd className="keycap ml-1 font-mono text-[10px]">R</kbd>
              </button>
            </div>
          ) : (
            <div className="mt-3.5 sm:mt-6 space-y-2 sm:space-y-2.5" data-tour="study-options">
              {currentItem.options.map((opt, idx) => {
                const isRevealed =
                  phase === 'revealed' &&
                  feedback !== null &&
                  feedback.questionKey === `${currentItem.questionId}:${draft.cursor}`;
                const forceWrongQuestion = currentItem.questionId === DEMO_Q_WRONG_ID;
                const isCorrect = forceWrongQuestion ? false : idx === currentItem.answer;
                const isSelected = !isRevealed && selectedIndex === idx;
                const isPicked = isRevealed && feedback.selectedIndex === idx;
                const optExplanation = currentItem.optionExplanations?.[idx];
                const showFallbackRationale =
                  isRevealed &&
                  !optExplanation &&
                  ((forceWrongQuestion && isPicked) || (!forceWrongQuestion && isCorrect)) &&
                  Boolean(currentItem.explanation);

                let stateStyle = 'study-option-rest';
                if (isSelected) {
                  stateStyle = 'study-option-selected';
                } else if (isRevealed) {
                  if (isCorrect) {
                    stateStyle = 'study-option-correct';
                  } else if (isPicked && !isCorrect) {
                    stateStyle = 'study-option-wrong';
                  } else {
                    stateStyle =
                      'rounded-xl border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-muted)] opacity-75';
                  }
                }

                const rawHours =
                  isRevealed && isCorrect && currentQuestion.progress.dueAt
                    ? (Date.parse(currentQuestion.progress.dueAt) - Date.now()) / 3_600_000
                    : null;
                const nextReviewBadge =
                  rawHours === null
                    ? null
                    : feedback?.correct
                    ? {
                        label: `Next in ${Math.max(1, Math.round(rawHours / 24))}d`,
                        title: 'When this question is next scheduled for review',
                        tone: 'border-[var(--correct)]/50 bg-[var(--state-mastered-soft)] text-[var(--correct)]',
                      }
                    : {
                        label: rawHours < 18 ? 'Review soon' : `Retry in ${Math.round(rawHours / 24)}d`,
                        title: 'Because this was missed, it will come back sooner',
                        tone: 'border-[var(--state-due)]/40 bg-[var(--state-due-soft)] text-[var(--state-due)]',
                      };

                return (
                  <div key={`${currentItem.questionId}-${draft.cursor}-${idx}`} className="space-y-1">
                    <button
                      type="button"
                      disabled={phase !== 'selecting'}
                      onClick={() => handleSelectOption(idx)}
                      className={`flex w-full items-start gap-2.5 sm:gap-3.5 rounded-xl border px-3 py-2.5 sm:px-4 sm:py-3.5 text-left text-[13.5px] sm:text-sm leading-snug ${stateStyle}`}
                    >
                      {/* Letter pill on phone/tablet; keycap digit on desktop */}
                      <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[var(--glass-line)] bg-[var(--bg-canvas)]/55 font-mono text-[10.5px] font-medium text-[var(--text-secondary)] xl:hidden">
                        {String.fromCharCode(65 + idx)}
                      </span>
                      <span className="keycap mt-0.5 hidden shrink-0 font-mono tabular-nums xl:inline-flex">
                        {idx + 1}
                      </span>
                      <span className="flex-1 pt-0.5">{opt}</span>
                      {isRevealed && isCorrect && (
                        <span className="mt-0.5 inline-flex shrink-0 items-center gap-1.5 font-mono text-xs font-medium tabular-nums text-[var(--correct)]">
                          {nextReviewBadge !== null && (
                            <span
                              title={nextReviewBadge.title}
                              className={`tag-rect hidden sm:inline-flex ${nextReviewBadge.tone}`}
                            >
                              {nextReviewBadge.label}
                            </span>
                          )}
                          <CheckCircle2 className="h-4 w-4" />
                        </span>
                      )}
                      {isRevealed && isPicked && !isCorrect && (
                        <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--wrong)]" />
                      )}
                    </button>

                    {/* Per-choice explanation — rounded liquid bubble */}
                    {isRevealed && (optExplanation || showFallbackRationale) && (
                      <div
                        className={`ml-7 sm:ml-10 rounded-xl border px-3 py-1.5 sm:py-2 text-[11.5px] sm:text-xs leading-snug sm:leading-relaxed ${
                          isCorrect
                            ? 'border-[var(--correct)]/40 bg-[var(--state-mastered-soft)] text-[var(--text-primary)]'
                            : 'border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {optExplanation || currentItem.explanation}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Confirm bar while selecting — desktop only (dock orb confirms on phone/tablet) */}
          {phase === 'selecting' && !blindRecallActive && selectedIndex !== null && (
            <div className="hidden xl:flex mt-5 items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-4">
              <span className="text-xs text-[var(--text-muted)]">
                Choice <span className="font-mono text-[var(--text-primary)]">{selectedIndex + 1}</span> selected
                {answerSwitches > 0 && (
                  <span className="ml-2">· Switched {answerSwitches}×</span>
                )}
              </span>
              <button
                type="button"
                data-tour="study-confirm"
                onClick={handleConfirmSelection}
                className="btn-primary inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm"
              >
                Confirm answer
                <kbd className="keycap ml-0.5 font-mono text-[10px]">Enter</kbd>
              </button>
            </div>
          )}

          {/* Post-answer Feedback Footer — compact on mobile (dock owns Next & wrong actions) */}
          {phase === 'revealed' &&
            feedback &&
            feedback.questionKey === `${currentItem.questionId}:${draft.cursor}` && (
            <div className="mt-3 sm:mt-6 space-y-3 sm:space-y-4 border-t border-[var(--border-hairline)] pt-3 sm:pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  className={`inline-flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm font-medium ${
                    feedback.correct ? 'text-[var(--state-mastered)]' : 'text-[var(--state-due)]'
                  }`}
                >
                  {feedback.correct ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : (
                    <XCircle className="h-4 w-4" />
                  )}
                  {feedback.correct ? 'Correct' : 'Incorrect'}
                  {feedback.promotedToMastered && (
                    <span className="text-xs font-normal text-[var(--state-mastered)]">
                      · Mastered
                    </span>
                  )}
                  {feedback.confidence && (
                    <span className="text-xs font-normal text-[var(--text-muted)]">
                      · {feedback.confidence}
                    </span>
                  )}
                  {feedback.switchedAnswer && (
                    <span className="hidden sm:inline text-xs font-normal text-[var(--text-muted)]">
                      · switched {feedback.answerSwitches || 1}×
                    </span>
                  )}
                </div>
                <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                  {feedback.activeSeconds.toFixed(1)}s
                  {feedback.latencyLogRatio !== null
                    ? ` · ${feedback.latencyLogRatio > 0 ? '+' : ''}${feedback.latencyLogRatio.toFixed(2)}`
                    : ''}
                </span>
              </div>

              <div className="hidden xl:flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  {hasCitation ? (
                    <button
                      type="button"
                      data-tour="study-source"
                      onClick={() => {
                        openCitationViewer(currentItem.citation!);
                        window.dispatchEvent(
                          new CustomEvent('osmosis:demo-event', {
                            detail: { type: 'source-opened', questionId: currentItem.questionId },
                          })
                        );
                      }}
                      className="btn-glass inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--accent-text)]"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      Source{currentItem.citation?.pageNum ? ` · p.${currentItem.citation.pageNum}` : ''}
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-1 text-xs text-[var(--text-muted)]/70">
                      <BookOpen className="h-3.5 w-3.5" />
                      No source linked
                    </span>
                  )}

                  <button
                    type="button"
                    data-tour="study-explain"
                    onClick={openExplainModal}
                    className="btn-glass inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)]"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[var(--stripe-accent)]" />
                    {currentItem.questionId.startsWith('osmosis-demo-') ? 'Explain (demo)' : 'Explain (0.1 cr)'}
                  </button>

                  {matchingCardCount > 0 && (
                    <button
                      type="button"
                      data-tour="study-card"
                      onClick={() => {
                        setRelevantCardIdx(0);
                        setRelevantCardsOpen(true);
                        window.dispatchEvent(
                          new CustomEvent('osmosis:demo-event', {
                            detail: { type: 'card-opened', questionId: currentItem.questionId },
                          })
                        );
                      }}
                      className="btn-glass inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)]"
                    >
                      <Layers className="h-3.5 w-3.5" />
                      Card{matchingCardCount > 1 ? `s (${matchingCardCount})` : ''}
                    </button>
                  )}

                  <button
                    type="button"
                    data-tour="study-edit"
                    onClick={() => {
                      openInlineEditor();
                      window.dispatchEvent(
                        new CustomEvent('osmosis:demo-event', {
                          detail: { type: 'edit-opened', questionId: currentItem.questionId },
                        })
                      );
                    }}
                    className="btn-glass inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </button>
                </div>

                <button
                  type="button"
                  data-tour="study-next"
                  onClick={handleNext}
                  className="btn-primary inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm"
                >
                  {draft.cursor + 1 >= draft.items.length && !(draft.timeboxed && sessionRemRef.current > 0)
                    ? 'View summary'
                    : 'Next'}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Confidence Popup Overlay (fires AFTER Confirm, BEFORE answer is revealed) */}
          {phase === 'confidence' && (
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Rate your confidence"
              className="absolute inset-0 z-10 flex items-center justify-center bg-[var(--modal-scrim)] backdrop-blur-[3px] p-4 sm:p-5"
            >
              <div className="glass-overlay w-full max-w-sm rounded-2xl p-5 sm:p-6 text-center">
                <p className="font-mono text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
                  Before reveal · Choice {(selectedIndex ?? 0) + 1}
                </p>
                <h3 className="mt-1.5 text-lg font-semibold text-[var(--text-primary)]">
                  How confident are you?
                </h3>
                <div className="mt-5 grid grid-cols-3 gap-2.5">
                  {([
                    { id: 'guess', label: 'Guess', key: '1' },
                    { id: 'unsure', label: 'Unsure', key: '2' },
                    { id: 'sure', label: 'Sure', key: '3' },
                  ] as Array<{ id: ConfidenceLevel; label: string; key: string }>).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handlePickConfidence(c.id)}
                      className="btn-glass flex flex-col items-center gap-1.5 rounded-2xl px-3 py-3.5 text-sm font-medium text-[var(--text-primary)] hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)]"
                    >
                      <kbd className="keycap hidden font-mono text-[11px] xl:inline-flex">{c.key}</kbd>
                      <span>{c.label}</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setPhase('selecting')}
                  className="mt-4 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  Change answer <span className="hidden xl:inline">(<kbd className="font-mono">Esc</kbd>)</span>
                </button>
              </div>
            </div>
          )}
        </article>
      )}

      {/* Minimal dynamic shortcut strip — desktop only */}
      <div className="hidden xl:flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs text-[var(--text-muted)]">
        {phase === 'selecting' && (
          <>
            {blindRecallActive ? (
              <span>
                <kbd className="keycap">R</kbd> reveal options
              </span>
            ) : (
              <span>
                <kbd className="keycap font-mono">1</kbd>–<kbd className="keycap font-mono">{currentItem.options.length}</kbd> select
              </span>
            )}
            <span>·</span>
            <span>
              <kbd className="keycap">Enter</kbd> confirm
            </span>
            <span>·</span>
            <span>
              <kbd className="keycap">F</kbd> flag
            </span>
            <span>·</span>
            <span>
              <kbd className="keycap">Space</kbd> {hideForPause ? 'resume' : 'pause'}
            </span>
          </>
        )}
        {phase === 'confidence' && (
          <>
            <span>
              <kbd className="keycap font-mono">1</kbd>–<kbd className="keycap font-mono">3</kbd> confidence
            </span>
            <span>·</span>
            <span>
              <kbd className="keycap">Esc</kbd> back
            </span>
          </>
        )}
        {phase === 'revealed' && (
          <>
            <span>
              <kbd className="keycap">Enter</kbd> next
            </span>
            <span>·</span>
            <span>
              <kbd className="keycap">E</kbd> edit
            </span>
            <span>·</span>
            <span>
              <kbd className="keycap">F</kbd> flag
            </span>
          </>
        )}
      </div>

      {/* Live OpenRouter MCQ Explainer Modal (0.10 credits) */}
      <Modal
        open={askAiOpen}
        onClose={() => setAskAiOpen(false)}
        title="Explain this question"
        description={
          currentItem.questionId.startsWith('osmosis-demo-')
            ? 'Free sample AI walkthrough — no account or credits needed.'
            : '0.10 cr per run · auto-refunded if generation fails.'
        }
        size="md"
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            {currentItem.questionId.startsWith('osmosis-demo-') ? (
              <span className="font-mono text-xs tabular-nums text-[var(--state-mastered)]">
                Demo preview · 0.00 cr
              </span>
            ) : aiExplainResult ? (
              <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                Balance: {aiExplainResult.balanceCredits.toFixed(2)} cr
              </span>
            ) : (
              <span className="font-mono text-xs text-[var(--text-muted)]">0.10 cr / run</span>
            )}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAskAiOpen(false)}
                className="btn-glass px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)]"
              >
                Close
              </button>
              {user ? (
                <button
                  type="button"
                  disabled={aiExplainBusy}
                  onClick={async () => {
                    if (!currentItem || !currentQuestion) return;
                    setAiExplainBusy(true);
                    setAiExplainError(null);
                    try {
                      const originalSelected =
                        selectedIndex !== null && currentItem.optionOrder
                          ? currentItem.optionOrder[selectedIndex] ?? selectedIndex
                          : selectedIndex;
                      const res = await api.explainQuestion(currentQuestion.id, {
                        workspaceId: activeWorkspace.id,
                        selectedIndex: originalSelected,
                        followUp: aiFollowUp.trim() || undefined,
                      });
                      setAiExplainResult({
                        explanation: res.explanation,
                        optionNotes: res.optionNotes || [],
                        balanceCredits: res.balanceCredits,
                      });
                    } catch (err) {
                      setAiExplainError((err as Error).message || 'Could not generate explanation.');
                    } finally {
                      setAiExplainBusy(false);
                    }
                  }}
                  className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium disabled:opacity-50"
                >
                  {aiExplainBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {aiExplainBusy
                    ? 'Explaining...'
                    : aiExplainResult
                    ? 'Ask follow-up (0.1 cr)'
                    : 'Explain (0.1 cr)'}
                </button>
              ) : !currentItem.questionId.startsWith('osmosis-demo-') ? (
                <button
                  type="button"
                  onClick={() => {
                    setAskAiOpen(false);
                    openAuthModal('login');
                  }}
                  className="btn-primary px-4 py-2 text-xs font-medium"
                >
                  Sign in to explain
                </button>
              ) : null}
            </div>
          </div>
        }
      >
        <div className="space-y-4 text-sm text-[var(--text-secondary)]">
          {!user && !currentItem.questionId.startsWith('osmosis-demo-') && (
            <p className="text-xs text-[var(--text-muted)]">
              Sign in to use AI explanations with free trial credits.
            </p>
          )}

          {user && (
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Optional follow-up question
              <input
                type="text"
                maxLength={300}
                value={aiFollowUp}
                onChange={(e) => setAiFollowUp(e.target.value)}
                placeholder="e.g. Why isn't choice B right? Give a quick analogy."
                className="glass-input mt-1.5 w-full px-3 py-2 text-sm"
              />
            </label>
          )}

          {aiExplainError && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-[var(--state-due)]">
              {aiExplainError}
            </div>
          )}

          {aiExplainResult && (
            <div className="space-y-3 rounded-xl border border-[var(--glass-line)] bg-[var(--bg-canvas)]/50 p-4">
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-primary)]">
                {aiExplainResult.explanation}
              </p>
              {aiExplainResult.optionNotes.length > 0 && (
                <div className="border-t border-[var(--border-hairline)] pt-3 space-y-1.5">
                  <div className="text-[11px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                    Option breakdown
                  </div>
                  <ul className="space-y-1.5 text-xs text-[var(--text-secondary)]">
                    {aiExplainResult.optionNotes.map((note, idx) => (
                      <li key={idx} className="leading-snug">
                        <span className="font-mono font-semibold text-[var(--text-primary)] mr-1.5">
                          {String.fromCharCode(65 + idx)}.
                        </span>
                        {note}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {hasCitation && (
            <button
              type="button"
              onClick={() => {
                setAskAiOpen(false);
                openCitationViewer(currentItem.citation!);
              }}
              className="btn-glass inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-[var(--accent-text)]"
            >
              <BookOpen className="h-3.5 w-3.5" />
              Open linked book source
            </button>
          )}
        </div>
      </Modal>

      {/* Relevant Key-Point Cards Pop-up (keeps user inside Study tab) */}
      <Modal
        open={relevantCardsOpen}
        onClose={() => setRelevantCardsOpen(false)}
        title={`Key-point card${matchingCards.length === 1 ? '' : 's'}`}
        description={`${currentQuestion.chapter} · ${currentQuestion.topic}`}
        size="sm"
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            {matchingCards.length > 1 ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setRelevantCardIdx((i) => (i - 1 + matchingCards.length) % matchingCards.length)
                  }
                  className="btn-glass px-2.5 py-1.5 text-xs text-[var(--text-secondary)]"
                >
                  Prev
                </button>
                <span className="font-mono text-xs tabular-nums text-[var(--text-muted)]">
                  {(relevantCardIdx % matchingCards.length) + 1} / {matchingCards.length}
                </span>
                <button
                  type="button"
                  onClick={() => setRelevantCardIdx((i) => (i + 1) % matchingCards.length)}
                  className="btn-glass px-2.5 py-1.5 text-xs text-[var(--text-secondary)]"
                >
                  Next
                </button>
              </div>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={() => setRelevantCardsOpen(false)}
              className="btn-primary px-4 py-2 text-sm"
            >
              Back to question
            </button>
          </div>
        }
      >
        {matchingCards.length > 0 && (() => {
          const card = matchingCards[relevantCardIdx % matchingCards.length];
          return (
            <div className="space-y-3">
              {card.bullets && card.bullets.length > 0 ? (
                <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-[var(--text-primary)]">
                  {card.bullets.map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm font-medium leading-relaxed text-[var(--text-primary)]">
                  {card.point}
                </p>
              )}
            </div>
          );
        })()}
      </Modal>

      {/* Inline Editor Modal (only reachable after reveal) */}
      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={
          currentItem.variantIndex >= 0
            ? `Edit variant ${currentItem.variantIndex + 1} (${currentQuestion.id})`
            : `Edit question (${currentQuestion.id})`
        }
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditOpen(false)}
              className="btn-glass px-3.5 py-2 text-sm font-medium text-[var(--text-secondary)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="study-inline-edit"
              className="btn-primary px-4 py-2 text-sm"
            >
              Save changes
            </button>
          </>
        }
      >
        <form id="study-inline-edit" onSubmit={saveInlineEdit} className="space-y-4">
          <label className="block text-sm font-medium text-[var(--text-secondary)]">
            Question prompt
            <textarea
              value={editStem}
              onChange={(e) => setEditStem(e.target.value)}
              rows={3}
              required
              className="glass-input mt-1.5 w-full px-3 py-2 text-sm"
            />
          </label>
          <div className="space-y-2">
            <span className="block text-sm font-medium text-[var(--text-secondary)]">
              Options (select the correct answer)
            </span>
            {editOptions.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="inline-edit-answer"
                  checked={editAnswer === idx}
                  onChange={() => setEditAnswer(idx)}
                  aria-label={`Mark option ${idx + 1} correct`}
                  className="h-4 w-4 accent-[var(--stripe-accent)]"
                />
                <input
                  type="text"
                  value={opt}
                  onChange={(e) =>
                    setEditOptions((prev) => prev.map((x, i) => (i === idx ? e.target.value : x)))
                  }
                  required
                  className="glass-input flex-1 px-3 py-1.5 text-sm"
                />
              </div>
            ))}
          </div>
          <label className="block text-sm font-medium text-[var(--text-secondary)]">
            Explanation
            <textarea
              value={editExplanation}
              onChange={(e) => setEditExplanation(e.target.value)}
              rows={2}
              className="glass-input mt-1.5 w-full px-3 py-2 text-sm"
            />
          </label>
        </form>
      </Modal>

      <ConfirmDialog
        open={finishConfirmOpen}
        title="Finish session early"
        message={
          draft.results.length > 0
            ? `Save ${draft.results.length} answered question(s) as a completed session and view your summary?`
            : 'No questions have been answered yet. Exit back to overview?'
        }
        confirmLabel={draft.results.length > 0 ? 'Finish & save' : 'Exit'}
        onConfirm={() => {
          setFinishConfirmOpen(false);
          handleFinishSession();
        }}
        onCancel={() => setFinishConfirmOpen(false)}
      />

      <ConfirmDialog
        open={discardConfirmOpen}
        title="Discard unfinished run"
        message="Remove this in-progress run? Any questions you already answered keep their updated mastery state, but no session entry will be saved."
        confirmLabel="Discard run"
        destructive
        onConfirm={() => {
          setDiscardConfirmOpen(false);
          discardDraft();
        }}
        onCancel={() => setDiscardConfirmOpen(false)}
      />
    </div>
  );
}
