import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  FileText,
  Layers,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useOsmosis } from '../context/OsmosisContext';
import { api } from '../core/storage';
import {
  STUDY_MODE_META,
  getScopeImportance,
  isChapterCompleted,
  readChapterFlow,
  SCOPE_IMPORTANCE_LABELS,
  topicCompositeKey,
  writeChapterFlow,
} from '../core/engine';
import { getShortcutDigit } from '../core/platform';
import type { FrqAttempt, FrqPrompt, FrqRubricClaim } from '../core/types';
import { useToast } from './ui/ToastProvider';
import { ChapterDeckCard } from './ui/ChapterDeckCard';
import { triggerCelebration } from './ui/ConfettiBurst';
import { Modal } from './ui/Modal';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { DOCK_ACTION_EVENT } from './MobileDock';

type FrqViewMode = 'browse' | 'session' | 'done';

interface FrqSessionResult {
  promptId: string;
  earned: number;
  total: number;
  mode: 'ai' | 'self';
}

export function FrqSynthesisView() {
  const {
    activeWorkspace,
    user,
    geminiConfigured,
    openAuthModal,
    recordFrqAttempt,
    upsertFrqPrompt,
    deleteFrqPrompt,
    openCitationViewer,
    setView,
  } = useOsmosis();
  const { pushToast } = useToast();

  const allPrompts = activeWorkspace.frqPrompts || [];
  const activePrompts = useMemo(
    () =>
      allPrompts.filter(
        (p) => getScopeImportance(activeWorkspace.topicMeta, p.chapter, p.topic) !== 'skip'
      ),
    [allPrompts, activeWorkspace.topicMeta]
  );

  const [mode, setMode] = useState<FrqViewMode>('browse');
  const [selectedChapter, setSelectedChapter] = useState<string | null>(null);
  const [sessionLabel, setSessionLabel] = useState('Free Response');
  const [sessionIds, setSessionIds] = useState<string[]>([]);
  const [cursor, setCursor] = useState(0);
  const [sessionResults, setSessionResults] = useState<FrqSessionResult[]>([]);

  // Active card state
  const [answerText, setAnswerText] = useState('');
  const [selfGradeOpen, setSelfGradeOpen] = useState(false);
  const [checkedClaims, setCheckedClaims] = useState<Record<string, boolean>>({});
  const [showSample, setShowSample] = useState(false);
  const [lastResult, setLastResult] = useState<FrqAttempt | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiCostCredits, setAiCostCredits] = useState(0.25);
  const [balanceCredits, setBalanceCredits] = useState<number | null>(null);

  // In-place pop-up modals (never leave tab)
  const [askAiOpen, setAskAiOpen] = useState(false);
  const [relevantCardsOpen, setRelevantCardsOpen] = useState(false);
  const [relevantCardIdx, setRelevantCardIdx] = useState(0);

  // Edit / delete
  const [editorOpen, setEditorOpen] = useState(false);
  const [draftPrompt, setDraftPrompt] = useState<FrqPrompt | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FrqPrompt | null>(null);

  const openFrqBank = () => {
    try {
      window.sessionStorage.setItem('osmosis:libraryTab', 'frq');
    } catch {
      // ignore storage errors
    }
    setView('library');
  };

  const promptsById = useMemo(
    () => new Map(allPrompts.map((p) => [p.id, p])),
    [allPrompts]
  );

  const chapters = useMemo(() => {
    const source = activePrompts.length > 0 ? activePrompts : allPrompts;
    const map = new Map<string, FrqPrompt[]>();
    for (const p of source) {
      const ch = p.chapter || 'Unsorted';
      if (!map.has(ch)) map.set(ch, []);
      map.get(ch)!.push(p);
    }
    return Array.from(map.entries())
      .map(([chapter, items]) => {
        const sortedItems = [...items].sort((a, b) =>
          a.topic.localeCompare(b.topic, undefined, { numeric: true, sensitivity: 'base' })
        );
        const attempted = sortedItems.filter((p) => p.attempts.length > 0).length;
        const fullCredit = sortedItems.filter((p) => {
          const latest = p.attempts[p.attempts.length - 1];
          return Boolean(latest && latest.earnedWeight >= latest.totalWeight);
        }).length;
        const partial = Math.max(0, attempted - fullCredit);
        const topicCount = new Set(sortedItems.map((p) => p.topic || 'General')).size;
        return {
          chapter,
          items: sortedItems,
          attempted,
          fullCredit,
          partial,
          topicCount,
        };
      })
      .sort((a, b) => a.chapter.localeCompare(b.chapter, undefined, { numeric: true, sensitivity: 'base' }));
  }, [activePrompts, allPrompts]);

  const startSession = useCallback((prompts: FrqPrompt[], label: string, startIndex = 0) => {
    if (!prompts.length) return;
    setSessionIds(prompts.map((p) => p.id));
    setSessionLabel(label);
    setCursor(Math.max(0, Math.min(startIndex, prompts.length - 1)));
    setSessionResults([]);
    setMode('session');
  }, []);

  // Support launching from Question Bank (single prompt) or unified RunSetupModal / Overview
  useEffect(() => {
    try {
      const launchRaw = window.sessionStorage.getItem('osmosis:frqLaunch');
      if (launchRaw) {
        window.sessionStorage.removeItem('osmosis:frqLaunch');
        const cfg = JSON.parse(launchRaw) as {
          chapters?: string[];
          topic?: string;
          count?: number | 'all';
        };
        let pool = activePrompts.length > 0 ? [...activePrompts] : [...allPrompts];
        if (cfg.chapters && cfg.chapters.length > 0) {
          const chSet = new Set(cfg.chapters);
          pool = pool.filter((p) => chSet.has(p.chapter || 'Unsorted'));
        }
        if (cfg.topic) {
          pool = pool.filter((p) => (p.topic || 'General') === cfg.topic);
        }
        if (typeof cfg.count === 'number' && cfg.count > 0) {
          pool = pool.slice(0, cfg.count);
        }
        const label =
          cfg.topic || (cfg.chapters?.length === 1 ? cfg.chapters[0] : 'Free Response');
        if (pool.length > 0) {
          startSession(pool, label, 0);
        }
        return;
      }

      const pendingId = window.sessionStorage.getItem('osmosis:frqPromptId');
      if (pendingId) {
        window.sessionStorage.removeItem('osmosis:frqPromptId');
        const target = allPrompts.find((p) => p.id === pendingId);
        if (target) {
          startSession([target], target.chapter || 'Free Response', 0);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [activePrompts, allPrompts, startSession]);

  const currentPrompt = sessionIds[cursor] ? promptsById.get(sessionIds[cursor]) || null : null;

  const matchingCards = useMemo(() => {
    if (!currentPrompt) return [];
    const key = topicCompositeKey(currentPrompt.chapter, currentPrompt.topic);
    return activeWorkspace.cards.filter((c) => topicCompositeKey(c.chapter, c.topic) === key);
  }, [activeWorkspace.cards, currentPrompt]);

  // Reset card fields whenever cursor/prompt changes
  useEffect(() => {
    setAnswerText('');
    setSelfGradeOpen(false);
    setCheckedClaims({});
    setShowSample(false);
    setLastResult(null);
    setAskAiOpen(false);
    setRelevantCardsOpen(false);
  }, [cursor, currentPrompt?.id]);

  // Keyboard shortcuts 1–6 to toggle rubric claims during self-grading
  useEffect(() => {
    if (mode !== 'session' || !selfGradeOpen || !currentPrompt || editorOpen || aiModalOpen || askAiOpen || relevantCardsOpen) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const digit = getShortcutDigit(e);
      if (digit !== null) {
        const claim = currentPrompt.rubricClaims[digit - 1];
        if (!claim) return;
        e.preventDefault();
        setCheckedClaims((prev) => ({ ...prev, [claim.id]: !prev[claim.id] }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, selfGradeOpen, currentPrompt, editorOpen, aiModalOpen, askAiOpen, relevantCardsOpen]);

  const activeChapterDeck = useMemo(
    () => (selectedChapter ? chapters.find((c) => c.chapter === selectedChapter) || null : null),
    [chapters, selectedChapter]
  );

  useEffect(() => {
    setSelectedChapter(null);
  }, [activeWorkspace.id]);

  const recordResult = (prompt: FrqPrompt, attempt: FrqAttempt) => {
    recordFrqAttempt(prompt.id, attempt);
    setLastResult(attempt);
    setShowSample(true);
    setSelfGradeOpen(false);
    setSessionResults((prev) => [
      ...prev.filter((r) => r.promptId !== prompt.id),
      {
        promptId: prompt.id,
        earned: attempt.earnedWeight,
        total: attempt.totalWeight,
        mode: attempt.mode,
      },
    ]);
  };

  const openAiGradeConfirm = async () => {
    if (!currentPrompt) return;
    if (!user) {
      openAuthModal('login');
      return;
    }
    if (!answerText.trim()) {
      pushToast('Enter your answer before grading with AI.', 'warning');
      return;
    }
    setAiModalOpen(true);
    try {
      const info = await api.getBillingPacks();
      setAiCostCredits(info.frqAiGradeCostCredits ?? 0.25);
      setBalanceCredits(info.balanceCredits);
    } catch {
      setBalanceCredits(null);
    }
  };

  const handleConfirmAiGrade = async () => {
    if (!currentPrompt || !answerText.trim()) return;
    setAiBusy(true);
    try {
      const res = await api.aiGradeFrq(currentPrompt.id, {
        workspaceId: activeWorkspace.id,
        responseText: answerText.trim(),
      });
      const attempt: FrqAttempt = {
        id: res.attemptId,
        createdAt: new Date().toISOString(),
        responseText: answerText.trim(),
        mode: 'ai',
        earnedWeight: res.earnedWeight,
        totalWeight: res.totalWeight,
        claimResults: res.claimResults,
      };
      recordResult(currentPrompt, attempt);
      setAiModalOpen(false);
      pushToast(
        `Graded ${res.earnedWeight}/${res.totalWeight} pts (${res.costCredits.toFixed(2)} cr used).`,
        'success'
      );
    } catch (err) {
      pushToast((err as Error).message || 'AI grading failed. Try self-grade instead.', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const handleStartSelfGrade = () => {
    if (!currentPrompt) return;
    const init: Record<string, boolean> = {};
    for (const c of currentPrompt.rubricClaims) init[c.id] = false;
    setCheckedClaims(init);
    setSelfGradeOpen(true);
    setShowSample(true);
  };

  const handleCommitSelfGrade = () => {
    if (!currentPrompt) return;
    const totalWeight = currentPrompt.rubricClaims.reduce(
      (sum, c) => sum + Math.max(0.5, c.weight || 1),
      0
    );
    const earnedWeight = currentPrompt.rubricClaims.reduce(
      (sum, c) => sum + (checkedClaims[c.id] ? Math.max(0.5, c.weight || 1) : 0),
      0
    );
    const attempt: FrqAttempt = {
      id: `frqa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      responseText: answerText.trim() || '(Self-graded)',
      mode: 'self',
      earnedWeight,
      totalWeight,
      claimResults: currentPrompt.rubricClaims.map((c) => ({
        claimId: c.id,
        met: Boolean(checkedClaims[c.id]),
      })),
    };
    recordResult(currentPrompt, attempt);
    pushToast(`Saved ${earnedWeight}/${totalWeight} pts.`, 'success');
  };

  const handleNext = () => {
    if (cursor + 1 >= sessionIds.length) {
      setMode('done');
    } else {
      setCursor((c) => c + 1);
    }
  };

  const openEditEditor = (p: FrqPrompt) => {
    setDraftPrompt({
      ...p,
      rubricClaims: p.rubricClaims.map((c) => ({ ...c })),
    });
    setEditorOpen(true);
  };

  useEffect(() => {
    const onDockAction = (e: Event) => {
      const detail = (e as CustomEvent<{ view?: string }>).detail;
      if (detail?.view !== 'frq') return;
      if (mode === 'session') {
        const textarea = document.querySelector<HTMLTextAreaElement>('main textarea');
        if (textarea) {
          textarea.focus();
          textarea.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return;
        }
      }
      if (mode === 'browse') {
        if (activeChapterDeck && activeChapterDeck.items.length > 0) {
          startSession(activeChapterDeck.items, activeChapterDeck.chapter, 0);
          return;
        }
        const pool = activePrompts.length > 0 ? activePrompts : allPrompts;
        if (pool.length > 0) {
          startSession(pool, 'All chapters', 0);
          return;
        }
      }
      setDraftPrompt({
        id: `frq-${Date.now().toString(36)}`,
        chapter: selectedChapter || 'General',
        topic: 'General',
        conceptId: '',
        prompt: '',
        sampleAnswer: '',
        rubricClaims: [{ id: 'c1', label: '', weight: 1, conceptId: '' }],
        attempts: [],
        updatedAt: new Date().toISOString(),
      });
      setEditorOpen(true);
    };
    window.addEventListener(DOCK_ACTION_EVENT, onDockAction);
    return () => window.removeEventListener(DOCK_ACTION_EVENT, onDockAction);
  }, [mode, activeChapterDeck, activePrompts, allPrompts, selectedChapter, startSession]);

  const handleSaveDraft = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftPrompt || !draftPrompt.prompt.trim()) return;
    const conceptId =
      draftPrompt.conceptId.trim() ||
      `${draftPrompt.chapter}:${draftPrompt.topic}`.toLowerCase().replace(/\s+/g, '-');
    const cleanClaims: FrqRubricClaim[] = draftPrompt.rubricClaims
      .filter((c) => c.label.trim().length > 0)
      .map((c, idx) => ({
        id: c.id || `c${idx + 1}`,
        label: c.label.trim(),
        weight: Math.max(0.5, Number(c.weight) || 1),
        conceptId: c.conceptId.trim() || conceptId,
      }));
    if (!cleanClaims.length) {
      pushToast('Add at least one rubric item.', 'warning');
      return;
    }
    const saved: FrqPrompt = {
      ...draftPrompt,
      chapter: draftPrompt.chapter.trim() || 'General',
      topic: draftPrompt.topic.trim() || 'General',
      conceptId,
      prompt: draftPrompt.prompt.trim(),
      sampleAnswer: draftPrompt.sampleAnswer.trim(),
      rubricClaims: cleanClaims,
      updatedAt: new Date().toISOString(),
    };
    upsertFrqPrompt(saved);
    setEditorOpen(false);
    pushToast('Prompt saved.', 'success');
  };

  const earnedPreview = useMemo(() => {
    if (!currentPrompt) return { earned: 0, total: 0 };
    const total = currentPrompt.rubricClaims.reduce((s, c) => s + Math.max(0.5, c.weight || 1), 0);
    const earned = currentPrompt.rubricClaims.reduce(
      (s, c) => s + (checkedClaims[c.id] ? Math.max(0.5, c.weight || 1) : 0),
      0
    );
    return { earned, total };
  }, [currentPrompt, checkedClaims]);

  const summary = useMemo(() => {
    const totalEarned = sessionResults.reduce((s, r) => s + r.earned, 0);
    const totalPossible = sessionResults.reduce((s, r) => s + r.total, 0);
    const pct = totalPossible > 0 ? Math.round((totalEarned / totalPossible) * 100) : 0;
    const missedIds = sessionResults.filter((r) => r.earned < r.total).map((r) => r.promptId);
    return { totalEarned, totalPossible, pct, missedIds };
  }, [sessionResults]);

  const celebratedFrqRef = useRef(false);
  useEffect(() => {
    if (mode !== 'done') {
      celebratedFrqRef.current = false;
      return;
    }
    if (celebratedFrqRef.current) return;
    celebratedFrqRef.current = true;
    const chaptersCompleted = Array.from(
      new Set(
        sessionIds
          .map((id) => promptsById.get(id)?.chapter || 'Unsorted')
          .filter(Boolean)
      )
    ).some((ch) => isChapterCompleted(activeWorkspace, ch));
    if (chaptersCompleted) {
      triggerCelebration('chapter');
      return;
    }
    if (summary.totalPossible > 0 && summary.pct >= 75) {
      triggerCelebration('lesson');
    }
  }, [mode, sessionIds, promptsById, activeWorkspace, summary.pct, summary.totalPossible]);

  const hasCitation = Boolean(
    currentPrompt?.citation &&
      (currentPrompt.citation.pageNum ||
        currentPrompt.citation.figureId ||
        currentPrompt.citation.documentId)
  );

  // EMPTY STATE
  if (allPrompts.length === 0) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-6">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            Free Response
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Practice short-answer, fill-in-the-blank, and written prompts one card at a time.
          </p>
        </div>

        <div className="glass-panel p-10 text-center space-y-4">
          <FileText className="mx-auto h-8 w-8 text-[var(--text-muted)]" />
          <div className="space-y-1">
            <h2 className="text-base font-medium text-[var(--text-primary)]">No prompts yet</h2>
            <p className="mx-auto max-w-md text-sm text-[var(--text-muted)]">
              Add or import free-response prompts in Question Bank to get started.
            </p>
          </div>
          <button
            type="button"
            onClick={openFrqBank}
            className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm"
          >
            <Plus className="h-4 w-4" />
            Add prompts in Question Bank
          </button>
        </div>
      </div>
    );
  }

  // SESSION COMPLETE SUMMARY
  if (mode === 'done') {
    const missedPrompts = summary.missedIds
      .map((id) => promptsById.get(id))
      .filter(Boolean) as FrqPrompt[];

    return (
      <div className="mx-auto max-w-xl p-4 sm:p-6">
        <div className="glass-panel p-6 sm:p-9 text-center space-y-6">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--state-mastered)]">
              <CheckCircle2 className="h-4 w-4" />
              Session complete
            </div>
            <h2 className="font-display text-2xl font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
              {sessionLabel}
            </h2>
          </div>

          <div className="grid grid-cols-3 divide-x divide-[var(--glass-line)] overflow-hidden rounded-xl border border-[var(--glass-line)] bg-[var(--bg-canvas)]/45">
            <div className="p-4">
              <div className="text-[11px] text-[var(--text-muted)]">Score</div>
              <div className="mt-1 font-display text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
                {summary.pct}%
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-[var(--text-muted)]">Points</div>
              <div className="mt-1 font-display text-2xl font-semibold tabular-nums text-[var(--state-mastered)]">
                {summary.totalEarned}/{summary.totalPossible}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-[var(--text-muted)]">Missed</div>
              <div className="mt-1 font-display text-2xl font-semibold tabular-nums text-[var(--state-due)]">
                {missedPrompts.length}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            {missedPrompts.length > 0 && (
              <button
                type="button"
                onClick={() => startSession(missedPrompts, 'Missed prompts', 0)}
                className="btn-primary inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Review missed ({missedPrompts.length})
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const retryList = sessionIds
                  .map((id) => promptsById.get(id))
                  .filter(Boolean) as FrqPrompt[];
                startSession(retryList, sessionLabel, 0);
              }}
              className="btn-glass inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-[var(--text-primary)]"
            >
              Retry {sessionLabel}
            </button>
            <button
              type="button"
              onClick={() => {
                writeChapterFlow(null);
                setView('dashboard');
              }}
              className="btn-glass inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium text-[var(--text-secondary)]"
            >
              Back to Overview
            </button>
          </div>
          {(() => {
            const flow = readChapterFlow();
            if (!flow || flow.chapter !== sessionLabel) return null;
            return (
              <p className="text-xs text-[var(--text-muted)]">
                Chapter path complete: {flow.steps.map((s) => `${STUDY_MODE_META[s].shortLabel} ✓`).join(' → ')}
              </p>
            );
          })()}
        </div>
      </div>
    );
  }

  // BROWSE / CHAPTER DECKS
  if (mode === 'browse') {
    const totalActiveCount = activePrompts.length > 0 ? activePrompts.length : allPrompts.length;

    return (
      <div className="animate-osmosis-in mx-auto max-w-5xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
              Free Response
            </h1>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              {activeChapterDeck
                ? 'Choose a prompt or practice the full chapter deck.'
                : 'Pick a chapter deck to practice written prompts one card at a time.'}
            </p>
          </div>
          {!activeChapterDeck && (
            <button
              type="button"
              onClick={() =>
                startSession(
                  activePrompts.length > 0 ? activePrompts : allPrompts,
                  'All chapters',
                  0
                )
              }
              className="btn-primary hidden lg:inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm whitespace-nowrap shrink-0"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Start all ({totalActiveCount})
            </button>
          )}
        </div>

        {activeChapterDeck ? (
          <section className="space-y-4">
            <button
              type="button"
              onClick={() => setSelectedChapter(null)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              All chapter decks
            </button>

            <div className="glass-panel p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--glass-line)] pb-4">
                <div>
                  <div className="text-xs text-[var(--text-muted)]">Chapter deck</div>
                  <h2 className="font-display mt-0.5 text-2xl font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
                    {activeChapterDeck.chapter}
                  </h2>
                  <p className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
                    {activeChapterDeck.attempted} of {activeChapterDeck.items.length} attempted · {activeChapterDeck.topicCount} topic{activeChapterDeck.topicCount === 1 ? '' : 's'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    startSession(activeChapterDeck.items, activeChapterDeck.chapter, 0)
                  }
                  className="btn-primary hidden lg:inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-medium whitespace-nowrap shrink-0"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Practice all ({activeChapterDeck.items.length})
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {activeChapterDeck.items.map((p, idx) => {
                  const imp = getScopeImportance(activeWorkspace.topicMeta, p.chapter, p.topic);
                  const latest = p.attempts[p.attempts.length - 1];
                  const isFull = Boolean(latest && latest.earnedWeight >= latest.totalWeight);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => startSession(activeChapterDeck.items, activeChapterDeck.chapter, idx)}
                      className="glass-interactive flex flex-col justify-between gap-3 p-4 text-left"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                          <span className="truncate">{p.topic}</span>
                          <span aria-hidden="true">·</span>
                          <span className="shrink-0">{SCOPE_IMPORTANCE_LABELS[imp]}</span>
                        </div>
                        <p className="mt-1.5 line-clamp-2 text-sm font-medium leading-snug text-[var(--text-primary)]">
                          {p.prompt}
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t border-[var(--glass-line)] pt-2 text-xs tabular-nums">
                        <span
                          className={
                            isFull
                              ? 'text-[var(--state-mastered)]'
                              : latest
                              ? 'text-[var(--state-learning)]'
                              : 'text-[var(--text-muted)]'
                          }
                        >
                          {latest ? `${latest.earnedWeight}/${latest.totalWeight} pts` : 'New'}
                        </span>
                        <span className="text-[var(--text-secondary)]">Practice →</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        ) : (
          <section className="glass-panel p-5 sm:p-6">
            <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2 text-xs text-[var(--text-muted)]">
              <span>Pick a chapter deck to browse prompts and start practicing</span>
              <span className="font-mono tabular-nums">
                {chapters.length} deck{chapters.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {chapters.map(({ chapter, items, attempted, fullCredit, partial, topicCount }) => {
                const pct = items.length > 0 ? Math.round((attempted / items.length) * 100) : 0;
                return (
                  <ChapterDeckCard
                    key={chapter}
                    title={chapter}
                    stackCount={items.length}
                    total={items.length}
                    segments={[
                      { key: 'full', value: fullCredit, colorVar: 'var(--state-mastered)' },
                      { key: 'partial', value: partial, colorVar: 'var(--state-learning)' },
                    ]}
                    percent={pct}
                    ringLabel="done"
                    metaLine={`${topicCount} topic${topicCount === 1 ? '' : 's'} · ${items.length} prompt${items.length === 1 ? '' : 's'}`}
                    footerText={`${attempted}/${items.length} attempted`}
                    onClick={() => setSelectedChapter(chapter)}
                  />
                );
              })}
            </div>
          </section>
        )}
      </div>
    );
  }

  // ACTIVE CARD-BY-CARD SESSION RUNNER
  if (!currentPrompt) {
    setMode('browse');
    return null;
  }

  const progressPct =
    sessionIds.length > 0
      ? Math.round(((cursor + (lastResult ? 1 : 0)) / sessionIds.length) * 100)
      : 0;
  const isFullCredit = lastResult ? lastResult.earnedWeight >= lastResult.totalWeight : false;

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 sm:p-6">
      {/* Top session bar matching MCQ */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMode('browse')}
            aria-label="Back to chapters"
            className="btn-glass inline-flex h-8 w-8 shrink-0 items-center justify-center text-[var(--text-secondary)]"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <span className="font-mono text-xs tabular-nums text-[var(--text-primary)] shrink-0">
            {cursor + 1} <span className="text-[var(--text-muted)]">/ {sessionIds.length}</span>
          </span>
          <span className="hidden truncate text-xs text-[var(--text-muted)] sm:inline">
            · {sessionLabel}
          </span>
        </div>
        <span className="text-xs text-[var(--text-muted)]">Free Response</span>
      </div>

      {/* Progress rail */}
      <div className="h-1.5 w-full overflow-hidden rounded-full border border-[var(--border-base)] bg-[var(--bg-canvas)]">
        <div
          className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-200 ease-out"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {/* Focused Question Card */}
      <article className="glass-panel p-5 sm:p-7 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)]">
              <span>{currentPrompt.chapter}</span>
              <span aria-hidden="true">/</span>
              <span>{currentPrompt.topic}</span>
            </div>
            <h2 className="text-base sm:text-lg font-medium leading-snug text-[var(--text-primary)]">
              {currentPrompt.prompt}
            </h2>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => openEditEditor(currentPrompt)}
              aria-label="Edit prompt"
              className="p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <Pencil className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setDeleteTarget(currentPrompt)}
              aria-label="Delete prompt"
              className="p-1.5 text-[var(--text-muted)] hover:bg-[var(--state-due-soft)] hover:text-[var(--state-due)]"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        <label className="block text-xs font-medium text-[var(--text-secondary)]">
          Answer
          <textarea
            value={answerText}
            onChange={(e) => setAnswerText(e.target.value)}
            rows={3}
            disabled={Boolean(lastResult)}
            placeholder="Type your answer..."
            className="glass-input mt-1.5 w-full resize-y px-3.5 py-2.5 text-sm leading-relaxed disabled:opacity-75"
          />
        </label>

        {/* Action Bar before grading: Default = Grade with AI, Secondary = Self-grade */}
        {!lastResult && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              {!selfGradeOpen ? (
                <>
                  <button
                    type="button"
                    onClick={() => void openAiGradeConfirm()}
                    className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm font-medium"
                  >
                    <Sparkles className="h-4 w-4" />
                    Grade with AI
                  </button>
                  <button
                    type="button"
                    onClick={handleStartSelfGrade}
                    className="btn-glass inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[var(--text-secondary)]"
                  >
                    Self-grade
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleCommitSelfGrade}
                  className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm font-medium"
                >
                  <Check className="h-4 w-4" />
                  Save grade ({earnedPreview.earned}/{earnedPreview.total} pts)
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowSample((s) => !s)}
              className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            >
              {showSample ? 'Hide answer' : 'Show answer'}
            </button>
          </div>
        )}

        {/* Self-grade checklist inside card */}
        {selfGradeOpen && !lastResult && (
          <div className="rounded-xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/40 p-4 space-y-3">
            <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>Check each item your answer covered</span>
              <span className="hidden font-mono lg:inline">Keys 1–{currentPrompt.rubricClaims.length}</span>
            </div>
            <div className="space-y-2">
              {currentPrompt.rubricClaims.map((claim, idx) => {
                const checked = Boolean(checkedClaims[claim.id]);
                return (
                  <label
                    key={claim.id}
                    className={`flex cursor-pointer items-start gap-3 rounded-xl border px-3 py-2.5 text-sm transition-colors ${
                      checked
                        ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
                        : 'border-[var(--glass-line)] hover:bg-[var(--bg-subtle)]/60 text-[var(--text-secondary)]'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setCheckedClaims((prev) => ({ ...prev, [claim.id]: !prev[claim.id] }))
                      }
                      className="mt-0.5 h-4 w-4 accent-[var(--stripe-accent)]"
                    />
                    <span className="flex-1 leading-snug">{claim.label}</span>
                    <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)] shrink-0">
                      <span className="hidden lg:inline">{idx + 1} · </span>
                      {claim.weight} pt
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {/* Reference answer */}
        {showSample && currentPrompt.sampleAnswer && (
          <div className="rounded-xl border border-[var(--glass-line)] bg-[var(--bg-canvas)]/50 p-4 space-y-1">
            <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              Reference answer
            </div>
            <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-secondary)]">
              {currentPrompt.sampleAnswer}
            </p>
          </div>
        )}

        {/* Graded result breakdown + in-place pop-up helpers + Next */}
        {lastResult && (
          <div className="space-y-4 border-t border-[var(--border-hairline)] pt-5">
            <div className="flex items-center justify-between gap-2">
              <span
                className={`inline-flex items-center gap-2 text-sm font-medium ${
                  isFullCredit ? 'text-[var(--state-mastered)]' : 'text-[var(--state-due)]'
                }`}
              >
                <CheckCircle2 className="h-4 w-4" />
                {isFullCredit ? 'Full credit' : 'Needs review'} ·{' '}
                {lastResult.earnedWeight}/{lastResult.totalWeight} pts
              </span>
              <span className="text-xs text-[var(--text-muted)]">
                {lastResult.mode === 'ai' ? 'AI graded' : 'Self-graded'}
              </span>
            </div>

            <div className="divide-y divide-[var(--glass-line)] border border-[var(--glass-line)] bg-[var(--bg-canvas)]/40">
              {currentPrompt.rubricClaims.map((claim) => {
                const res = lastResult.claimResults.find((r) => r.claimId === claim.id);
                return (
                  <div
                    key={claim.id}
                    className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs"
                  >
                    <span
                      className={
                        res?.met ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
                      }
                    >
                      {res?.met ? '✓ ' : '○ '}
                      {claim.label}
                    </span>
                    <span className="font-mono tabular-nums text-[var(--text-muted)] shrink-0">
                      {typeof res?.probability === 'number'
                        ? `${Math.round(res.probability * 100)}%`
                        : res?.met
                        ? `+${claim.weight}`
                        : '0'}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                {hasCitation && (
                  <button
                    type="button"
                    onClick={() => openCitationViewer(currentPrompt.citation!)}
                    className="btn-glass inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--accent-text)]"
                  >
                    <BookOpen className="h-3.5 w-3.5" />
                    Source
                    {currentPrompt.citation?.pageNum ? ` · p.${currentPrompt.citation.pageNum}` : ''}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAskAiOpen(true)}
                  className="btn-glass inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)]"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[var(--stripe-accent)]" />
                  Ask AI
                </button>
                {matchingCards.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setRelevantCardIdx(0);
                      setRelevantCardsOpen(true);
                    }}
                    className="btn-glass inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)]"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    Card{matchingCards.length > 1 ? `s (${matchingCards.length})` : ''}
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={handleNext}
                className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm"
              >
                {cursor + 1 >= sessionIds.length ? 'View summary' : 'Next'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </article>

      {/* AI Grading Confirmation Modal */}
      <Modal
        open={aiModalOpen}
        onClose={() => !aiBusy && setAiModalOpen(false)}
        title="Grade with AI"
        description="Checks your answer against each rubric item. You can also self-grade for free."
        size="sm"
        footer={
          <>
            <button
              type="button"
              disabled={aiBusy}
              onClick={() => {
                setAiModalOpen(false);
                handleStartSelfGrade();
              }}
              className="btn-glass px-3.5 py-2 text-sm text-[var(--text-secondary)]"
            >
              Self-grade instead
            </button>
            <button
              type="button"
              disabled={aiBusy || !geminiConfigured}
              onClick={() => void handleConfirmAiGrade()}
              className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              {aiBusy ? 'Grading...' : `Grade (${aiCostCredits.toFixed(2)} cr)`}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-[var(--text-secondary)]">
          <div className="flex items-center justify-between border border-[var(--glass-line)] px-3.5 py-2.5">
            <span>Estimated cost</span>
            <span className="font-mono tabular-nums text-[var(--text-primary)]">
              {aiCostCredits.toFixed(2)} credits
            </span>
          </div>
          {balanceCredits !== null && (
            <div className="flex items-center justify-between border border-[var(--glass-line)] px-3.5 py-2.5">
              <span>Current balance</span>
              <span className="font-mono tabular-nums text-[var(--text-primary)]">
                {balanceCredits.toFixed(2)} credits
              </span>
            </div>
          )}
          {!geminiConfigured && (
            <p className="text-xs text-[var(--state-due)]">
              AI grading isn&apos;t configured on this server yet. Use Self-grade instead.
            </p>
          )}
        </div>
      </Modal>

      {/* Ask AI Pop-up */}
      <Modal
        open={askAiOpen}
        onClose={() => setAskAiOpen(false)}
        title="Ask AI about this prompt"
        description="Follow-up AI tutoring isn't connected yet."
        size="sm"
        footer={
          <button
            type="button"
            onClick={() => setAskAiOpen(false)}
            className="btn-primary px-4 py-2 text-sm"
          >
            Got it
          </button>
        }
      >
        <p className="text-sm text-[var(--text-secondary)]">
          Once connected, you&apos;ll be able to ask why a point was missed or get a hint without leaving this card.
        </p>
      </Modal>

      {/* Relevant Key-Point Cards Pop-up */}
      <Modal
        open={relevantCardsOpen}
        onClose={() => setRelevantCardsOpen(false)}
        title={`Key-point card${matchingCards.length === 1 ? '' : 's'}`}
        description={`${currentPrompt.chapter} · ${currentPrompt.topic}`}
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
              Back to prompt
            </button>
          </div>
        }
      >
        {matchingCards.length > 0 && (() => {
          const card = matchingCards[relevantCardIdx % matchingCards.length];
          return card.bullets && card.bullets.length > 0 ? (
            <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-[var(--text-primary)]">
              {card.bullets.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          ) : (
            <p className="text-sm font-medium leading-relaxed text-[var(--text-primary)]">
              {card.point}
            </p>
          );
        })()}
      </Modal>

      {/* Edit Prompt Modal */}
      <Modal
        open={editorOpen && Boolean(draftPrompt)}
        onClose={() => setEditorOpen(false)}
        title="Edit prompt"
        size="lg"
      >
        {draftPrompt && (
          <form onSubmit={handleSaveDraft} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Chapter
                <input
                  type="text"
                  required
                  value={draftPrompt.chapter}
                  onChange={(e) => setDraftPrompt({ ...draftPrompt, chapter: e.target.value })}
                  className="glass-input mt-1 w-full px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Topic
                <input
                  type="text"
                  required
                  value={draftPrompt.topic}
                  onChange={(e) => setDraftPrompt({ ...draftPrompt, topic: e.target.value })}
                  className="glass-input mt-1 w-full px-3 py-2 text-sm"
                />
              </label>
            </div>

            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Prompt
              <textarea
                required
                rows={3}
                value={draftPrompt.prompt}
                onChange={(e) => setDraftPrompt({ ...draftPrompt, prompt: e.target.value })}
                className="glass-input mt-1 w-full px-3 py-2 text-sm"
              />
            </label>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-secondary)]">Rubric items</span>
                <button
                  type="button"
                  onClick={() =>
                    setDraftPrompt({
                      ...draftPrompt,
                      rubricClaims: [
                        ...draftPrompt.rubricClaims,
                        {
                          id: `c${draftPrompt.rubricClaims.length + 1}-${Date.now().toString(36).slice(-2)}`,
                          label: '',
                          weight: 1,
                          conceptId: draftPrompt.conceptId,
                        },
                      ],
                    })
                  }
                  className="text-xs font-medium text-[var(--accent-text)] hover:underline"
                >
                  + Add item
                </button>
              </div>
              {draftPrompt.rubricClaims.map((claim, idx) => (
                <div key={claim.id} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={claim.label}
                    placeholder={`Item ${idx + 1}`}
                    onChange={(e) => {
                      const next = [...draftPrompt.rubricClaims];
                      next[idx] = { ...claim, label: e.target.value };
                      setDraftPrompt({ ...draftPrompt, rubricClaims: next });
                    }}
                    className="glass-input flex-1 px-3 py-1.5 text-sm"
                  />
                  <input
                    type="number"
                    min={0.5}
                    max={5}
                    step={0.5}
                    value={claim.weight}
                    onChange={(e) => {
                      const next = [...draftPrompt.rubricClaims];
                      next[idx] = { ...claim, weight: Number(e.target.value) || 1 };
                      setDraftPrompt({ ...draftPrompt, rubricClaims: next });
                    }}
                    aria-label={`Item ${idx + 1} weight`}
                    className="glass-input w-20 px-2.5 py-1.5 font-mono text-sm tabular-nums"
                  />
                  {draftPrompt.rubricClaims.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraftPrompt({
                          ...draftPrompt,
                          rubricClaims: draftPrompt.rubricClaims.filter((_, i) => i !== idx),
                        })
                      }
                      aria-label={`Remove item ${idx + 1}`}
                      className="p-1.5 text-[var(--text-muted)] hover:text-[var(--state-due)]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Reference answer
              <textarea
                rows={3}
                value={draftPrompt.sampleAnswer}
                onChange={(e) => setDraftPrompt({ ...draftPrompt, sampleAnswer: e.target.value })}
                className="glass-input mt-1 w-full px-3 py-2 text-sm"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="btn-glass px-3.5 py-2 text-sm text-[var(--text-secondary)]"
              >
                Cancel
              </button>
              <button type="submit" className="btn-primary px-4 py-2 text-sm">
                Save prompt
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete prompt"
        message="Remove this prompt and its recorded attempts from the workspace?"
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          if (deleteTarget) {
            const removedId = deleteTarget.id;
            deleteFrqPrompt(removedId);
            setSessionIds((prev) => {
              const next = prev.filter((id) => id !== removedId);
              if (next.length === 0) setMode('browse');
              else if (cursor >= next.length) setCursor(next.length - 1);
              return next;
            });
          }
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
