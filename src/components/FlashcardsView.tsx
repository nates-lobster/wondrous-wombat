import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import type { KeyPointCard } from '../core/types';
import { validateCardImport } from '../core/validators';
import { FLASHCARD_AUTHORING_SCHEMA } from '../core/seed';
import { useOsmosis } from '../context/OsmosisContext';
import { useToast } from './ui/ToastProvider';
import { Modal } from './ui/Modal';
import { ConfirmDialog } from './ui/ConfirmDialog';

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

  // Add / edit modal
  const [addOpen, setAddOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<KeyPointCard | null>(null);
  const [newChapter, setNewChapter] = useState('');
  const [newTopic, setNewTopic] = useState('');
  const [newContent, setNewContent] = useState('');

  // Import modal
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importErrors, setImportErrors] = useState<string[]>([]);

  const [deleteTarget, setDeleteTarget] = useState<KeyPointCard | null>(null);
  const [replaceConfirmOpen, setReplaceConfirmOpen] = useState(false);
  const [pendingImportCards, setPendingImportCards] = useState<KeyPointCard[]>([]);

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
    if (stage !== 'study' || !activeCard || addOpen || importOpen || deleteTarget) return;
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
  }, [stage, activeCard, addOpen, importOpen, deleteTarget, performStudyAction, handleUndo]);

  const toggleTopic = (topic: string) => {
    setSelectedTopics((prev) => {
      const next = new Set(prev);
      if (next.has(topic)) next.delete(topic);
      else next.add(topic);
      return next;
    });
  };

  const openAddCard = () => {
    setEditingCard(null);
    setNewChapter(selectedChapter || '');
    setNewTopic(selectedTopics.size === 1 ? Array.from(selectedTopics)[0] : '');
    setNewContent('');
    setAddOpen(true);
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

  const exportCardsJson = () => {
    const payload = {
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      workspaceName: activeWorkspace.name,
      cards: activeWorkspace.cards,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `osmosis-cards-${activeWorkspace.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(`Exported ${activeWorkspace.cards.length} cards.`, 'success');
  };

  const commitCardImport = (cards: KeyPointCard[], mode: 'merge' | 'replace') => {
    mutateActiveWorkspace((ws) => {
      if (mode === 'replace') return { ...ws, cards };
      const byId = new Map(ws.cards.map((c) => [c.id, c]));
      for (const c of cards) byId.set(c.id, c);
      return { ...ws, cards: Array.from(byId.values()) };
    });
    setImportOpen(false);
    setImportText('');
    setImportErrors([]);
    pushToast(`Imported ${cards.length} key-point card${cards.length === 1 ? '' : 's'}`, 'success');
  };

  const handleValidateImport = () => {
    const existingIds = new Set(activeWorkspace.cards.map((c) => c.id));
    const res = validateCardImport(importText, existingIds);
    if (res.errors.length > 0) {
      setImportErrors(res.errors);
      return;
    }
    setImportErrors([]);
    if (importMode === 'replace') {
      setPendingImportCards(res.items);
      setReplaceConfirmOpen(true);
    } else {
      commitCardImport(res.items, 'merge');
    }
  };

  const totalLearnedAll = activeWorkspace.cards.filter((c) => Boolean(c.reviewedAt)).length;
  const sessionTotal = learnedIds.length + stillLearningIds.length + queueIds.length;
  const sessionCompleted = learnedIds.length + stillLearningIds.length;
  const chapterQuestionCount = selectedChapter
    ? activeWorkspace.questions.filter((q) => (q.chapter || 'Unsorted') === selectedChapter).length
    : 0;

  return (
    <div className="animate-osmosis-in mx-auto max-w-5xl space-y-6 p-4 sm:p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            Key-point cards
          </h2>
          <p className="text-xs text-[var(--text-muted)] tabular-nums">
            One-sided takeaways you skim before drilling · {totalLearnedAll} of {activeWorkspace.cards.length} learned
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportCardsJson}
            className="btn-glass inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--text-secondary)] whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="btn-glass inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--text-secondary)] whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" />
            Import JSON
          </button>
          <button
            type="button"
            onClick={openAddCard}
            className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" />
            Add card
          </button>
        </div>
      </div>

      {/* STAGE 1: TABLETOP CHAPTER DECKS */}
      {stage === 'table' && (
        <section className="space-y-4">
          {chapterDecks.length === 0 ? (
            <div className="glass-panel p-12 text-center space-y-3">
              <p className="text-sm font-medium text-[var(--text-primary)]">
                No decks on the table yet
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                Add a key-point card or import JSON to lay out your first chapter deck.
              </p>
              <button
                type="button"
                onClick={openAddCard}
                className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium"
              >
                <Plus className="h-3.5 w-3.5" />
                Add first card
              </button>
            </div>
          ) : (
            <div className="tactile-track p-5 sm:p-7">
              <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2 text-xs text-[var(--text-muted)]">
                <span>Pick a chapter deck to choose topics and start reviewing</span>
                <span className="font-mono tabular-nums">
                  {chapterDecks.length} deck{chapterDecks.length === 1 ? '' : 's'}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {chapterDecks.map((deck) => {
                  const pct =
                    deck.cards.length > 0
                      ? Math.round((deck.learnedCount / deck.cards.length) * 100)
                      : 0;
                  return (
                    <button
                      key={deck.chapter}
                      type="button"
                      onClick={() => openChapterDeck(deck.chapter)}
                      className="group relative text-left pt-2 pr-2 pb-2"
                    >
                      {/* Stacked physical cards underneath */}
                      {deck.cards.length > 1 && (
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-1.5 bottom-0.5 top-3.5 translate-x-1.5 border border-[var(--border-base)] bg-[var(--bg-elevated)] transition-transform duration-150 group-hover:translate-x-2.5 group-hover:translate-y-0.5"
                        />
                      )}
                      {deck.cards.length > 2 && (
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-x-0.5 bottom-1 top-2.5 translate-x-1 border border-[var(--border-strong)] bg-[var(--bg-surface)] transition-transform duration-150 group-hover:translate-x-1.5"
                        />
                      )}

                      {/* Top card face */}
                      <div className="glass-interactive relative flex h-44 flex-col justify-between p-5 transition-transform duration-150 group-hover:-translate-y-0.5">
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-[11px] text-[var(--text-muted)] tabular-nums">
                            {deck.topics.length} topic{deck.topics.length === 1 ? '' : 's'}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-[var(--text-secondary)]">
                            {deck.cards.length} card{deck.cards.length === 1 ? '' : 's'}
                          </span>
                        </div>

                        <h3 className="font-display text-lg font-semibold leading-snug tracking-[-0.02em] text-[var(--text-primary)] group-hover:text-[var(--accent-text)] transition-colors line-clamp-2">
                          {deck.chapter}
                        </h3>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] tabular-nums">
                            <span>{deck.learnedCount}/{deck.cards.length} learned</span>
                            <span className="font-mono">{pct}%</span>
                          </div>
                          <div className="h-1.5 w-full overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-canvas)]">
                            <div
                              className="h-full bg-[var(--state-mastered)] transition-all duration-200"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* STAGE 2: TOPIC MENU FOR SELECTED CHAPTER */}
      {stage === 'topics' && activeDeck && (
        <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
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
                className="btn-glass inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                <Play className="h-3.5 w-3.5" />
                Drill {activeDeck.chapter} ({chapterQuestionCount} Q)
              </button>
            )}
          </div>

          <div className="glass-panel p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--glass-line)] pb-4">
              <div>
                <div className="text-xs text-[var(--text-muted)]">Chapter deck</div>
                <h3 className="font-display mt-0.5 text-2xl font-semibold tracking-[-0.025em] text-[var(--text-primary)]">
                  {activeDeck.chapter}
                </h3>
                <p className="mt-1 text-xs text-[var(--text-muted)] tabular-nums">
                  {activeDeck.learnedCount} of {activeDeck.cards.length} learned · Choose which topics to study
                </p>
              </div>
              <button
                type="button"
                disabled={eligibleTopicCards.length === 0}
                onClick={() => startSessionWithCards(eligibleTopicCards)}
                className="btn-primary inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium whitespace-nowrap disabled:opacity-45"
              >
                Start reviewing ({eligibleTopicCards.length})
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedTopics(new Set(activeDeck.topics.map((t) => t.topic)))}
                  className="btn-glass px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)]"
                >
                  Select all
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedTopics(new Set())}
                  className="btn-glass px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)]"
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

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {activeDeck.topics.map((t) => {
                const checked = selectedTopics.has(t.topic);
                const topicUnlearned = t.cards.length - t.learnedCount;
                return (
                  <button
                    key={t.topic}
                    type="button"
                    onClick={() => toggleTopic(t.topic)}
                    className={`flex items-center justify-between gap-3 border px-3.5 py-3 text-left transition-colors ${
                      checked
                        ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
                        : 'border-[var(--border-base)] bg-[var(--bg-canvas)]/45 hover:bg-[var(--bg-subtle)]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`flex h-4 w-4 shrink-0 items-center justify-center border ${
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
                <div className="mt-3 divide-y divide-[var(--border-hairline)] border border-[var(--border-base)] bg-[var(--bg-canvas)]/40">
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

      {/* STAGE 3: QUIZLET-STYLE ONE-SIDED CARD RUNNER */}
      {stage === 'study' && activeCard && (
        <section className="mx-auto max-w-2xl space-y-5">
          <div className="flex items-center justify-between gap-3 text-xs">
            <button
              type="button"
              onClick={() => setStage('topics')}
              className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to topics
            </button>
            <div className="flex items-center gap-4 font-mono tabular-nums text-[11px]">
              <span className="text-[var(--state-learning)]">
                Still learning: {stillLearningIds.length}
              </span>
              <span className="text-[var(--state-mastered)]">
                Learned: {learnedIds.length}
              </span>
              <span className="text-[var(--text-muted)]">
                {sessionCompleted + 1} / {sessionTotal}
              </span>
            </div>
          </div>

          <div className="h-1.5 w-full overflow-hidden border border-[var(--border-base)] bg-[var(--bg-canvas)]">
            <div
              className="h-full bg-[var(--accent)] transition-all duration-200"
              style={{
                width: `${sessionTotal > 0 ? Math.round((sessionCompleted / sessionTotal) * 100) : 0}%`,
              }}
            />
          </div>

          {/* Stacked one-sided card */}
          <div className="relative pb-3">
            {queueIds.length > 1 && (
              <>
                {queueIds.length > 2 && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-5 -bottom-0.5 top-5 border border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
                  />
                )}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-2.5 bottom-1 top-2.5 border border-[var(--border-base)] bg-[var(--bg-subtle)]"
                />
              </>
            )}
            <div
              key={activeCard.id}
              className={`glass-panel relative flex min-h-[290px] flex-col justify-between p-6 sm:p-10 ${
                cardAnim === 'left'
                  ? 'animate-card-exit-left'
                  : cardAnim === 'right'
                  ? 'animate-card-exit-right'
                  : cardAnim === 'cycle'
                  ? 'animate-card-exit-cycle'
                  : 'animate-card-enter-stack'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                <span>
                  {activeCard.chapter} · {activeCard.topic}
                </span>
                <div className="flex items-center gap-1">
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

              <div className="my-8 flex-1 flex flex-col justify-center">
                {activeCard.bullets && activeCard.bullets.length > 0 ? (
                  <ul className="space-y-3 text-base leading-relaxed text-[var(--text-primary)] list-disc pl-5 sm:text-lg">
                    {activeCard.bullets.map((b, i) => (
                      <li key={i}>{b}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xl font-medium leading-relaxed tracking-[-0.015em] text-[var(--text-primary)] sm:text-2xl text-balance">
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

          {/* Quizlet-style 3-action control bar */}
          <div className="grid grid-cols-3 gap-2.5">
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

          <div className="grid grid-cols-2 divide-x divide-[var(--glass-line)] border border-[var(--glass-line)] bg-[var(--bg-canvas)]/45">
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

            {chapterQuestionCount > 0 && (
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
            )}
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

      {/* Import Cards JSON Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import key-point cards (JSON)"
        description="Accepts an array or { cards: [] }. Supports point, keyPoint, or content aliases."
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setImportOpen(false)}
              className="btn-glass px-3.5 py-2 text-sm font-medium text-[var(--text-secondary)]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleValidateImport}
              disabled={!importText.trim()}
              className="btn-primary px-4 py-2 text-sm"
            >
              Validate &amp; import
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex items-center gap-4 text-sm text-[var(--text-secondary)]">
            <label className="inline-flex items-center gap-2">
              <input
                type="radio"
                name="card-import-mode"
                checked={importMode === 'merge'}
                onChange={() => setImportMode('merge')}
                className="accent-[var(--stripe-accent)]"
              />
              Merge by ID
            </label>
            <label className="inline-flex items-center gap-2">
              <input
                type="radio"
                name="card-import-mode"
                checked={importMode === 'replace'}
                onChange={() => setImportMode('replace')}
                className="accent-[var(--stripe-accent)]"
              />
              Replace all cards
            </label>
          </div>
          <textarea
            rows={8}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder={JSON.stringify(FLASHCARD_AUTHORING_SCHEMA, null, 2)}
            className="glass-input w-full p-3 font-mono text-xs"
          />
          {importErrors.length > 0 && (
            <div className="border border-[var(--state-due)]/35 bg-[var(--state-due-soft)] p-3 text-xs text-[var(--state-due)] space-y-1">
              {importErrors.map((err, i) => (
                <div key={i}>• {err}</div>
              ))}
            </div>
          )}
        </div>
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

      <ConfirmDialog
        open={replaceConfirmOpen}
        title="Replace all cards"
        message={`Replace all ${activeWorkspace.cards.length} existing cards with the ${pendingImportCards.length} imported card(s)?`}
        confirmLabel="Replace all"
        destructive
        onConfirm={() => {
          commitCardImport(pendingImportCards, 'replace');
          setReplaceConfirmOpen(false);
        }}
        onCancel={() => setReplaceConfirmOpen(false)}
      />
    </div>
  );
}
