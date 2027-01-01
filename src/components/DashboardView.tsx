import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LiquidSegmented } from './ui/LiquidControls';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Pencil,
  Play,
  RotateCcw,
  Search,
} from 'lucide-react';
import { DOCK_ACTION_EVENT } from './MobileDock';
import { useOsmosis } from '../context/OsmosisContext';
import {
  computeAggregateStats,
  computeExamDailyGoal,
  computeTopicStats,
  formatDuration,
  getEnabledModes,
  getScopeImportance,
  resolveEffectiveConfig,
  SCOPE_IMPORTANCE_LABELS,
  STUDY_MODE_META,
  writeChapterFlow,
} from '../core/engine';
import type {
  FrqPrompt,
  KeyPointCard,
  ScopeImportance,
  StudyContentMode,
  TopicStatsRow,
} from '../core/types';
import { CalendarWidget } from './ui/CalendarWidget';
import { ChapterDeckCard, MultiArcProgress } from './ui/ChapterDeckCard';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { Modal } from './ui/Modal';

const naturalCompare = (a: string, b: string) =>
  a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

const importanceRank = (imp: ScopeImportance) => (imp === 'core' ? 0 : imp === 'glue' ? 1 : 2);

interface ChapterBundle {
  chapter: string;
  topicRows: TopicStatsRow[];
  cards: KeyPointCard[];
  frqs: FrqPrompt[];
  cardsDone: number;
  cardsTotal: number;
  mcqMastered: number;
  mcqLearning: number;
  mcqDue: number;
  mcqTotal: number;
  frqAttempted: number;
  frqFullCredit: number;
  frqTotal: number;
  availableSteps: StudyContentMode[];
  completedSteps: Set<StudyContentMode>;
  nextStep: StudyContentMode | null;
  totalUnits: number;
  doneUnits: number;
  progressPct: number;
  importance: ScopeImportance;
}

export function DashboardView() {
  const {
    activeWorkspace,
    openRunSetup,
    openCalendarModal,
    startRun,
    resumeDraft,
    discardDraft,
    openCardsForTopic,
    setScopeImportance,
    renameChapter,
    setChapterOrder,
    setView,
  } = useOsmosis();

  const [searchSheetOpen, setSearchSheetOpen] = useState(false);
  const [sheetQuery, setSheetQuery] = useState('');
  const [selectedChapter, setSelectedChapter] = useState<string | null>(null);
  const [expandedStepDetails, setExpandedStepDetails] = useState<Record<string, boolean>>({});
  const [discardConfirmOpen, setDiscardConfirmOpen] = useState(false);
  const [editingChapter, setEditingChapter] = useState<string | null>(null);
  const [editChapterName, setEditChapterName] = useState('');
  const [editChapterPos, setEditChapterPos] = useState(1);

  const heroInnerRef = useRef<HTMLDivElement>(null);
  const chaptersSectionRef = useRef<HTMLElement>(null);
  const chaptersRowRef = useRef<HTMLDivElement>(null);
  const chapterCardRefs = useRef<Map<string, HTMLElement>>(new Map());
  const autoSelectedWsRef = useRef<string | null>(null);
  const didInitialScrollRef = useRef(false);
  const touchActiveRef = useRef(false);
  const autoSnappingRef = useRef(false);
  const gestureStartYRef = useRef(0);
  const snapTimerRef = useRef<number | null>(null);

  useEffect(() => {
    autoSelectedWsRef.current = null;
    didInitialScrollRef.current = false;
    setExpandedStepDetails({});
  }, [activeWorkspace.id]);

  useEffect(() => {
    setExpandedStepDetails({});
  }, [selectedChapter]);

  const toggleStepDetail = (step: StudyContentMode) => {
    setExpandedStepDetails((prev) => ({ ...prev, [step]: !prev[step] }));
  };

  const enabledModes = useMemo(
    () => getEnabledModes(activeWorkspace.settings),
    [activeWorkspace.settings]
  );
  const cardsEnabled = enabledModes.includes('cards');
  const mcqEnabled = enabledModes.includes('mcq');
  const frqEnabled = enabledModes.includes('frq');

  const stats = useMemo(() => computeAggregateStats(activeWorkspace), [activeWorkspace]);
  const topicRows = useMemo(() => computeTopicStats(activeWorkspace), [activeWorkspace]);
  const effectiveConfig = useMemo(
    () => resolveEffectiveConfig(activeWorkspace.settings),
    [activeWorkspace.settings]
  );
  const dailyGoal = useMemo(() => computeExamDailyGoal(activeWorkspace), [activeWorkspace]);

  const totalQ = activeWorkspace.questions.length;
  const frqPrompts = activeWorkspace.frqPrompts || [];
  const hasAnyContent =
    (mcqEnabled && totalQ > 0) ||
    (cardsEnabled && activeWorkspace.cards.length > 0) ||
    (frqEnabled && frqPrompts.length > 0);

  // Build unified chapter bundles in canonical sequence: cards, mcq, frq
  const chapterBundles = useMemo<ChapterBundle[]>(() => {
    const names = new Set<string>();
    if (cardsEnabled) {
      for (const c of activeWorkspace.cards) names.add(c.chapter || 'Unsorted');
    }
    if (mcqEnabled) {
      for (const r of topicRows) names.add(r.chapter || 'Unsorted');
    }
    if (frqEnabled) {
      for (const p of frqPrompts) names.add(p.chapter || 'Unsorted');
    }

    const customOrder = activeWorkspace.settings.chapterOrder || [];
    const orderIndex = new Map<string, number>();
    customOrder.forEach((ch, idx) => {
      if (!orderIndex.has(ch)) orderIndex.set(ch, idx);
    });

    return Array.from(names)
      .sort((a, b) => {
        const ia = orderIndex.get(a);
        const ib = orderIndex.get(b);
        if (ia !== undefined && ib !== undefined) return ia - ib;
        if (ia !== undefined) return -1;
        if (ib !== undefined) return 1;
        return naturalCompare(a, b);
      })
      .map((chapter): ChapterBundle | null => {
        const rows = mcqEnabled
          ? topicRows
              .filter((r) => (r.chapter || 'Unsorted') === chapter)
              .sort((a, b) => naturalCompare(a.topic, b.topic))
          : [];
        const cards = cardsEnabled
          ? activeWorkspace.cards.filter((c) => (c.chapter || 'Unsorted') === chapter)
          : [];
        const frqs = frqEnabled
          ? frqPrompts
              .filter((p) => (p.chapter || 'Unsorted') === chapter)
              .sort((a, b) => naturalCompare(a.topic, b.topic))
          : [];

        const cardsDone = cards.filter((c) => Boolean(c.reviewedAt)).length;
        const cardsTotal = cards.length;
        const mcqMastered = rows.reduce((n, r) => n + r.mastered, 0);
        const mcqLearning = rows.reduce((n, r) => n + r.learning + r.consolidating, 0);
        const mcqDue = rows.reduce((n, r) => n + r.due, 0);
        const mcqTotal = rows.reduce((n, r) => n + r.total, 0);
        const frqAttempted = frqs.filter((p) => p.attempts.length > 0).length;
        const frqFullCredit = frqs.filter((p) => {
          const latest = p.attempts[p.attempts.length - 1];
          return Boolean(latest && latest.earnedWeight >= latest.totalWeight);
        }).length;
        const frqTotal = frqs.length;

        const availableSteps: StudyContentMode[] = [];
        if (cardsEnabled && cardsTotal > 0) availableSteps.push('cards');
        if (mcqEnabled && mcqTotal > 0) availableSteps.push('mcq');
        if (frqEnabled && frqTotal > 0) availableSteps.push('frq');

        const completedSteps = new Set<StudyContentMode>();
        if (cardsTotal > 0 && cardsDone >= cardsTotal) completedSteps.add('cards');
        if (mcqTotal > 0 && mcqMastered >= mcqTotal) completedSteps.add('mcq');
        if (frqTotal > 0 && frqAttempted >= frqTotal) completedSteps.add('frq');

        const nextStep: StudyContentMode | null =
          availableSteps.find((s) => !completedSteps.has(s)) ||
          availableSteps[0] ||
          null;

        const totalUnits = cardsTotal + mcqTotal + frqTotal;
        const doneUnits = cardsDone + mcqMastered + frqAttempted;
        const progressPct = totalUnits > 0 ? Math.round((doneUnits / totalUnits) * 100) : 0;

        return {
          chapter,
          topicRows: rows,
          cards,
          frqs,
          cardsDone,
          cardsTotal,
          mcqMastered,
          mcqLearning,
          mcqDue,
          mcqTotal,
          frqAttempted,
          frqFullCredit,
          frqTotal,
          availableSteps,
          completedSteps,
          nextStep,
          totalUnits,
          doneUnits,
          progressPct,
          importance: getScopeImportance(activeWorkspace.topicMeta, chapter),
        };
      })
      .filter((x): x is ChapterBundle => x !== null);
  }, [
    activeWorkspace.cards,
    activeWorkspace.settings.chapterOrder,
    activeWorkspace.topicMeta,
    cardsEnabled,
    frqEnabled,
    frqPrompts,
    mcqEnabled,
    topicRows,
  ]);

  const filteredSheetChapters = useMemo(() => {
    const q = sheetQuery.trim().toLowerCase();
    if (!q) return chapterBundles;
    return chapterBundles.filter((b) => {
      const hay = [
        b.chapter,
        ...b.topicRows.map((r) => r.topic),
        ...b.cards.map((c) => `${c.topic} ${c.point}`),
        ...b.frqs.map((f) => `${f.topic} ${f.prompt}`),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [chapterBundles, sheetQuery]);

  const selectedBundle = useMemo(
    () => (selectedChapter ? chapterBundles.find((b) => b.chapter === selectedChapter) || null : null),
    [selectedChapter, chapterBundles]
  );

  // Pick next recommended chapter bundle for hero CTA
  const recommendedBundle = useMemo(() => {
    const active = chapterBundles.filter((b) => b.importance !== 'skip' && b.availableSteps.length > 0);
    if (!active.length) return null;
    const dueFirst = active
      .filter((b) => b.mcqDue > 0)
      .sort((a, b) => importanceRank(a.importance) - importanceRank(b.importance) || b.mcqDue - a.mcqDue);
    if (dueFirst.length) return dueFirst[0];
    const incomplete = active
      .filter((b) => b.doneUnits < b.totalUnits)
      .sort((a, b) => importanceRank(a.importance) - importanceRank(b.importance) || naturalCompare(a.chapter, b.chapter));
    if (incomplete.length) return incomplete[0];
    return active[0];
  }, [chapterBundles]);

  // Auto-open the suggested chapter on mount / workspace change
  useEffect(() => {
    if (autoSelectedWsRef.current === activeWorkspace.id) return;
    if (chapterBundles.length === 0) return;
    autoSelectedWsRef.current = activeWorkspace.id;
    didInitialScrollRef.current = false;
    setSelectedChapter(recommendedBundle?.chapter || chapterBundles[0]?.chapter || null);
  }, [activeWorkspace.id, chapterBundles, recommendedBundle]);

  // Horizontally scroll only the chapter deck shelf to bring the active chapter into view
  useEffect(() => {
    if (!selectedChapter) return;
    const row = chaptersRowRef.current;
    const card = chapterCardRefs.current.get(selectedChapter);
    if (!row || !card) return;
    const raf = window.requestAnimationFrame(() => {
      const rowRect = row.getBoundingClientRect();
      const cardRect = card.getBoundingClientRect();
      const delta = cardRect.left + cardRect.width / 2 - (rowRect.left + rowRect.width / 2);
      if (Math.abs(delta) > 6) {
        row.scrollBy({
          left: delta,
          behavior: didInitialScrollRef.current ? 'smooth' : 'auto',
        });
      }
      didInitialScrollRef.current = true;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [selectedChapter]);

  // Mobile smooth snap between Top Showcase and Chapters screen + dial fade behind opaque sheet
  useEffect(() => {
    const snapTo = (targetY: number) => {
      autoSnappingRef.current = true;
      window.scrollTo({ top: targetY, behavior: 'smooth' });
      window.setTimeout(() => {
        autoSnappingRef.current = false;
        gestureStartYRef.current = window.scrollY;
      }, 450);
    };

    const evaluateSnap = () => {
      if (window.innerWidth >= 1024 || searchSheetOpen || discardConfirmOpen) return;
      if (touchActiveRef.current || autoSnappingRef.current) return;
      const sec = chaptersSectionRef.current;
      if (!sec) return;
      const snapTop = Math.max(0, sec.getBoundingClientRect().top + window.scrollY);
      if (snapTop <= 24) return;
      const y = window.scrollY;
      if (y > 4 && y < snapTop - 4) {
        const goingDown = y >= gestureStartYRef.current;
        const threshold = goingDown ? snapTop * 0.25 : snapTop * 0.72;
        snapTo(y >= threshold ? snapTop : 0);
      } else {
        gestureStartYRef.current = y;
      }
    };

    const onScroll = () => {
      if (window.innerWidth >= 1024) {
        if (heroInnerRef.current) heroInnerRef.current.style.opacity = '';
        return;
      }
      const sec = chaptersSectionRef.current;
      const hero = heroInnerRef.current;
      const y = window.scrollY;
      if (sec && hero) {
        const snapTop = Math.max(1, sec.getBoundingClientRect().top + y);
        const fade = Math.min(1, y / (snapTop * 0.65));
        hero.style.opacity = String(Math.max(0, 1 - fade));
      }
      if (snapTimerRef.current !== null) window.clearTimeout(snapTimerRef.current);
      snapTimerRef.current = window.setTimeout(evaluateSnap, 110);
    };

    const onTouchStart = () => {
      touchActiveRef.current = true;
      gestureStartYRef.current = window.scrollY;
      if (snapTimerRef.current !== null) {
        window.clearTimeout(snapTimerRef.current);
        snapTimerRef.current = null;
      }
    };

    const onTouchEnd = () => {
      touchActiveRef.current = false;
      if (snapTimerRef.current !== null) window.clearTimeout(snapTimerRef.current);
      snapTimerRef.current = window.setTimeout(evaluateSnap, 90);
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchend', onTouchEnd);
      if (snapTimerRef.current !== null) window.clearTimeout(snapTimerRef.current);
    };
  }, [searchSheetOpen, discardConfirmOpen]);

  const launchChapterStep = (bundle: ChapterBundle, step: StudyContentMode) => {
    writeChapterFlow({
      chapter: bundle.chapter,
      steps: bundle.availableSteps,
      currentStep: step,
    });

    if (step === 'cards') {
      try {
        window.sessionStorage.setItem(
          'osmosis:cardsLaunch',
          JSON.stringify({ chapters: [bundle.chapter], count: 'all', unlearnedOnly: false })
        );
      } catch {
        // ignore storage errors
      }
      setView('flashcards');
      return;
    }

    if (step === 'mcq') {
      startRun({
        mode: 'targeted',
        count: 'all',
        chapters: [bundle.chapter],
        prioritizeUnmastered: true,
        label: bundle.chapter,
      });
      return;
    }

    try {
      window.sessionStorage.setItem(
        'osmosis:frqLaunch',
        JSON.stringify({ chapters: [bundle.chapter], count: 'all' })
      );
    } catch {
      // ignore storage errors
    }
    setView('frq');
  };

  const launchFrqPrompt = (bundle: ChapterBundle, promptId: string) => {
    writeChapterFlow({
      chapter: bundle.chapter,
      steps: bundle.availableSteps,
      currentStep: 'frq',
    });
    try {
      window.sessionStorage.setItem('osmosis:frqPromptId', promptId);
    } catch {
      // ignore storage errors
    }
    setView('frq');
  };

  const handleStartDefaultPath = () => {
    if (!hasAnyContent) {
      setView('library');
      return;
    }
    const target =
      (selectedBundle && selectedBundle.nextStep ? selectedBundle : null) ||
      (recommendedBundle && recommendedBundle.nextStep ? recommendedBundle : null);
    if (target && target.nextStep) {
      launchChapterStep(target, target.nextStep);
      return;
    }
    openRunSetup();
  };

  const dockActionRef = useRef<() => void>(() => {});
  dockActionRef.current = () => {
    if (activeWorkspace.activeDraft) {
      resumeDraft();
      return;
    }
    handleStartDefaultPath();
  };

  useEffect(() => {
    const onDockAction = (e: Event) => {
      const detail = (e as CustomEvent<{ view?: string }>).detail;
      if (detail?.view === 'dashboard') {
        dockActionRef.current();
      }
    };
    window.addEventListener(DOCK_ACTION_EVENT, onDockAction);
    return () => window.removeEventListener(DOCK_ACTION_EVENT, onDockAction);
  }, []);

  const activeCount = stats.stageCounts.learning + stats.stageCounts.consolidating;
  const dueCount = stats.stageCounts.due;
  const masteredCount = stats.stageCounts.mastered;
  const unseenCount = stats.stageCounts.unseen;
  const masteredPct = totalQ > 0 ? Math.round((masteredCount / totalQ) * 100) : 0;

  const masterySegments = useMemo(
    () => [
      {
        key: 'mastered',
        value: masteredCount,
        colorVar: 'var(--state-mastered)',
        textColorVar: 'var(--on-state-mastered)',
        title: `${masteredCount} mastered`,
      },
      {
        key: 'active',
        value: activeCount,
        colorVar: 'var(--state-learning)',
        textColorVar: 'var(--on-state-learning)',
        title: `${activeCount} learning`,
      },
      {
        key: 'due',
        value: dueCount,
        colorVar: 'var(--state-due)',
        textColorVar: 'var(--on-state-due)',
        title: dueCount > 0 ? `${dueCount} weak — tap to review` : '0 weak',
        onClick:
          dueCount > 0
            ? () =>
                startRun({
                  mode: 'targeted',
                  count: 'all',
                  prioritizeUnmastered: true,
                  label: 'Weak review',
                })
            : undefined,
      },
    ],
    [masteredCount, activeCount, dueCount, startRun]
  );

  const reviewWeak = () => {
    if (dueCount <= 0) return;
    startRun({
      mode: 'targeted',
      count: 'all',
      prioritizeUnmastered: true,
      label: 'Weak review',
    });
  };

  const showExamGoal = Boolean(dailyGoal && !dailyGoal.pastExam && totalQ > 0);
  const showMasteryBand = mcqEnabled && totalQ > 0;
  const activeDraft = activeWorkspace.activeDraft;

  const readinessHeadline = !hasAnyContent
    ? 'Add study material to begin'
    : mcqEnabled && dueCount > 0
    ? `${dueCount} ${dueCount === 1 ? 'question needs' : 'questions need'} review`
    : recommendedBundle && recommendedBundle.doneUnits < recommendedBundle.totalUnits
    ? `Continue ${recommendedBundle.chapter}`
    : 'All caught up';

  const nextStepHint =
    recommendedBundle && recommendedBundle.nextStep
      ? `${STUDY_MODE_META[recommendedBundle.nextStep].label} in ${recommendedBundle.chapter}`
      : null;

  const readinessSubline = !hasAnyContent
    ? 'Import questions, cards, or free-response prompts in Question Bank.'
    : [nextStepHint, stats.skippedCount > 0 ? `${stats.skippedCount} hidden` : null]
        .filter(Boolean)
        .join(' · ');

  const streakActive = stats.streak.current > 0;
  const remainingToday = dailyGoal ? Math.max(0, dailyGoal.dailyTarget - dailyGoal.doneToday) : 0;

  // Fallback overall progress when MCQ is disabled (e.g. Cards / FRQ-only workspace)
  const totalUnitDone = chapterBundles.reduce((s, b) => s + b.doneUnits, 0);
  const totalUnitAll = chapterBundles.reduce((s, b) => s + b.totalUnits, 0);
  const overallUnitPct = totalUnitAll > 0 ? Math.round((totalUnitDone / totalUnitAll) * 100) : 0;

  const arcOuterTotal = showMasteryBand ? totalQ : Math.max(1, totalUnitAll);
  const arcOuterSegments = showMasteryBand
    ? masterySegments
    : [{ key: 'done', value: totalUnitDone, colorVar: 'var(--state-mastered)' }];
  const arcCenterValue = showMasteryBand ? `${masteredPct}%` : `${overallUnitPct}%`;
  const arcCenterLabel = showMasteryBand ? 'mastered' : 'complete';

  const arcInnerProgress =
    showExamGoal && dailyGoal
      ? {
          value:
            dailyGoal.dailyTarget > 0
              ? Math.min(dailyGoal.dailyTarget, dailyGoal.doneToday)
              : 1,
          total: Math.max(1, dailyGoal.dailyTarget),
          colorVar: remainingToday === 0 ? 'var(--state-mastered)' : 'var(--accent)',
          textColorVar: remainingToday === 0 ? 'var(--on-state-mastered)' : 'var(--on-accent)',
          label:
            dailyGoal.dailyTarget > 0
              ? `${dailyGoal.doneToday}/${dailyGoal.dailyTarget}`
              : 'Done',
        }
      : null;

  const streakDays = stats.streak.current;
  const streakTarget =
    streakDays < 7
      ? 7
      : streakDays < 14
      ? 14
      : streakDays < 30
      ? 30
      : Math.ceil((streakDays + 1) / 30) * 30;

  return (
    <div className="animate-osmosis-in mx-auto max-w-[1220px] px-4 pt-2 pb-0 sm:px-6 lg:space-y-6 lg:p-8">
      {/* Top Layer: Distinct recessed surface showcase on mobile (fades behind opaque Chapters screen); frosted 2-column hero on desktop */}
      <section className="raycast-hero-desktop sticky top-0 z-0 -mx-4 -mt-[calc(0.5rem+env(safe-area-inset-top))] bg-[var(--bg-surface)] px-4 pt-[calc(0.85rem+env(safe-area-inset-top))] pb-6 sm:-mx-6 sm:px-6 lg:static lg:mx-0 lg:mt-0 lg:bg-transparent lg:p-0">
        <div
          ref={heroInnerRef}
          className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.35fr)_minmax(244px,0.68fr)] lg:items-center lg:gap-6 lg:p-6"
        >
          {/* Multi-layer Concentric Arc + Minimal Flat Status Lines */}
          <div className="flex flex-col items-center text-center">
            {/* Desktop context bar */}
            <div className="mb-2 hidden w-full items-center justify-between gap-2 lg:flex">
              <div className="inline-flex min-w-0 items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
                <span className="truncate font-medium">{activeWorkspace.name}</span>
                <span aria-hidden="true" className="opacity-45">·</span>
                <span className="shrink-0 text-[var(--text-muted)]">{effectiveConfig.label}</span>
              </div>
              {showExamGoal && dailyGoal && (
                <span className="font-mono text-[11.5px] tabular-nums text-[var(--text-secondary)]">
                  {dailyGoal.daysToExam}d to exam
                </span>
              )}
            </div>

            {/* Wide Concentric Multi-Arc Gauge with inline numbers inside colored bands */}
            <MultiArcProgress
              size={248}
              outerStroke={22}
              innerStroke={17}
              streakStroke={15}
              outerTotal={arcOuterTotal}
              outerSegments={arcOuterSegments}
              innerProgress={arcInnerProgress}
              streakProgress={{
                current: streakDays,
                target: streakTarget,
                colorVar: 'var(--state-learning)',
                textColorVar: 'var(--on-state-learning)',
                onClick: openCalendarModal,
              }}
              centerValue={arcCenterValue}
              centerLabel={arcCenterLabel}
              ariaLabel={`Overall progress ${arcCenterValue} ${arcCenterLabel}, ${streakDays} day streak`}
            />

            {/* Clean under-arc headline & pill-free flat legend/metrics */}
            <div className="mt-1 space-y-2 w-full max-w-lg">
              <div className="space-y-0.5">
                <h2 className="font-display text-lg font-semibold tracking-[-0.025em] text-[var(--text-primary)] sm:text-2xl">
                  {activeDraft ? `Paused: ${activeDraft.label}` : readinessHeadline}
                </h2>
                <p className="text-xs leading-snug text-[var(--text-secondary)] tabular-nums sm:text-[13px]">
                  {activeDraft
                    ? `${activeDraft.results.length} of ${activeDraft.items.length} answered · ${formatDuration(activeDraft.activeDurationMs)} active`
                    : showExamGoal && dailyGoal
                    ? dailyGoal.inBufferWeek
                      ? 'Final review week — focus on weak spots.'
                      : remainingToday > 0
                      ? `Do ${remainingToday} more question${remainingToday === 1 ? '' : 's'} today to stay on track.`
                      : "Daily goal complete — you're on track."
                    : readinessSubline}
                </p>
              </div>

              {/* Compact Pill-Free Legend & Metrics */}
              {showMasteryBand && (
                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-muted)] tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-[var(--state-mastered)]" />
                    Mastered
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-[var(--state-learning)]" />
                    Learning
                  </span>
                  {dueCount > 0 ? (
                    <button
                      type="button"
                      onClick={reviewWeak}
                      className="inline-flex items-center gap-1 font-medium text-[var(--state-due)] hover:underline"
                    >
                      <span className="h-2 w-2 rounded-full bg-[var(--state-due)]" />
                      {dueCount} weak
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1">
                      <span className="h-2 w-2 rounded-full bg-[var(--state-due)]" />
                      Weak
                    </span>
                  )}
                  {unseenCount > 0 && <span>{unseenCount} new</span>}
                  <button
                    type="button"
                    onClick={() => setView('statistics')}
                    className="hover:text-[var(--text-primary)] hover:underline"
                  >
                    {stats.accuracyPct}% acc
                    {stats.leechCount > 0 && (
                      <span className="ml-1 inline-flex items-center gap-0.5 text-[var(--state-due)]">
                        <AlertTriangle className="h-2.5 w-2.5" />
                        {stats.leechCount}
                      </span>
                    )}
                  </button>
                  {showExamGoal && dailyGoal && (
                    <button
                      type="button"
                      onClick={openCalendarModal}
                      className="hover:text-[var(--text-primary)] hover:underline lg:hidden"
                    >
                      {dailyGoal.daysToExam}d left
                    </button>
                  )}
                </div>
              )}

              {/* Start / Resume CTA — Desktop only (phone/tablet dock orb handles Start) */}
              <div className="hidden xl:flex flex-wrap items-center justify-center gap-2 pt-1">
                {activeDraft ? (
                  <>
                    <button
                      type="button"
                      data-tour="start-review"
                      onClick={resumeDraft}
                      className="btn-primary inline-flex items-center justify-center gap-2 rounded-full px-7 py-2.5 text-sm font-semibold whitespace-nowrap"
                    >
                      <ArrowRight className="h-4 w-4" />
                      Resume session
                    </button>
                    <button
                      type="button"
                      onClick={() => setDiscardConfirmOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text-primary)] whitespace-nowrap"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Discard
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    data-tour="start-review"
                    onClick={handleStartDefaultPath}
                    className="btn-primary inline-flex items-center justify-center gap-2 rounded-full px-8 py-2.5 text-sm font-semibold whitespace-nowrap"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    {!hasAnyContent
                      ? 'Add material'
                      : recommendedBundle?.nextStep
                      ? `Start ${STUDY_MODE_META[recommendedBundle.nextStep].shortLabel}`
                      : 'Start lesson'}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Compact Desktop Calendar (browsable to exam date) */}
          <div className="hidden lg:block rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-canvas)]/28 p-3.5 backdrop-blur-md">
            <CalendarWidget
              sessions={activeWorkspace.sessions}
              examDate={activeWorkspace.settings.targetExamDate || activeWorkspace.settings.examDate || null}
              compact
            />
          </div>
        </div>
      </section>

      {/* Integrated opaque canvas Chapters screen on mobile; un-nested chapters row + dropdown progression tree on desktop */}
      <section
        ref={chaptersSectionRef}
        className="liquid-home-sheet relative z-10 -mx-4 min-h-[100dvh] px-4 pt-4 pb-12 space-y-4 sm:-mx-6 sm:px-6 lg:static lg:mx-0 lg:min-h-0 lg:p-0"
      >
        <div className="flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => {
              setSheetQuery('');
              setSearchSheetOpen(true);
            }}
            aria-label="Search chapters"
            className="inline-flex items-center gap-1.5 py-0.5 text-left font-display text-lg font-semibold tracking-[-0.02em] text-[var(--text-primary)] transition-colors hover:text-[var(--accent-text)]"
          >
            <span>Chapters</span>
            <Search className="h-3.5 w-3.5 text-[var(--text-muted)]" />
          </button>

          {mcqEnabled && (
            <button
              type="button"
              onClick={() =>
                openRunSetup({
                  sessionType: 'mcq',
                  chapters: selectedBundle ? [selectedBundle.chapter] : undefined,
                  label: selectedBundle?.chapter,
                })
              }
              className="inline-flex items-center py-0.5 text-[13px] font-medium text-[var(--accent-text)] hover:underline whitespace-nowrap shrink-0"
            >
              Custom session
            </button>
          )}
        </div>

        {chapterBundles.length === 0 ? (
          <div className="glass-panel rounded-2xl p-10 text-center space-y-3 text-sm text-[var(--text-muted)]">
            <p>No chapters in this workspace yet.</p>
            <button
              type="button"
              onClick={() => setView('library')}
              className="btn-glass rounded-full px-4 py-2 text-xs font-medium text-[var(--text-primary)]"
            >
              Open Question Bank
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Single-row horizontal scrolling decks in open whitespace */}
            <div
              ref={chaptersRowRef}
              className="-mx-4 flex flex-nowrap gap-4 overflow-x-auto px-4 pb-2 pt-1 snap-x snap-mandatory [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:-mx-6 sm:px-6 lg:mx-0 lg:px-0"
            >
              {chapterBundles.map((bundle) => {
                const completedCount = bundle.availableSteps.filter((s) =>
                  bundle.completedSteps.has(s)
                ).length;
                const totalSteps = bundle.availableSteps.length;
                const metaLine =
                  totalSteps === 0
                    ? 'Empty'
                    : completedCount >= totalSteps
                    ? 'All steps done'
                    : completedCount > 0
                    ? `${completedCount} of ${totalSteps} steps done`
                    : `${totalSteps} step${totalSteps === 1 ? '' : 's'}`;

                const footerParts: string[] = [];
                if (bundle.cardsTotal > 0) footerParts.push(`${bundle.cardsDone}/${bundle.cardsTotal} cards`);
                if (bundle.mcqTotal > 0) footerParts.push(`${bundle.mcqMastered}/${bundle.mcqTotal} MCQ`);
                if (bundle.frqTotal > 0) footerParts.push(`${bundle.frqAttempted}/${bundle.frqTotal} FRQ`);

                const isSelected = selectedChapter === bundle.chapter;

                return (
                  <div
                    key={bundle.chapter}
                    ref={(el) => {
                      if (el) chapterCardRefs.current.set(bundle.chapter, el);
                      else chapterCardRefs.current.delete(bundle.chapter);
                    }}
                    className="!w-[202px] sm:!w-[222px] shrink-0 snap-start"
                  >
                    <ChapterDeckCard
                      title={bundle.chapter}
                      stackCount={Math.max(1, bundle.totalUnits)}
                      total={Math.max(1, bundle.totalUnits)}
                      segments={[
                        {
                          key: 'done',
                          value: bundle.cardsDone + bundle.mcqMastered + bundle.frqFullCredit,
                          colorVar: 'var(--state-mastered)',
                        },
                        {
                          key: 'active',
                          value: bundle.mcqLearning + Math.max(0, bundle.frqAttempted - bundle.frqFullCredit),
                          colorVar: 'var(--state-learning)',
                        },
                        {
                          key: 'due',
                          value: bundle.mcqDue,
                          colorVar: 'var(--state-due)',
                        },
                      ]}
                      percent={bundle.progressPct}
                      ringLabel="done"
                      metaLine={metaLine}
                      footerText={footerParts.length > 0 ? footerParts.join(' · ') : 'No items yet'}
                      dimmed={bundle.importance === 'skip'}
                      selected={isSelected}
                      onClick={() =>
                        setSelectedChapter((cur) => (cur === bundle.chapter ? null : bundle.chapter))
                      }
                      onEditChapter={() => {
                        const idx = chapterBundles.findIndex((b) => b.chapter === bundle.chapter);
                        setEditingChapter(bundle.chapter);
                        setEditChapterName(bundle.chapter);
                        setEditChapterPos(idx >= 0 ? idx + 1 : 1);
                      }}
                    />
                  </div>
                );
              })}
            </div>

            {/* Dropdown Progression Tree below the horizontal row */}
            {selectedBundle && (
              <div className="glass-panel animate-osmosis-in rounded-2xl p-5 sm:p-6 space-y-6">
                {/* Expanded Chapter Header */}
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--glass-line)] pb-5">
                  <div className="min-w-0 space-y-1">
                    <div className="text-[11px] font-medium text-[var(--text-muted)]">
                      Chapter path
                    </div>
                    <h4 className="font-display text-xl font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                      {selectedBundle.chapter}
                    </h4>
                    <p className="text-xs text-[var(--text-muted)] tabular-nums">
                      {selectedBundle.progressPct}% complete
                      {selectedBundle.cardsTotal > 0 ? ` · ${selectedBundle.cardsDone}/${selectedBundle.cardsTotal} cards` : ''}
                      {selectedBundle.mcqTotal > 0 ? ` · ${selectedBundle.mcqMastered}/${selectedBundle.mcqTotal} MCQ` : ''}
                      {selectedBundle.frqTotal > 0 ? ` · ${selectedBundle.frqAttempted}/${selectedBundle.frqTotal} FRQ` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const idx = chapterBundles.findIndex((b) => b.chapter === selectedBundle.chapter);
                        setEditingChapter(selectedBundle.chapter);
                        setEditChapterName(selectedBundle.chapter);
                        setEditChapterPos(idx >= 0 ? idx + 1 : 1);
                      }}
                      className="btn-glass inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Rename / Reorder
                    </button>
                    <LiquidSegmented<ScopeImportance>
                      ariaLabel={`Priority for ${selectedBundle.chapter}`}
                      size="xs"
                      tone={
                        selectedBundle.importance === 'skip'
                          ? 'neutral'
                          : selectedBundle.importance === 'glue'
                          ? 'learning'
                          : 'accent'
                      }
                      value={selectedBundle.importance}
                      onChange={(imp) => setScopeImportance('chapter', selectedBundle.chapter, imp)}
                      options={(['core', 'glue', 'skip'] as ScopeImportance[]).map((imp) => ({
                        value: imp,
                        label: SCOPE_IMPORTANCE_LABELS[imp],
                      }))}
                    />
                    {selectedBundle.nextStep && (
                      <button
                        type="button"
                        onClick={() => launchChapterStep(selectedBundle, selectedBundle.nextStep!)}
                        className="btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        {selectedBundle.doneUnits === 0
                          ? 'Start'
                          : selectedBundle.doneUnits >= selectedBundle.totalUnits
                          ? 'Review'
                          : 'Continue'}
                      </button>
                    )}
                  </div>
                </div>

            {/* Linear Vertical Tree Path */}
            {selectedBundle.availableSteps.length > 0 && (
              <div className="mx-auto max-w-3xl py-1" role="list" aria-label={`Study path for ${selectedBundle.chapter}`}>
                {selectedBundle.availableSteps.map((step, idx) => {
                  const isLast = idx === selectedBundle.availableSteps.length - 1;
                  const done = selectedBundle.completedSteps.has(step);
                  const isNext = selectedBundle.nextStep === step && !done;

                  const stepDone =
                    step === 'cards'
                      ? selectedBundle.cardsDone
                      : step === 'mcq'
                      ? selectedBundle.mcqMastered
                      : selectedBundle.frqAttempted;
                  const stepTotal =
                    step === 'cards'
                      ? selectedBundle.cardsTotal
                      : step === 'mcq'
                      ? selectedBundle.mcqTotal
                      : selectedBundle.frqTotal;
                  const stepPct = stepTotal > 0 ? Math.round((stepDone / stepTotal) * 100) : 0;

                  const detailText =
                    step === 'cards'
                      ? `${selectedBundle.cardsDone} / ${selectedBundle.cardsTotal} reviewed`
                      : step === 'mcq'
                      ? [
                          `${selectedBundle.mcqMastered}/${selectedBundle.mcqTotal} mastered`,
                          selectedBundle.mcqLearning > 0 ? `${selectedBundle.mcqLearning} learning` : '',
                          selectedBundle.mcqDue > 0 ? `${selectedBundle.mcqDue} weak` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ')
                      : [
                          `${selectedBundle.frqFullCredit}/${selectedBundle.frqTotal} full credit`,
                          selectedBundle.frqAttempted - selectedBundle.frqFullCredit > 0
                            ? `${selectedBundle.frqAttempted - selectedBundle.frqFullCredit} learning`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ');

                  const hasTopics = step === 'mcq' && selectedBundle.topicRows.length > 0;
                  const hasPrompts = step === 'frq' && selectedBundle.frqs.length > 0;
                  const canExpand = hasTopics || hasPrompts;
                  const isExpanded = Boolean(expandedStepDetails[step]);

                  const actionLabel = done
                    ? 'Review'
                    : stepDone > 0
                    ? 'Continue'
                    : isNext
                    ? 'Start'
                    : 'Practice';

                  return (
                    <div key={step} className="flex items-stretch gap-4" role="listitem">
                      {/* Left Spine Node + Connecting Stem */}
                      <div className="flex w-10 shrink-0 flex-col items-center">
                        <button
                          type="button"
                          onClick={() => launchChapterStep(selectedBundle, step)}
                          aria-label={`${actionLabel} ${STUDY_MODE_META[step].label}`}
                          className={`mt-4 flex h-10 w-10 shrink-0 items-center justify-center rounded-full border font-mono text-sm font-semibold transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-surface)] ${
                            done
                              ? 'border-[var(--state-mastered)] bg-[var(--state-mastered)] text-[#07110C] shadow-[inset_0_1px_0_rgba(255,255,255,0.34),0_2px_6px_rgba(0,0,0,0.32)]'
                              : isNext
                              ? 'border-[var(--accent-border)] bg-[var(--cta-bg)] text-[var(--cta-fg)] shadow-[inset_0_1px_0_rgba(255,255,255,0.38),0_2px_8px_rgba(0,0,0,0.38)]'
                              : 'border-[var(--border-base)] bg-[var(--bg-elevated)]/80 text-[var(--text-secondary)] shadow-[inset_0_1px_0_var(--glass-specular)]'
                          }`}
                        >
                          {done ? <Check className="h-4.5 w-4.5 stroke-[2.5]" /> : idx + 1}
                        </button>
                        {!isLast && (
                          <div
                            aria-hidden="true"
                            className={`my-1.5 w-0.5 flex-1 min-h-6 rounded-full transition-colors ${
                              done ? 'bg-[var(--state-mastered)]' : 'bg-[var(--border-base)]'
                            }`}
                          />
                        )}
                      </div>

                      {/* Right Step Card — uniform frosted rounded style across every level */}
                      <div className={`flex-1 min-w-0 ${isLast ? '' : 'pb-4'}`}>
                        <div
                          className={`rounded-xl border p-4 sm:p-5 backdrop-blur-md transition-colors shadow-[inset_0_1px_0_var(--glass-specular)] ${
                            isNext
                              ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
                              : 'border-[var(--border-base)] bg-[var(--bg-elevated)]/70 hover:border-[var(--border-strong)]'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-display text-[15px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                                  {STUDY_MODE_META[step].label}
                                </span>
                                {done && (
                                  <span className="rounded-full bg-[var(--state-mastered-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--state-mastered)]">
                                    Done
                                  </span>
                                )}
                                {isNext && (
                                  <span className="rounded-full bg-[var(--cta-bg)]/20 px-2 py-0.5 text-[10.5px] font-medium text-[var(--accent-text)]">
                                    Up next
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-[var(--text-muted)] tabular-nums">
                                {detailText}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => launchChapterStep(selectedBundle, step)}
                                className={`${
                                  isNext ? 'btn-primary' : 'btn-glass text-[var(--text-primary)]'
                                } inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold whitespace-nowrap`}
                              >
                                {isNext && <Play className="h-3 w-3 fill-current" />}
                                {actionLabel}
                              </button>
                            </div>
                          </div>

                          {/* Step Multi-State Progress Bar (mastered / learning / weak / unseen) */}
                          {(() => {
                            const masteredSeg =
                              step === 'cards'
                                ? selectedBundle.cardsDone
                                : step === 'mcq'
                                ? selectedBundle.mcqMastered
                                : selectedBundle.frqFullCredit;
                            const learningSeg =
                              step === 'mcq'
                                ? selectedBundle.mcqLearning
                                : step === 'frq'
                                ? Math.max(0, selectedBundle.frqAttempted - selectedBundle.frqFullCredit)
                                : 0;
                            const weakSeg = step === 'mcq' ? selectedBundle.mcqDue : 0;
                            const denom = Math.max(1, stepTotal);
                            const mPct = (masteredSeg / denom) * 100;
                            const lPct = (learningSeg / denom) * 100;
                            const wPct = (weakSeg / denom) * 100;
                            return (
                              <div className="mt-3.5 flex items-center gap-3">
                                <div
                                  className="flex h-2 flex-1 overflow-hidden rounded-full bg-[var(--bg-canvas)]/80"
                                  role="progressbar"
                                  aria-valuenow={stepPct}
                                  aria-valuemin={0}
                                  aria-valuemax={100}
                                  aria-label={`${STUDY_MODE_META[step].label} progress`}
                                >
                                  {mPct > 0 && (
                                    <div
                                      className="h-full bg-[var(--state-mastered)] transition-all duration-200"
                                      style={{ width: `${mPct}%` }}
                                    />
                                  )}
                                  {lPct > 0 && (
                                    <div
                                      className="h-full bg-[var(--state-learning)] transition-all duration-200"
                                      style={{ width: `${lPct}%` }}
                                    />
                                  )}
                                  {wPct > 0 && (
                                    <div
                                      className="h-full bg-[var(--state-due)] transition-all duration-200"
                                      style={{ width: `${wPct}%` }}
                                    />
                                  )}
                                </div>
                                <span className="w-9 text-right font-mono text-[11px] font-medium text-[var(--text-secondary)] tabular-nums">
                                  {stepPct}%
                                </span>
                              </div>
                            );
                          })()}

                          {/* Expandable Topics / Prompts matching the exact same rounded frosted style */}
                          {canExpand && (
                            <div className="mt-3.5 border-t border-[var(--glass-line)] pt-3">
                              <button
                                type="button"
                                onClick={() => toggleStepDetail(step)}
                                aria-expanded={isExpanded}
                                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
                              >
                                {isExpanded ? (
                                  <ChevronUp className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                )}
                                {hasTopics
                                  ? `${isExpanded ? 'Hide' : 'Show'} ${selectedBundle.topicRows.length} topic${selectedBundle.topicRows.length === 1 ? '' : 's'}`
                                  : `${isExpanded ? 'Hide' : 'Show'} ${selectedBundle.frqs.length} prompt${selectedBundle.frqs.length === 1 ? '' : 's'}`}
                              </button>

                              {isExpanded && hasTopics && (
                                <div className="mt-3 space-y-2.5">
                                  {selectedBundle.topicRows.map((row) => {
                                    const pct = row.total > 0 ? Math.round((row.mastered / row.total) * 100) : 0;
                                    const stageParts: string[] = [`${row.mastered}/${row.total} mastered`];
                                    if (row.due > 0) stageParts.push(`${row.due} weak`);
                                    else if (row.consolidating + row.learning > 0) {
                                      stageParts.push(`${row.consolidating + row.learning} learning`);
                                    } else if (row.unseen > 0) {
                                      stageParts.push(`${row.unseen} new`);
                                    }

                                    return (
                                      <div
                                        key={row.key}
                                        className={`rounded-xl border border-[var(--border-base)] bg-[var(--bg-surface)]/80 p-3.5 space-y-2.5 shadow-[inset_0_1px_0_var(--glass-specular)] ${
                                          row.importance === 'skip' ? 'opacity-60' : ''
                                        }`}
                                      >
                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                          <div className="min-w-0 flex-1">
                                            <div className="truncate text-[13.5px] font-medium text-[var(--text-primary)]">
                                              {row.topic}
                                            </div>
                                            <div className="text-[11px] text-[var(--text-muted)] tabular-nums">
                                              {stageParts.join(' · ')}
                                            </div>
                                          </div>
                                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                                            <LiquidSegmented<ScopeImportance>
                                              ariaLabel={`Priority for ${row.topic}`}
                                              size="xs"
                                              tone={
                                                row.importance === 'skip'
                                                  ? 'neutral'
                                                  : row.importance === 'glue'
                                                  ? 'learning'
                                                  : 'accent'
                                              }
                                              value={row.importance}
                                              onChange={(imp) => setScopeImportance('topic', row.key, imp)}
                                              options={(['core', 'glue', 'skip'] as ScopeImportance[]).map((imp) => ({
                                                value: imp,
                                                label: SCOPE_IMPORTANCE_LABELS[imp],
                                              }))}
                                            />
                                            {cardsEnabled && row.leechCount > 0 && (
                                              <button
                                                type="button"
                                                onClick={() => openCardsForTopic(row.chapter, row.topic)}
                                                className="rounded-full px-2.5 py-1 text-[11px] font-medium text-[var(--wrong)] hover:bg-[var(--state-due-soft)] whitespace-nowrap"
                                              >
                                                Cards
                                              </button>
                                            )}
                                            <button
                                              type="button"
                                              onClick={() =>
                                                startRun({
                                                  mode: 'targeted',
                                                  count: 'all',
                                                  chapters: [row.chapter],
                                                  topic: row.topic,
                                                  prioritizeUnmastered: true,
                                                  label: row.topic,
                                                })
                                              }
                                              className="btn-glass rounded-full px-3 py-1 text-[11.5px] font-medium text-[var(--text-primary)] whitespace-nowrap"
                                            >
                                              {row.due > 0 ? 'Review' : 'Practice'}
                                            </button>
                                          </div>
                                        </div>

                                        {(() => {
                                          const denom = Math.max(1, row.total);
                                          const mPct = (row.mastered / denom) * 100;
                                          const lPct = ((row.learning + row.consolidating) / denom) * 100;
                                          const wPct = (row.due / denom) * 100;
                                          return (
                                            <div className="flex items-center gap-2.5">
                                              <div className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-canvas)]/80">
                                                {mPct > 0 && (
                                                  <div
                                                    className="h-full bg-[var(--state-mastered)] transition-all duration-200"
                                                    style={{ width: `${mPct}%` }}
                                                  />
                                                )}
                                                {lPct > 0 && (
                                                  <div
                                                    className="h-full bg-[var(--state-learning)] transition-all duration-200"
                                                    style={{ width: `${lPct}%` }}
                                                  />
                                                )}
                                                {wPct > 0 && (
                                                  <div
                                                    className="h-full bg-[var(--state-due)] transition-all duration-200"
                                                    style={{ width: `${wPct}%` }}
                                                  />
                                                )}
                                              </div>
                                              <span className="w-8 text-right font-mono text-[10.5px] text-[var(--text-muted)] tabular-nums">
                                                {pct}%
                                              </span>
                                            </div>
                                          );
                                        })()}
                                      </div>
                                    );
                                  })}
                                </div>
                              )}

                              {isExpanded && hasPrompts && (
                                <div className="mt-3 space-y-2.5">
                                  {selectedBundle.frqs.map((p) => {
                                    const latest = p.attempts[p.attempts.length - 1];
                                    const isFull = Boolean(latest && latest.earnedWeight >= latest.totalWeight);
                                    const promptPct =
                                      latest && latest.totalWeight > 0
                                        ? Math.round((latest.earnedWeight / latest.totalWeight) * 100)
                                        : 0;
                                    return (
                                      <button
                                        key={p.id}
                                        type="button"
                                        onClick={() => launchFrqPrompt(selectedBundle, p.id)}
                                        className="block w-full rounded-xl border border-[var(--border-base)] bg-[var(--bg-surface)]/80 p-3.5 text-left shadow-[inset_0_1px_0_var(--glass-specular)] transition-colors hover:border-[var(--border-strong)]"
                                      >
                                        <div className="flex items-start justify-between gap-3">
                                          <div className="min-w-0 flex-1 space-y-0.5">
                                            <div className="truncate text-[11px] text-[var(--text-muted)]">{p.topic}</div>
                                            <p className="line-clamp-2 text-[13px] font-medium leading-snug text-[var(--text-primary)]">
                                              {p.prompt}
                                            </p>
                                          </div>
                                          <span
                                            className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-medium tabular-nums ${
                                              isFull
                                                ? 'bg-[var(--state-mastered-soft)] text-[var(--state-mastered)]'
                                                : latest
                                                ? 'bg-[var(--state-learning-soft)] text-[var(--state-learning)]'
                                                : 'bg-[var(--bg-elevated)] text-[var(--text-muted)]'
                                            }`}
                                          >
                                            {latest ? `${latest.earnedWeight}/${latest.totalWeight} pts` : 'New'}
                                          </span>
                                        </div>
                                        <div className="mt-2.5 flex items-center gap-2.5">
                                          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--bg-canvas)]/80">
                                            <div
                                              className={`progress-gloss h-full rounded-full transition-all duration-200 ${
                                                isFull ? 'bg-[var(--state-mastered)]' : 'bg-[var(--state-learning)]'
                                              }`}
                                              style={{ width: `${promptPct}%` }}
                                            />
                                          </div>
                                          <span className="text-[11px] font-medium text-[var(--text-secondary)]">
                                            Practice
                                          </span>
                                        </div>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
              </div>
            )}
          </div>
        )}
      </section>

      <Modal
        open={searchSheetOpen}
        onClose={() => setSearchSheetOpen(false)}
        title="Search chapters"
        size="sm"
      >
        <div className="space-y-3.5">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="search"
              data-autofocus
              value={sheetQuery}
              onChange={(e) => setSheetQuery(e.target.value)}
              placeholder="Search chapter, topic, or term..."
              aria-label="Search chapter, topic, or term"
              className="glass-input w-full py-2.5 pl-9 pr-3 text-sm"
            />
          </label>

          {filteredSheetChapters.length === 0 ? (
            <p className="py-6 text-center text-sm text-[var(--text-muted)]">
              No matching chapters found.
            </p>
          ) : (
            <div className="space-y-1.5">
              {filteredSheetChapters.map((b) => {
                const isSel = selectedChapter === b.chapter;
                return (
                  <button
                    key={b.chapter}
                    type="button"
                    onClick={() => {
                      setSelectedChapter(b.chapter);
                      setSearchSheetOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                      isSel
                        ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
                        : 'border-[var(--glass-line)] bg-[var(--bg-elevated)]/65 hover:border-[var(--border-strong)]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-[var(--text-primary)]">
                        {b.chapter}
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-[var(--text-muted)] tabular-nums">
                        {b.availableSteps.length} step{b.availableSteps.length === 1 ? '' : 's'}
                        {b.mcqTotal > 0 ? ` · ${b.mcqTotal} Q` : ''}
                        {b.cardsTotal > 0 ? ` · ${b.cardsTotal} cards` : ''}
                        {b.frqTotal > 0 ? ` · ${b.frqTotal} FRQ` : ''}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full border border-[var(--glass-line)] bg-[var(--bg-canvas)]/55 px-2.5 py-0.5 font-mono text-[11px] font-medium tabular-nums text-[var(--text-secondary)]">
                      {b.progressPct}%
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </Modal>

      {/* Edit Chapter Modal (long-press or right-click on a chapter card) */}
      <Modal
        open={Boolean(editingChapter)}
        onClose={() => setEditingChapter(null)}
        title="Edit chapter"
        description="Rename this chapter or change its position in your study path."
        size="sm"
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!editingChapter) return;
            const trimmed = editChapterName.trim();
            const currentNames = chapterBundles.map((b) => b.chapter);
            const fromIdx = currentNames.indexOf(editingChapter);
            const targetName = trimmed && trimmed !== editingChapter ? trimmed : editingChapter;
            if (fromIdx >= 0) {
              const clampedPos = Math.max(1, Math.min(currentNames.length, editChapterPos)) - 1;
              const reordered = [...currentNames];
              const [moved] = reordered.splice(fromIdx, 1);
              reordered.splice(clampedPos, 0, moved);
              const mapped = reordered.map((c) => (c === editingChapter ? targetName : c));
              if (targetName !== editingChapter) {
                renameChapter(editingChapter, targetName, { order: mapped });
                setSelectedChapter((cur) => (cur === editingChapter ? targetName : cur));
              } else {
                setChapterOrder(mapped);
              }
            } else if (targetName !== editingChapter) {
              renameChapter(editingChapter, targetName);
              setSelectedChapter((cur) => (cur === editingChapter ? targetName : cur));
            }
            setEditingChapter(null);
          }}
        >
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-[var(--text-secondary)]">Chapter name</span>
            <input
              type="text"
              value={editChapterName}
              onChange={(e) => setEditChapterName(e.target.value)}
              maxLength={120}
              data-autofocus
              className="glass-input w-full rounded-xl px-3.5 py-2.5 text-sm"
              placeholder="Chapter title"
            />
          </label>
          <div className="space-y-1.5">
            <span className="text-xs font-medium text-[var(--text-secondary)]">Order position</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={editChapterPos <= 1}
                onClick={() => setEditChapterPos((p) => Math.max(1, p - 1))}
                className="btn-glass rounded-full px-3.5 py-2 text-xs font-medium disabled:opacity-40"
              >
                Earlier
              </button>
              <select
                value={editChapterPos}
                onChange={(e) => setEditChapterPos(Number(e.target.value))}
                className="glass-input flex-1 rounded-xl px-3 py-2 text-sm text-center font-mono tabular-nums"
              >
                {chapterBundles.map((_, idx) => (
                  <option key={idx + 1} value={idx + 1}>
                    Position {idx + 1} of {chapterBundles.length}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={editChapterPos >= chapterBundles.length}
                onClick={() => setEditChapterPos((p) => Math.min(chapterBundles.length, p + 1))}
                className="btn-glass rounded-full px-3.5 py-2 text-xs font-medium disabled:opacity-40"
              >
                Later
              </button>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setEditingChapter(null)}
              className="btn-glass rounded-full px-4 py-2 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!editChapterName.trim()}
              className="btn-primary rounded-full px-5 py-2 text-xs font-semibold disabled:opacity-40"
            >
              Save changes
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={discardConfirmOpen}
        title="Discard active draft"
        message="This stops the current unfinished run. Questions you already answered will keep their updated review history."
        confirmLabel="Discard draft"
        destructive
        onConfirm={() => {
          discardDraft();
          setDiscardConfirmOpen(false);
        }}
        onCancel={() => setDiscardConfirmOpen(false)}
      />
    </div>
  );
}
