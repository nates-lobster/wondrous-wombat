import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  Undo2,
} from 'lucide-react';
import type { KeyPointCard } from '../core/types';
import { useOsmosis } from '../context/OsmosisContext';
import { useToast } from './ui/ToastProvider';
import { Modal } from './ui/Modal';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { ChapterDeckCard } from './ui/ChapterDeckCard';
import { triggerCelebration } from './ui/ConfettiBurst';
import { CARDS_DOCK_STATE_EVENT, DOCK_ACTION_EVENT, type CardsDockState } from './MobileDock';
import {
  STUDY_MODE_META,
  getNextChapterFlowStep,
  isChapterCompleted,
  isModeEnabled,
  readChapterFlow,
  writeChapterFlow,
} from '../core/engine';

type CardsStage = 'table' | 'topics' | 'study' | 'done';

interface StudyHistoryItem {
  cardId: string;
  action: 'learned' | 'learning' | 'cycle';
  prevQueue: string[];
  prevLearned: string[];
  prevStillLearning: string[];
  prevReviewedAt: string | null;
}

export function FlashcardsView() {
  const {
    activeWorkspace,
    mutateActiveWorkspace,
    cardsFilterLink,
    consumeCardsFilterLink,
    openRunSetup,
    startRun,
    setView,
  } = useOsmosis();
  const { pushToast } = useToast();

  const [stage, setStage] = useState<CardsStage>('table');
  const [selectedChapter, setSelectedChapter] = useState<string>('');
  const [selectedTopics, setSelectedTopics] = useState<Set<string>>(() => new Set());
  const [unlearnedOnly, setUnlearnedOnly] = useState(false);
  const [showManageList, setShowManageList] = useState(false);

  // Quizlet-style one-sided runner state
  const [queueIds, setQueueIds] = useState<string[]>([]);
  const [learnedIds, setLearnedIds] = useState<string[]>([]);
  const [stillLearningIds, setStillLearningIds] = useState<string[]>([]);
  const [history, setHistory] = useState<StudyHistoryItem[]>([]);
  const [cardAnim, setCardAnim] = useState<'none' | 'left' | 'right' | 'cycle'>('none');
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const swipeRef = useRef<{ startX: number; startY: number; active: boolean } | null>(null);

  // Add / edit modal
  const [addOpen, setAddOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<KeyPointCard | null>(null);
  const [newChapter, setNewChapter] = useState('');
  const [newTopic, setNewTopic] = useState('');
  const [newContent, setNewContent] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<KeyPointCard | null>(null);

  const openCardsBank = () => {
    try {
      window.sessionStorage.setItem('osmosis:libraryTab', 'cards');
    } catch {
      // ignore storage errors
    }
    setView('library');
  };

  const cardsById = useMemo(
    () => new Map(activeWorkspace.cards.map((c) => [c.id, c])),
    [activeWorkspace.cards]
  );

  // Group all cards by chapter
  const chapterDecks = useMemo(() => {
    const map = new Map<
      string,
      { chapter: string; cards: KeyPointCard[]; topics: Map<string, KeyPointCard[]> }
    >();
    for (const card of activeWorkspace.cards) {
      const ch = card.chapter || 'Unsorted';
      const tp = card.topic || 'General';
      if (!map.has(ch)) map.set(ch, { chapter: ch, cards: [], topics: new Map() });
      const entry = map.get(ch)!;
      entry.cards.push(card);
      if (!entry.topics.has(tp)) entry.topics.set(tp, []);
      entry.topics.get(tp)!.push(card);
    }
    return Array.from(map.values())
      .map((entry) => ({
        chapter: entry.chapter,
        cards: entry.cards,
        learnedCount: entry.cards.filter((c) => Boolean(c.reviewedAt)).length,
        topics: Array.from(entry.topics.entries())
          .map(([topic, cards]) => ({
            topic,
            cards,
            learnedCount: cards.filter((c) => Boolean(c.reviewedAt)).length,
          }))
          .sort((a, b) => a.topic.localeCompare(b.topic)),
      }))
      .sort((a, b) => a.chapter.localeCompare(b.chapter));
  }, [activeWorkspace.cards]);

  const activeDeck = useMemo(
    () => chapterDecks.find((d) => d.chapter === selectedChapter) || null,
    [chapterDecks, selectedChapter]
  );

  const startSessionWithCards = useCallback((cards: KeyPointCard[]) => {
    if (!cards.length) {
      pushToast('Select at least one card to start reviewing.', 'warning');
      return;
    }
    setQueueIds(cards.map((c) => c.id));
    setLearnedIds([]);
    setStillLearningIds([]);
    setHistory([]);
    setCardAnim('none');
    setStage('study');
  }, [pushToast]);

  const openChapterDeck = useCallback(
    (chapter: string, presetTopic?: string) => {
      const deck = chapterDecks.find((d) => d.chapter === chapter);
      setSelectedChapter(chapter);
      if (presetTopic && deck) {
        setSelectedTopics(new Set([presetTopic]));
      } else if (deck) {
        setSelectedTopics(new Set(deck.topics.map((t) => t.topic)));
      } else {
        setSelectedTopics(new Set());
      }
      setUnlearnedOnly(false);
      setShowManageList(false);
      setStage('topics');
    },
    [chapterDecks]
  );

  // Handle cross-view deep links from Overview / Study leech alerts
  useEffect(() => {
    if (!cardsFilterLink) return;
    const ch = cardsFilterLink.chapter || 'Unsorted';
    const tp = cardsFilterLink.topic;
    openChapterDeck(ch, tp || undefined);
    consumeCardsFilterLink();
  }, [cardsFilterLink, consumeCardsFilterLink, openChapterDeck]);

  // Auto-start stack when launched from unified RunSetupModal
  useEffect(() => {
    let raw: string | null = null;
    try {
      raw = window.sessionStorage.getItem('osmosis:cardsLaunch');
      if (raw) window.sessionStorage.removeItem('osmosis:cardsLaunch');
    } catch {
      return;
    }
    if (!raw) return;
    try {
      const cfg = JSON.parse(raw) as {
        chapters?: string[];
        topic?: string;
        count?: number | 'all';
        unlearnedOnly?: boolean;
      };
      let pool = [...activeWorkspace.cards];
      if (cfg.chapters && cfg.chapters.length > 0) {
        const chSet = new Set(cfg.chapters);
        pool = pool.filter((c) => chSet.has(c.chapter || 'Unsorted'));
      }
      if (cfg.topic) {
        pool = pool.filter((c) => (c.topic || 'General') === cfg.topic);
      }
      if (cfg.unlearnedOnly) {
        pool = pool.filter((c) => !c.reviewedAt);
      }
      if (typeof cfg.count === 'number' && cfg.count > 0) {
        pool = pool.slice(0, cfg.count);
      }
      if (pool.length > 0) {
        setSelectedChapter(cfg.chapters?.length === 1 ? cfg.chapters[0] : 'Session');
        startSessionWithCards(pool);
      }
    } catch {
      // ignore malformed payload
    }
  }, [activeWorkspace.cards, startSessionWithCards]);

  const eligibleTopicCards = useMemo(() => {
    if (!activeDeck) return [];
    return activeDeck.cards.filter((c) => {
      const tp = c.topic || 'General';
      if (!selectedTopics.has(tp)) return false;
      if (unlearnedOnly && c.reviewedAt) return false;
      return true;
    });
  }, [activeDeck, selectedTopics, unlearnedOnly]);

  const activeCard = queueIds.length > 0 ? cardsById.get(queueIds[0]) || null : null;

  const setCardReviewed = useCallback(
    (cardId: string, reviewedAt: string | null) => {
      const now = new Date().toISOString();
      mutateActiveWorkspace((ws) => ({
        ...ws,
        cards: ws.cards.map((c) =>
          c.id === cardId ? { ...c, reviewedAt, updatedAt: now } : c
        ),
      }));
    },
    [mutateActiveWorkspace]
  );

  const performStudyAction = useCallback(
    (action: 'learned' | 'learning' | 'cycle') => {
      if (!activeCard || cardAnim !== 'none') return;
      const snapshot: StudyHistoryItem = {
        cardId: activeCard.id,
        action,
        prevQueue: queueIds,
        prevLearned: learnedIds,
        prevStillLearning: stillLearningIds,
        prevReviewedAt: activeCard.reviewedAt,
      };
      setCardAnim(action === 'learning' ? 'left' : action === 'learned' ? 'right' : 'cycle');

      const [head, ...rest] = queueIds;
      const delay = action === 'cycle' ? 230 : 270;
      window.setTimeout(() => {
        setHistory((prev) => [...prev, snapshot]);
        if (action === 'cycle') {
          setQueueIds(rest.length > 0 ? [...rest, head] : [head]);
        } else if (action === 'learned') {
          setCardReviewed(head, new Date().toISOString());
          setLearnedIds((prev) => [...prev, head]);
          setQueueIds(rest);
          if (rest.length === 0) setStage('done');
        } else {
          setCardReviewed(head, null);
          setStillLearningIds((prev) => [...prev, head]);
          setQueueIds(rest);
          if (rest.length === 0) setStage('done');
        }
        setCardAnim('none');
      }, delay);
    },
    [activeCard, cardAnim, queueIds, learnedIds, stillLearningIds, setCardReviewed]
  );

  const handleUndo = useCallback(() => {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory((prev) => prev.slice(0, -1));
    setQueueIds(last.prevQueue);
    setLearnedIds(last.prevLearned);
    setStillLearningIds(last.prevStillLearning);
    if (last.action !== 'cycle') {
      setCardReviewed(last.cardId, last.prevReviewedAt);
    }
    setStage('study');
  }, [history, setCardReviewed]);

  // Keyboard controls while studying: Left = Not learned, Space = Cycle, Right = Learned
  useEffect(() => {
    if (stage !== 'study' || !activeCard || addOpen || deleteTarget) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        performStudyAction('learned');
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        performStudyAction('learning');
      } else if (e.code === 'Space' || e.key === ' ') {
        e.preventDefault();
        performStudyAction('cycle');
      } else if ((e.key === 'z' || e.key === 'Z') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        handleUndo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stage, activeCard, addOpen, deleteTarget, performStudyAction, handleUndo]);

  const toggleTopic = (topic: string) => {
    setSelectedTopics((prev) => {
      const next = new Set(prev);
      if (next.has(topic)) next.delete(topic);
      else next.add(topic);
      return next;
    });
  };

  const openEditCard = (card: KeyPointCard) => {
    setEditingCard(card);
    setNewChapter(card.chapter);
    setNewTopic(card.topic);
    setNewContent(
      card.bullets && card.bullets.length > 0 ? card.bullets.join('\n') : card.point
    );
    setAddOpen(true);
  };

  useEffect(() => {
    const detail: CardsDockState = {
      stage,
      canStartTopics: eligibleTopicCards.length > 0,
    };
    window.dispatchEvent(new CustomEvent(CARDS_DOCK_STATE_EVENT, { detail }));
  }, [stage, eligibleTopicCards.length]);

  useEffect(() => {
    return () => {
      window.dispatchEvent(
        new CustomEvent(CARDS_DOCK_STATE_EVENT, {
          detail: { stage: 'table', canStartTopics: false } satisfies CardsDockState,
        })
      );
    };
  }, []);

  const celebratedStageRef = useRef(false);
  useEffect(() => {
    if (stage !== 'done') {
      celebratedStageRef.current = false;
      return;
    }
    if (celebratedStageRef.current) return;
    celebratedStageRef.current = true;
    if (selectedChapter && isChapterCompleted(activeWorkspace, selectedChapter)) {
      triggerCelebration('chapter');
      return;
    }
    const total = learnedIds.length + stillLearningIds.length;
    if (total > 0 && learnedIds.length / total >= 0.7) {
      triggerCelebration('lesson');
    }
  }, [stage, selectedChapter, activeWorkspace, learnedIds.length, stillLearningIds.length]);

  useEffect(() => {
    setDragX(0);
    setIsDragging(false);
    swipeRef.current = null;
  }, [activeCard?.id, stage]);

  const handleCardPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (cardAnim !== 'none') return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if ((e.target as HTMLElement).closest('button')) return;
    swipeRef.current = { startX: e.clientX, startY: e.clientY, active: false };
    setIsDragging(false);
  };

  const handleCardPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = swipeRef.current;
    if (!s || cardAnim !== 'none') return;
    const dx = e.clientX - s.startX;
    const dy = e.clientY - s.startY;
    if (!s.active) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.1) {
        s.active = true;
        setIsDragging(true);
        try {
          e.currentTarget.setPointerCapture?.(e.pointerId);
        } catch {
          // ignore pointer capture issues
        }
      } else if (Math.abs(dy) > 18) {
        swipeRef.current = null;
        return;
      }
    }
    if (s.active) {
      setDragX(Math.max(-180, Math.min(180, dx)));
    }
  };

  const handleCardPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = swipeRef.current;
    swipeRef.current = null;
    setIsDragging(false);
    if (!s?.active) {
      setDragX(0);
      return;
    }
    try {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
    } catch {
      // ignore
    }
    const dx = e.clientX - s.startX;
    if (Math.abs(dx) >= 72) {
      setDragX(0);
      performStudyAction(dx > 0 ? 'learned' : 'learning');
    } else {
      setDragX(0);
    }
  };

  useEffect(() => {
    const onDockAction = (e: Event) => {
      const detail = (e as CustomEvent<{ view?: string }>).detail;
      if (detail?.view !== 'flashcards') return;
      if (stage === 'study' && activeCard) {
        performStudyAction('cycle');
        return;
      }
      if (stage === 'topics' && eligibleTopicCards.length > 0) {
        startSessionWithCards(eligibleTopicCards);
        return;
      }
      if (chapterDecks.length > 0) {
        const unlearned = activeWorkspace.cards.filter((c) => !c.reviewedAt);
        const pool = unlearned.length > 0 ? unlearned : activeWorkspace.cards;
        setSelectedChapter(chapterDecks[0].chapter);
        startSessionWithCards(pool);
        return;
      }
      setEditingCard(null);
      setNewChapter(selectedChapter || '');
      setNewTopic('');
      setNewContent('');
      setAddOpen(true);
    };
    window.addEventListener(DOCK_ACTION_EVENT, onDockAction);
    return () => window.removeEventListener(DOCK_ACTION_EVENT, onDockAction);
  }, [
    stage,
    activeCard,
    eligibleTopicCards,
    chapterDecks,
    activeWorkspace.cards,
    selectedChapter,
    performStudyAction,
    startSessionWithCards,
  ]);

  const handleSaveCard = (e: React.FormEvent) => {
    e.preventDefault();
    const lines = newContent
      .split('\n')
      .map((s) => s.replace(/^[-•*]\s*/, '').trim())
      .filter(Boolean);
    if (!lines.length) return;
    const isMultiLine = lines.length > 1;
    const pointText = isMultiLine ? lines.join(' · ') : lines[0];
    const bullets = isMultiLine ? lines.slice(0, 6) : undefined;
    const now = new Date().toISOString();

    if (editingCard) {
      mutateActiveWorkspace((ws) => ({
        ...ws,
        cards: ws.cards.map((c) =>
          c.id === editingCard.id
            ? {
                ...c,
                chapter: newChapter.trim() || 'Unsorted',
                topic: newTopic.trim() || 'General',
                point: pointText,
                bullets,
                cardKind: 'keypoint',
                updatedAt: now,
              }
            : c
        ),
      }));
      pushToast('Card updated', 'success');
    } else {
      const card: KeyPointCard = {
        id: `card-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        chapter: newChapter.trim() || 'Unsorted',
        topic: newTopic.trim() || 'General',
        point: pointText,
        bullets,
        cardKind: 'keypoint',
        reviewedAt: null,
        updatedAt: now,
      };
      mutateActiveWorkspace((ws) => ({ ...ws, cards: [...ws.cards, card] }));
      pushToast('Key-point card added', 'success');
    }
    setEditingCard(null);
    setNewContent('');
    setAddOpen(false);
  };

  const totalLearnedAll = activeWorkspace.cards.filter((c) => Boolean(c.reviewedAt)).length;
  const sessionTotal = learnedIds.length + stillLearningIds.length + queueIds.length;
  const sessionCompleted = learnedIds.length + stillLearningIds.length;
  const chapterQuestionCount = selectedChapter
    ? activeWorkspace.questions.filter((q) => (q.chapter || 'Unsorted') === selectedChapter).length
    : 0;

  return (
    <div
      className={`animate-osmosis-in mx-auto max-w-5xl px-4 py-3 sm:p-6 xl:p-8 ${
        stage === 'topics' || stage === 'study'
          ? 'h-[calc(100dvh-7rem-env(safe-area-inset-top))] overflow-hidden flex flex-col gap-3 xl:h-auto xl:overflow-visible xl:space-y-6 xl:block'
          : 'space-y-6'
      }`}
    >
      {/* Header (condensed when actively studying/previewing on phone/tablet so 0 scroll needed) */}
      <div className={stage === 'topics' || stage === 'study' ? 'hidden xl:block' : ''}>
        <h2 className="font-display text-xl font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
          Key-point cards
        </h2>
        <p className="text-xs text-[var(--text-muted)] tabular-nums">
          Quick takeaways to skim before practicing · {totalLearnedAll} of {activeWorkspace.cards.length} learned
        </p>
      </div>

      {/* STAGE 1: TABLETOP CHAPTER DECKS */}
      {stage === 'table' && (
        <section className="space-y-4">
          {chapterDecks.length === 0 ? (
            <div className="glass-panel p-12 text-center space-y-3">
              <p className="text-sm font-medium text-[var(--text-primary)]">
                No cards yet
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                Add or import key-point cards in Question Bank to get started.
              </p>
              <button
                type="button"
                onClick={openCardsBank}
                className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium"
              >
                <Plus className="h-3.5 w-3.5" />
                Add cards in Question Bank
              </button>
            </div>
          ) : (
            <div className="glass-panel p-5 sm:p-6">
              <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2 text-xs text-[var(--text-muted)]">
                <span>Pick a chapter deck to choose topics and start reviewing</span>
                <span className="font-mono tabular-nums">
                  {chapterDecks.length} deck{chapterDecks.length === 1 ? '' : 's'}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {chapterDecks.map((deck) => {
                  const pct =
                    deck.cards.length > 0
                      ? Math.round((deck.learnedCount / deck.cards.length) * 100)
                      : 0;
                  return (
                    <ChapterDeckCard
                      key={deck.chapter}
                      title={deck.chapter}
                      stackCount={deck.cards.length}
                      total={Math.max(1, deck.cards.length)}
                      segments={[
                        {
                          key: 'learned',
                          value: deck.learnedCount,
                          colorVar: 'var(--state-mastered)',
                        },
                      ]}
                      percent={pct}
                      ringLabel="learned"
                      metaLine={`${deck.topics.length} topic${deck.topics.length === 1 ? '' : 's'} · ${deck.cards.length} card${deck.cards.length === 1 ? '' : 's'}`}
                      footerText={`${deck.learnedCount}/${deck.cards.length} learned`}
                      onClick={() => openChapterDeck(deck.chapter)}
                    />
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* STAGE 2: TOPIC MENU FOR SELECTED CHAPTER — viewport locked on mobile */}
      {stage === 'topics' && activeDeck && (
        <section className="flex flex-1 min-h-0 flex-col gap-3 xl:space-y-5 xl:block">
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setStage('table')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              All chapter decks
            </button>
            {chapterQuestionCount > 0 && (
              <button
                type="button"
                onClick={() =>
                  openRunSetup({ chapters: [activeDeck.chapter], label: activeDeck.chapter })
                }
                className="btn-glass inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <Play className="h-3.5 w-3.5" />
                Drill {activeDeck.chapter} ({chapterQuestionCount} Q)
              </button>
            )}
          </div>

          <div className="glass-panel flex flex-1 min-h-0 flex-col p-4 sm:p-6 space-y-3.5 sm:space-y-5">
            <div className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-[var(--glass-line)] pb-3 sm:pb-4">
              <div>
                <div className="text-xs text-[var(--text-muted)]">Chapter deck</div>
                <h3 className="font-display mt-0.5 text-xl sm:text-2xl font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
                  {activeDeck.chapter}
                </h3>
                <p className="mt-0.5 text-xs text-[var(--text-muted)] tabular-nums">
                  {activeDeck.learnedCount} of {activeDeck.cards.length} learned · {eligibleTopicCards.length} ready
                </p>
              </div>
              <button
                type="button"
                disabled={eligibleTopicCards.length === 0}
                onClick={() => startSessionWithCards(eligibleTopicCards)}
                className="btn-primary hidden xl:inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-sm font-medium whitespace-nowrap disabled:opacity-45"
              >
                Start reviewing ({eligibleTopicCards.length})
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedTopics(new Set(activeDeck.topics.map((t) => t.topic)))}
                  className="btn-glass rounded-full px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)]"
                >
                  Select all
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedTopics(new Set())}
                  className="btn-glass rounded-full px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)]"
                >
                  Clear
                </button>
              </div>

              <label className="inline-flex items-center gap-2 text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={unlearnedOnly}
                  onChange={(e) => setUnlearnedOnly(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[var(--stripe-accent)]"
                />
                Unlearned cards only
              </label>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto pr-0.5 grid grid-cols-1 gap-2 sm:grid-cols-2 content-start">
              {activeDeck.topics.map((t) => {
                const checked = selectedTopics.has(t.topic);
                const topicUnlearned = t.cards.length - t.learnedCount;
                return (
                  <button
                    key={t.topic}
                    type="button"
                    onClick={() => toggleTopic(t.topic)}
                    className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors ${
                      checked
                        ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border-base)] bg-[var(--bg-canvas)]/45 hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-md border ${
                          checked
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--cta-fg)]'
                            : 'border-[var(--border-strong)] bg-[var(--bg-surface)]'
                        }`}
                      >
                        {checked && <Check className="h-3 w-3" />}
                      </span>
                      <span className="truncate text-sm font-medium text-[var(--text-primary)]">
                        {t.topic}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      {unlearnedOnly
                        ? `${topicUnlearned} left`
                        : `${t.learnedCount}/${t.cards.length}`}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Collapsible browse / edit card list */}
            <div className="border-t border-[var(--glass-line)] pt-4">
              <button
                type="button"
                onClick={() => setShowManageList((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                {showManageList ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                Browse &amp; edit cards in {activeDeck.chapter} ({activeDeck.cards.length})
              </button>

              {showManageList && (
                <div className="mt-3 divide-y divide-[var(--border-hairline)] overflow-hidden rounded-xl border border-[var(--border-base)] bg-[var(--bg-canvas)]/40">
                  {activeDeck.cards.map((c) => (
                    <div
                      key={c.id}
                      className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 text-[11px] text-[var(--text-muted)]">
                          <span>{c.topic}</span>
                          {c.reviewedAt && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-[var(--state-mastered)]">Learned</span>
                            </>
                          )}
                        </div>
                        <p className="mt-0.5 text-[13px] text-[var(--text-primary)] line-clamp-2">
                          {c.point}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditCard(c)}
                          aria-label="Edit card"
                          className="p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(c)}
                          aria-label="Delete card"
                          className="p-1.5 text-[var(--text-muted)] hover:text-[var(--state-due)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* STAGE 3: QUIZLET-STYLE SWIPEABLE ONE-SIDED CARD RUNNER — viewport locked on mobile */}
      {stage === 'study' && activeCard && (
        <section className="mx-auto flex w-full max-w-2xl flex-1 min-h-0 flex-col justify-between gap-3 xl:block xl:space-y-5">
          <div className="space-y-2.5 shrink-0">
            <div className="flex items-center justify-between gap-3 text-xs">
              <button
                type="button"
                onClick={() => setStage('topics')}
                className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to topics
              </button>
              <div className="flex items-center gap-3 sm:gap-4 font-mono tabular-nums text-[11px]">
                <span className="text-[var(--state-learning)]">
                  Review: {stillLearningIds.length}
                </span>
                <span className="text-[var(--state-mastered)]">
                  Learned: {learnedIds.length}
                </span>
                <span className="text-[var(--text-muted)]">
                  {sessionCompleted + 1} / {sessionTotal}
                </span>
              </div>
            </div>

            <div className="h-2 w-full overflow-hidden rounded-full border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/80">
              <div
                className="progress-gloss h-full rounded-full bg-[var(--accent)] transition-all duration-200"
                style={{
                  width: `${sessionTotal > 0 ? Math.round((sessionCompleted / sessionTotal) * 100) : 0}%`,
                }}
              />
            </div>
          </div>

          {/* Stacked Swipeable Card */}
          <div className="relative flex-1 min-h-0 flex items-center pb-2 xl:block">
            <div className="relative w-full">
              {queueIds.length > 1 && (
                <>
                  {queueIds.length > 2 && (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-5 -bottom-0.5 top-5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/90"
                    />
                  )}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-2.5 bottom-1 top-2.5 rounded-2xl border border-[var(--border-base)] bg-[var(--bg-subtle)]/85 shadow-sm"
                  />
                </>
              )}
              <div
                key={activeCard.id}
                onPointerDown={handleCardPointerDown}
                onPointerMove={handleCardPointerMove}
                onPointerUp={handleCardPointerUp}
                onPointerCancel={handleCardPointerUp}
                style={
                  dragX !== 0 || isDragging
                    ? {
                        transform: `translate3d(${dragX}px, 0, 0) rotate(${(dragX * 0.045).toFixed(2)}deg)`,
                        transition: isDragging ? 'none' : 'transform 220ms cubic-bezier(0.16, 1, 0.3, 1)',
                      }
                    : undefined
                }
                className={`glass-panel relative flex min-h-[260px] sm:min-h-[300px] touch-pan-y select-none flex-col justify-between p-5 sm:p-10 ${
                  cardAnim === 'left'
                    ? 'animate-card-exit-left'
                    : cardAnim === 'right'
                    ? 'animate-card-exit-right'
                    : cardAnim === 'cycle'
                    ? 'animate-card-exit-cycle'
                    : dragX === 0 && !isDragging
                    ? 'animate-card-enter-stack'
                    : ''
                }`}
              >
                {/* Live directional swipe pill indicator */}
                {dragX > 22 && (
                  <div className="pointer-events-none absolute left-4 top-4 rounded-full border border-[var(--state-mastered)] bg-[var(--state-mastered-soft)] px-3 py-1 text-xs font-semibold text-[var(--state-mastered)]">
                    Learned
                  </div>
                )}
                {dragX < -22 && (
                  <div className="pointer-events-none absolute right-4 top-4 rounded-full border border-[var(--state-learning)] bg-[var(--state-learning-soft)] px-3 py-1 text-xs font-semibold text-[var(--state-learning)]">
                    Still learning
                  </div>
                )}

                <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                  <span className="truncate">
                    {activeCard.chapter} · {activeCard.topic}
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditCard(activeCard)}
                      aria-label="Edit card"
                      className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(activeCard)}
                      aria-label="Delete card"
                      className="p-1 text-[var(--text-muted)] hover:text-[var(--state-due)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="my-5 sm:my-8 flex-1 flex flex-col justify-center">
                  {activeCard.bullets && activeCard.bullets.length > 0 ? (
                    <ul className="space-y-2.5 text-[15px] leading-relaxed text-[var(--text-primary)] list-disc pl-5 sm:text-lg">
                      {activeCard.bullets.map((b, i) => (
                        <li key={i}>{b}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-lg font-medium leading-relaxed tracking-[-0.015em] text-[var(--text-primary)] sm:text-2xl text-balance">
                      {activeCard.point}
                    </p>
                  )}
                </div>

                <div className="text-center text-[11px] text-[var(--text-muted)]">
                  {queueIds.length > 1
                    ? `${queueIds.length} card${queueIds.length === 1 ? '' : 's'} left in this stack`
                    : 'Last card in this stack'}
                </div>
              </div>
            </div>
          </div>

          <div className="shrink-0 space-y-2">
            {/* Subtle swipe hint on phone/tablet instead of buttons */}
            <p className="text-center text-[11px] text-[var(--text-muted)] xl:hidden">
              Swipe left: Still learning · Swipe right: Learned
            </p>

            {/* Desktop 3-action control bar */}
            <div className="hidden xl:grid grid-cols-3 gap-2.5">
              <button
                type="button"
                onClick={() => performStudyAction('learning')}
                className="btn-glass flex items-center justify-center gap-2 py-3 text-xs sm:text-sm font-medium text-[var(--state-learning)]"
              >
                <kbd className="keycap hidden sm:inline-flex">←</kbd>
                <span>Still learning</span>
              </button>

              <button
                type="button"
                onClick={() => performStudyAction('cycle')}
                className="btn-glass flex items-center justify-center gap-2 py-3 text-xs sm:text-sm font-medium text-[var(--text-secondary)]"
              >
                <kbd className="keycap hidden sm:inline-flex">Space</kbd>
                <span>Cycle</span>
              </button>

              <button
                type="button"
                onClick={() => performStudyAction('learned')}
                className="btn-primary flex items-center justify-center gap-2 py-3 text-xs sm:text-sm font-medium"
              >
                <span>Learned</span>
                <kbd className="keycap hidden sm:inline-flex">→</kbd>
              </button>
            </div>

            {history.length > 0 && (
              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={handleUndo}
                  className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  Undo last card
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* STAGE 4: SESSION COMPLETE */}
      {stage === 'done' && (
        <section className="mx-auto max-w-xl glass-panel p-6 sm:p-9 text-center space-y-6">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--state-mastered)]">
              <CheckCircle2 className="h-4 w-4" />
              Stack finished
            </div>
            <h3 className="font-display text-2xl font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
              {selectedChapter}
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Review any cards you marked still learning, pick more topics, or jump straight into chapter questions.
            </p>
          </div>

          <div className="grid grid-cols-2 divide-x divide-[var(--glass-line)] overflow-hidden rounded-xl border border-[var(--glass-line)] bg-[var(--bg-canvas)]/45">
            <div className="p-4">
              <div className="text-[11px] text-[var(--text-muted)]">Learned</div>
              <div className="mt-1 font-display text-3xl font-semibold tabular-nums text-[var(--state-mastered)]">
                {learnedIds.length}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] text-[var(--text-muted)]">Still learning</div>
              <div className="mt-1 font-display text-3xl font-semibold tabular-nums text-[var(--state-learning)]">
                {stillLearningIds.length}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:justify-center">
            {stillLearningIds.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const missed = stillLearningIds
                    .map((id) => cardsById.get(id))
                    .filter(Boolean) as KeyPointCard[];
                  startSessionWithCards(missed);
                }}
                className="btn-glass inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-[var(--state-learning)]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Review still learning ({stillLearningIds.length})
              </button>
            )}

            <button
              type="button"
              onClick={() => setStage('topics')}
              className="btn-glass inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-[var(--text-primary)]"
            >
              Choose more topics
            </button>

            <button
              type="button"
              onClick={() => setStage('table')}
              className="btn-glass inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium text-[var(--text-secondary)]"
            >
              All chapter decks
            </button>

            {(() => {
              const flow = readChapterFlow();
              const matchesFlow = flow && flow.chapter === selectedChapter;
              const nextStep = matchesFlow ? getNextChapterFlowStep(flow, 'cards') : null;
              const hasMcq =
                isModeEnabled(activeWorkspace.settings, 'mcq') && chapterQuestionCount > 0;
              const hasFrq =
                isModeEnabled(activeWorkspace.settings, 'frq') &&
                (activeWorkspace.frqPrompts || []).some(
                  (p) => (p.chapter || 'Unsorted') === selectedChapter
                );

              if (nextStep === 'mcq' && hasMcq) {
                return (
                  <button
                    type="button"
                    onClick={() => {
                      writeChapterFlow({ ...flow!, currentStep: 'mcq' });
                      startRun({
                        mode: 'targeted',
                        count: 'all',
                        chapters: [selectedChapter],
                        prioritizeUnmastered: true,
                        label: selectedChapter,
                      });
                    }}
                    className="btn-primary inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-medium"
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                    Continue to {STUDY_MODE_META.mcq.label}
                  </button>
                );
              }

              if (nextStep === 'frq' && hasFrq) {
                return (
                  <button
                    type="button"
                    onClick={() => {
                      writeChapterFlow({ ...flow!, currentStep: 'frq' });
                      try {
                        window.sessionStorage.setItem(
                          'osmosis:frqLaunch',
                          JSON.stringify({ chapters: [selectedChapter], count: 'all' })
                        );
                      } catch {
                        // ignore storage errors
                      }
                      setView('frq');
                    }}
                    className="btn-primary inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-medium"
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                    Continue to {STUDY_MODE_META.frq.label}
                  </button>
                );
              }

              return hasMcq ? (
                <button
                  type="button"
                  onClick={() =>
                    openRunSetup({ chapters: [selectedChapter], label: selectedChapter })
                  }
                  className="btn-primary inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-medium"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Drill {selectedChapter} questions
                </button>
              ) : null;
            })()}
          </div>
        </section>
      )}

      {/* Add / Edit Card Modal */}
      <Modal
        open={addOpen}
        onClose={() => {
          setAddOpen(false);
          setEditingCard(null);
        }}
        title={editingCard ? 'Edit key-point card' : 'Add key-point card'}
        description="Write a crisp takeaway. Use multiple lines if you want bullet points on the card."
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => {
                setAddOpen(false);
                setEditingCard(null);
              }}
              className="btn-glass px-3.5 py-2 text-sm font-medium text-[var(--text-secondary)]"
            >
              Cancel
            </button>
            <button type="submit" form="add-card-form" className="btn-primary px-4 py-2 text-sm">
              {editingCard ? 'Save changes' : 'Save card'}
            </button>
          </>
        }
      >
        <form id="add-card-form" onSubmit={handleSaveCard} className="space-y-3.5">
          <label className="block text-sm font-medium text-[var(--text-secondary)]">
            Chapter
            <input
              type="text"
              value={newChapter}
              onChange={(e) => setNewChapter(e.target.value)}
              placeholder="e.g. Cell Biology"
              className="glass-input mt-1 w-full px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-sm font-medium text-[var(--text-secondary)]">
            Topic
            <input
              type="text"
              value={newTopic}
              onChange={(e) => setNewTopic(e.target.value)}
              placeholder="e.g. Membranes & Transport"
              className="glass-input mt-1 w-full px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-sm font-medium text-[var(--text-secondary)]">
            Key takeaway
            <textarea
              data-autofocus
              required
              rows={5}
              value={newContent}
              onChange={(e) => setNewContent(e.target.value)}
              placeholder="One crisp idea worth retaining (or put one bullet per line)..."
              className="glass-input mt-1 w-full px-3 py-2 text-sm"
            />
          </label>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete key-point card"
        message={`Delete "${deleteTarget?.point.slice(0, 60) || ''}..."?`}
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          if (deleteTarget) {
            const removedId = deleteTarget.id;
            mutateActiveWorkspace((ws) => ({
              ...ws,
              cards: ws.cards.filter((c) => c.id !== removedId),
            }));
            setQueueIds((prev) => {
              const next = prev.filter((id) => id !== removedId);
              if (stage === 'study' && next.length === 0) setStage('done');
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
