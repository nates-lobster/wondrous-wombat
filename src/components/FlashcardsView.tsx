import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Pencil,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import type { CardKind, KeyPointCard } from '../core/types';
import { validateCardImport } from '../core/validators';
import { FLASHCARD_AUTHORING_SCHEMA } from '../core/seed';
import { useOsmosis } from '../context/OsmosisContext';
import { useToast } from './ui/ToastProvider';
import { Modal } from './ui/Modal';
import { ConfirmDialog } from './ui/ConfirmDialog';

export function FlashcardsView() {
  const {
    activeWorkspace,
    mutateActiveWorkspace,
    cardsFilterLink,
    consumeCardsFilterLink,
  } = useOsmosis();
  const { pushToast } = useToast();

  const [chapterFilter, setChapterFilter] = useState('');
  const [topicFilter, setTopicFilter] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | CardKind>('all');
  const [cursor, setCursor] = useState(0);

  const [addOpen, setAddOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<KeyPointCard | null>(null);
  const [newChapter, setNewChapter] = useState('');
  const [newTopic, setNewTopic] = useState('');
  const [newPoint, setNewPoint] = useState('');
  const [newKind, setNewKind] = useState<CardKind>('keypoint');
  const [newBulletsText, setNewBulletsText] = useState('');

  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [importErrors, setImportErrors] = useState<string[]>([]);

  const [deleteTarget, setDeleteTarget] = useState<KeyPointCard | null>(null);
  const [replaceConfirmOpen, setReplaceConfirmOpen] = useState(false);
  const [pendingImportCards, setPendingImportCards] = useState<KeyPointCard[]>([]);

  // Apply cross-view deep-link filter when arriving from Dashboard, Study leech alert, or Statistics
  useEffect(() => {
    if (!cardsFilterLink) return;
    setChapterFilter(cardsFilterLink.chapter);
    setTopicFilter(cardsFilterLink.topic);
    setCursor(0);
    consumeCardsFilterLink();
  }, [cardsFilterLink, consumeCardsFilterLink]);

  const chapters = useMemo(
    () => Array.from(new Set(activeWorkspace.cards.map((c) => c.chapter || 'Unsorted'))).sort(),
    [activeWorkspace.cards]
  );

  const topics = useMemo(() => {
    const base = chapterFilter
      ? activeWorkspace.cards.filter((c) => (c.chapter || 'Unsorted') === chapterFilter)
      : activeWorkspace.cards;
    return Array.from(new Set(base.map((c) => c.topic || 'General'))).sort();
  }, [activeWorkspace.cards, chapterFilter]);

  const filtered = useMemo(() => {
    return activeWorkspace.cards.filter((c) => {
      if (chapterFilter && (c.chapter || 'Unsorted') !== chapterFilter) return false;
      if (topicFilter && (c.topic || 'General') !== topicFilter) return false;
      if (kindFilter !== 'all' && (c.cardKind || 'keypoint') !== kindFilter) return false;
      return true;
    });
  }, [activeWorkspace.cards, chapterFilter, topicFilter, kindFilter]);

  useEffect(() => {
    if (cursor >= filtered.length && filtered.length > 0) setCursor(filtered.length - 1);
    else if (filtered.length === 0) setCursor(0);
  }, [filtered.length, cursor]);

  const activeCard = filtered[cursor] || null;
  const reviewedCount = filtered.filter((c) => Boolean(c.reviewedAt)).length;

  useEffect(() => {
    if (!filtered.length || addOpen || importOpen || deleteTarget) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCursor((c) => (c - 1 + filtered.length) % filtered.length);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCursor((c) => (c + 1) % filtered.length);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [filtered.length, addOpen, importOpen, deleteTarget]);

  const toggleReviewed = (card: KeyPointCard) => {
    const nextStamp = card.reviewedAt ? null : new Date().toISOString();
    mutateActiveWorkspace((ws) => ({
      ...ws,
      cards: ws.cards.map((c) => (c.id === card.id ? { ...c, reviewedAt: nextStamp } : c)),
    }));
  };

  const openEditCard = (card: KeyPointCard) => {
    setEditingCard(card);
    setNewChapter(card.chapter);
    setNewTopic(card.topic);
    setNewPoint(card.point);
    setNewKind(card.cardKind || 'keypoint');
    setNewBulletsText((card.bullets || []).join('\n'));
    setAddOpen(true);
  };

  const handleSaveCard = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPoint.trim() && !newBulletsText.trim()) return;
    const now = new Date().toISOString();
    const bullets = newBulletsText
      .split('\n')
      .map((s) => s.replace(/^[-•*]\s*/, '').trim())
      .filter(Boolean)
      .slice(0, 6);
    const pointText = newPoint.trim() || bullets.join(' · ');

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
                cardKind: newKind,
                bullets: bullets.length > 0 ? bullets : undefined,
                updatedAt: now,
              }
            : c
        ),
      }));
      pushToast('Card updated', 'success');
    } else {
      const card: KeyPointCard = {
        id: `card-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        chapter: newChapter.trim() || chapterFilter || 'Unsorted',
        topic: newTopic.trim() || topicFilter || 'General',
        point: pointText,
        cardKind: newKind,
        bullets: bullets.length > 0 ? bullets : undefined,
        reviewedAt: null,
        updatedAt: now,
      };
      mutateActiveWorkspace((ws) => ({ ...ws, cards: [...ws.cards, card] }));
      pushToast(newKind === 'gist' ? 'Topic brief added' : 'Key-point card added', 'success');
    }
    setEditingCard(null);
    setNewPoint('');
    setNewBulletsText('');
    setNewKind('keypoint');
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
    if (res.errors.length > 0 && res.items.length === 0) {
      setImportErrors(res.errors);
      return;
    }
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

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6">
      {/* Header controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">Key-point cards</h2>
          <p className="text-xs text-[var(--text-muted)] tabular-nums">
            Concise one-sided takeaways · {reviewedCount} of {filtered.length} marked reviewed
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportCardsJson}
            className="btn-glass inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--text-secondary)]"
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="btn-glass inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[var(--text-secondary)]"
          >
            <Upload className="h-3.5 w-3.5" />
            Import JSON
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingCard(null);
              setNewChapter(chapterFilter);
              setNewTopic(topicFilter);
              setNewPoint('');
              setNewKind('keypoint');
              setNewBulletsText('');
              setAddOpen(true);
            }}
            className="btn-primary inline-flex items-center gap-1.5 px-3.5 py-2 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            Add card
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <select
          value={chapterFilter}
          aria-label="Filter cards by chapter"
          onChange={(e) => {
            setChapterFilter(e.target.value);
            setTopicFilter('');
            setCursor(0);
          }}
          className="glass-input px-3 py-2 text-sm"
        >
          <option value="">All chapters ({chapters.length})</option>
          {chapters.map((ch) => (
            <option key={ch} value={ch}>
              {ch}
            </option>
          ))}
        </select>

        <select
          value={topicFilter}
          aria-label="Filter cards by topic"
          onChange={(e) => {
            setTopicFilter(e.target.value);
            setCursor(0);
          }}
          className="glass-input px-3 py-2 text-sm"
        >
          <option value="">All topics ({topics.length})</option>
          {topics.map((tp) => (
            <option key={tp} value={tp}>
              {tp}
            </option>
          ))}
        </select>

        <div className="inline-flex rounded-lg border border-[var(--glass-line)] bg-[var(--bg-canvas)]/45 p-0.5 text-xs">
          {([
            { id: 'all', label: 'All' },
            { id: 'keypoint', label: 'Key points' },
            { id: 'gist', label: 'Topic briefs' },
          ] as Array<{ id: 'all' | CardKind; label: string }>).map((k) => (
            <button
              key={k.id}
              type="button"
              onClick={() => {
                setKindFilter(k.id);
                setCursor(0);
              }}
              className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                kindFilter === k.id
                  ? 'bg-[var(--accent-soft)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-secondary)]'
              }`}
            >
              {k.label}
            </button>
          ))}
        </div>

        {(chapterFilter || topicFilter) && (
          <button
            type="button"
            onClick={() => {
              setChapterFilter('');
              setTopicFilter('');
              setCursor(0);
            }}
            className="text-xs font-medium text-[var(--accent-text)] hover:underline"
          >
            Clear filters
          </button>
        )}
      </div>

      {/* Focused one-sided preview stage */}
      {!activeCard ? (
        <div className="glass-panel rounded-2xl p-10 text-center text-sm text-[var(--text-muted)]">
          No key-point cards match this filter.
        </div>
      ) : (
        <section className="glass-panel rounded-2xl p-6 sm:p-9">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
            <span>
              {activeCard.chapter} · {activeCard.topic}
            </span>
            <span className="font-mono text-[11px] tabular-nums">
              {cursor + 1} / {filtered.length} · {activeCard.id}
            </span>
          </div>

          {activeCard.cardKind === 'gist' && activeCard.bullets && activeCard.bullets.length > 0 ? (
            <ul className="mt-6 min-h-[120px] space-y-2.5 text-[15.5px] leading-relaxed text-[var(--text-primary)] list-disc pl-5">
              {activeCard.bullets.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-6 min-h-[120px] text-lg font-medium leading-relaxed tracking-[-0.01em] text-[var(--text-primary)] sm:text-[21px]">
              {activeCard.point}
            </p>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => toggleReviewed(activeCard)}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  activeCard.reviewedAt
                    ? 'border-[var(--state-mastered)]/50 bg-[var(--state-mastered-soft)] text-[var(--state-mastered)]'
                    : 'btn-glass text-[var(--text-secondary)]'
                }`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {activeCard.reviewedAt ? 'Reviewed' : 'Mark reviewed'}
              </button>
              <button
                type="button"
                onClick={() => openEditCard(activeCard)}
                aria-label="Edit card"
                className="btn-glass inline-flex h-8 w-8 items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <Pencil className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setDeleteTarget(activeCard)}
                aria-label="Delete key-point card"
                className="btn-glass inline-flex h-8 w-8 items-center justify-center text-[var(--text-muted)] hover:text-[var(--state-due)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <span className="hidden items-center gap-1 text-[11px] text-[var(--text-muted)] sm:inline-flex mr-1">
                <kbd className="keycap">←</kbd>
                <kbd className="keycap">→</kbd>
              </span>
              <button
                type="button"
                aria-label="Previous card"
                onClick={() => setCursor((c) => (c - 1 + filtered.length) % filtered.length)}
                className="btn-glass inline-flex h-8 w-8 items-center justify-center text-[var(--text-secondary)]"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Next card"
                onClick={() => setCursor((c) => (c + 1) % filtered.length)}
                className="btn-glass inline-flex h-8 w-8 items-center justify-center text-[var(--text-secondary)]"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Compact card index */}
      {filtered.length > 0 && (
        <div className="glass-panel overflow-hidden rounded-2xl divide-y divide-[var(--border-hairline)]">
          {filtered.map((c, idx) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCursor(idx)}
              className={`flex w-full items-start justify-between gap-3 px-4 py-3 text-left text-sm transition-colors ${
                idx === cursor
                  ? 'bg-[var(--bg-hover)]/85 shadow-[inset_2px_0_0_var(--stripe-accent)]'
                  : 'hover:bg-[var(--bg-hover)]/45'
              }`}
            >
              <div className="min-w-0">
                <div className="text-[11px] text-[var(--text-muted)]">
                  {c.chapter} · {c.topic}
                </div>
                <p className="mt-0.5 text-[var(--text-primary)] line-clamp-2">{c.point}</p>
              </div>
              {c.reviewedAt && (
                <CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-[var(--state-mastered)]" />
              )}
            </button>
          ))}
        </div>
      )}

      {/* Add / Edit Card Modal */}
      <Modal
        open={addOpen}
        onClose={() => {
          setAddOpen(false);
          setEditingCard(null);
        }}
        title={editingCard ? 'Edit card' : 'Add key-point card'}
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
            <button
              type="submit"
              form="add-card-form"
              className="btn-primary px-4 py-2 text-sm"
            >
              {editingCard ? 'Save changes' : 'Save card'}
            </button>
          </>
        }
      >
        <form id="add-card-form" onSubmit={handleSaveCard} className="space-y-3.5">
          <div className="inline-flex rounded-lg border border-[var(--glass-line)] bg-[var(--bg-canvas)]/45 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setNewKind('keypoint')}
              className={`rounded-md px-3 py-1 font-medium ${
                newKind === 'keypoint' ? 'bg-[var(--accent-soft)] text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
              }`}
            >
              Key point
            </button>
            <button
              type="button"
              onClick={() => setNewKind('gist')}
              className={`rounded-md px-3 py-1 font-medium ${
                newKind === 'gist' ? 'bg-[var(--accent-soft)] text-[var(--text-primary)]' : 'text-[var(--text-muted)]'
              }`}
            >
              Topic brief (3–5 bullets)
            </button>
          </div>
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
          {newKind === 'gist' ? (
            <label className="block text-sm font-medium text-[var(--text-secondary)]">
              Summary bullets (one per line)
              <textarea
                data-autofocus
                required
                rows={5}
                value={newBulletsText}
                onChange={(e) => setNewBulletsText(e.target.value)}
                placeholder={'Core mechanism\nKey exception\nExam pitfall'}
                className="glass-input mt-1 w-full px-3 py-2 text-sm"
              />
            </label>
          ) : (
            <label className="block text-sm font-medium text-[var(--text-secondary)]">
              Key takeaway
              <textarea
                data-autofocus
                required
                rows={4}
                value={newPoint}
                onChange={(e) => setNewPoint(e.target.value)}
                placeholder="One crisp idea worth retaining..."
                className="glass-input mt-1 w-full px-3 py-2 text-sm"
              />
            </label>
          )}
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
            <div className="rounded-lg border border-[var(--state-due)]/35 bg-[var(--state-due-soft)] p-3 text-xs text-[var(--state-due)] space-y-1">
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
            mutateActiveWorkspace((ws) => ({
              ...ws,
              cards: ws.cards.filter((c) => c.id !== deleteTarget.id),
            }));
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
