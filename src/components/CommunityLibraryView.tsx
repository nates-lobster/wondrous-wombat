import React, { useMemo, useState } from 'react';
import {
  Check,
  Coins,
  Copy,
  Globe,
  Link2,
  Lock,
  Plus,
  Search,
  Server,
  Trash2,
} from 'lucide-react';
import { useOsmosis } from '../context/OsmosisContext';
import { useToast } from './ui/ToastProvider';
import { ConfirmDialog } from './ui/ConfirmDialog';

type LibraryTab = 'publish' | 'drafts' | 'browse';
type VisibilityMode = 'public_draft' | 'private';
type PricingMode = 'free' | 'tokens';

interface SharedLibraryDraft {
  id: string;
  workspaceId: string;
  workspaceName: string;
  title: string;
  description: string;
  visibility: VisibilityMode;
  includeMcqs: boolean;
  includeCards: boolean;
  includeFrqs: boolean;
  includeFigures: boolean;
  includedChapters: string[];
  heldBackChapters: string[];
  mcqCount: number;
  cardCount: number;
  frqCount: number;
  pricingMode: PricingMode;
  tokenPrice: number;
  creationCostCredits: number;
  paybackMultiplier: 1.5 | 2;
  postPaybackCreatorPct: number;
  createdAt: string;
  updatedAt: string;
}

const STORAGE_KEY = 'osmosis-shared-library-drafts-v1';

function readDrafts(): SharedLibraryDraft[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SharedLibraryDraft[]) : [];
  } catch {
    return [];
  }
}

function writeDrafts(drafts: SharedLibraryDraft[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(drafts));
  } catch {
    // ignore storage quota errors
  }
}

export function CommunityLibraryView() {
  const { activeWorkspace, openShareModal, user, shares } = useOsmosis();
  const { pushToast } = useToast();

  const [tab, setTab] = useState<LibraryTab>('publish');
  const [drafts, setDrafts] = useState<SharedLibraryDraft[]>(() => readDrafts());
  const [browseQuery, setBrowseQuery] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<SharedLibraryDraft | null>(null);

  // Publish form state (scoped to active workspace)
  const allChapters = useMemo(() => {
    const set = new Set<string>();
    for (const q of activeWorkspace.questions) set.add(q.chapter || 'Unsorted');
    for (const c of activeWorkspace.cards) set.add(c.chapter || 'Unsorted');
    for (const f of activeWorkspace.frqPrompts || []) set.add(f.chapter || 'Unsorted');
    return Array.from(set).sort();
  }, [activeWorkspace]);

  const [title, setTitle] = useState(activeWorkspace.name);
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<VisibilityMode>('public_draft');
  const [includeMcqs, setIncludeMcqs] = useState(true);
  const [includeCards, setIncludeCards] = useState(true);
  const [includeFrqs, setIncludeFrqs] = useState(true);
  const [includeFigures, setIncludeFigures] = useState(false);
  const [selectedChapters, setSelectedChapters] = useState<Set<string>>(() => new Set(allChapters));

  // Pricing & creator compensation draft model
  const [pricingMode, setPricingMode] = useState<PricingMode>('tokens');
  const [creationCostCredits, setCreationCostCredits] = useState<number>(20);
  const [paybackMultiplier, setPaybackMultiplier] = useState<1.5 | 2>(1.5);
  const [tokenPrice, setTokenPrice] = useState<number>(10);
  const [postPaybackCreatorPct, setPostPaybackCreatorPct] = useState<number>(70);

  // Keep default selection synced when workspace chapters change if empty
  const effectiveSelectedChapters = useMemo(() => {
    if (selectedChapters.size === 0 && allChapters.length > 0) return new Set<string>();
    const valid = new Set<string>();
    for (const ch of allChapters) {
      if (selectedChapters.has(ch)) valid.add(ch);
    }
    return valid;
  }, [allChapters, selectedChapters]);

  const chapterStats = useMemo(() => {
    const map = new Map<string, { mcqs: number; cards: number; frqs: number }>();
    for (const ch of allChapters) map.set(ch, { mcqs: 0, cards: 0, frqs: 0 });
    for (const q of activeWorkspace.questions) {
      const ch = q.chapter || 'Unsorted';
      const entry = map.get(ch);
      if (entry) entry.mcqs += 1;
    }
    for (const c of activeWorkspace.cards) {
      const ch = c.chapter || 'Unsorted';
      const entry = map.get(ch);
      if (entry) entry.cards += 1;
    }
    for (const f of activeWorkspace.frqPrompts || []) {
      const ch = f.chapter || 'Unsorted';
      const entry = map.get(ch);
      if (entry) entry.frqs += 1;
    }
    return map;
  }, [allChapters, activeWorkspace]);

  const includedCounts = useMemo(() => {
    let mcqs = 0;
    let cards = 0;
    let frqs = 0;
    for (const ch of effectiveSelectedChapters) {
      const s = chapterStats.get(ch);
      if (!s) continue;
      if (includeMcqs) mcqs += s.mcqs;
      if (includeCards) cards += s.cards;
      if (includeFrqs) frqs += s.frqs;
    }
    return { mcqs, cards, frqs, total: mcqs + cards + frqs };
  }, [effectiveSelectedChapters, chapterStats, includeMcqs, includeCards, includeFrqs]);

  // Creator compensation math
  const economics = useMemo(() => {
    const safeCost = Math.max(0, creationCostCredits);
    const safePrice = Math.max(1, tokenPrice);
    const paybackTarget = Math.round(safeCost * paybackMultiplier);
    const creatorSharePerUnlock = Math.max(0, Math.round(safePrice * (postPaybackCreatorPct / 100)));
    const platformSharePerUnlock = Math.max(0, safePrice - creatorSharePerUnlock);
    // During payback phase, creator receives 90% (10% processing reserve) until 150%-200% target is met
    const paybackCreatorPerUnlock = Math.max(1, Math.round(safePrice * 0.9));
    const unlocksToPayback =
      paybackTarget === 0 ? 0 : Math.ceil(paybackTarget / paybackCreatorPerUnlock);
    return {
      paybackTarget,
      paybackCreatorPerUnlock,
      creatorSharePerUnlock,
      platformSharePerUnlock,
      unlocksToPayback,
    };
  }, [creationCostCredits, paybackMultiplier, tokenPrice, postPaybackCreatorPct]);

  const toggleChapter = (ch: string) => {
    setSelectedChapters((prev) => {
      const next = new Set(prev);
      if (next.has(ch)) next.delete(ch);
      else next.add(ch);
      return next;
    });
  };

  const handleSaveDraft = (e: React.FormEvent) => {
    e.preventDefault();
    if (includedCounts.total === 0) {
      pushToast('Select at least one chapter and resource type to share.', 'warning');
      return;
    }
    const now = new Date().toISOString();
    const includedChapters = allChapters.filter((ch) => effectiveSelectedChapters.has(ch));
    const heldBackChapters = allChapters.filter((ch) => !effectiveSelectedChapters.has(ch));
    const entry: SharedLibraryDraft = {
      id: `lib-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      workspaceId: activeWorkspace.id,
      workspaceName: activeWorkspace.name,
      title: title.trim() || activeWorkspace.name,
      description: description.trim(),
      visibility,
      includeMcqs,
      includeCards,
      includeFrqs,
      includeFigures,
      includedChapters,
      heldBackChapters,
      mcqCount: includedCounts.mcqs,
      cardCount: includedCounts.cards,
      frqCount: includedCounts.frqs,
      pricingMode,
      tokenPrice: pricingMode === 'tokens' ? Math.max(1, tokenPrice) : 0,
      creationCostCredits: Math.max(0, creationCostCredits),
      paybackMultiplier,
      postPaybackCreatorPct,
      createdAt: now,
      updatedAt: now,
    };
    const next = [entry, ...drafts];
    setDrafts(next);
    writeDrafts(next);
    setDescription('');
    setTab('drafts');
    pushToast(
      visibility === 'private'
        ? 'Saved private sharing draft.'
        : 'Saved public Shared Library draft.',
      'success'
    );
  };

  const handleDeleteDraft = (item: SharedLibraryDraft) => {
    const next = drafts.filter((d) => d.id !== item.id);
    setDrafts(next);
    writeDrafts(next);
    pushToast('Removed draft listing', 'info');
  };

  const handleCopySummary = (item: SharedLibraryDraft) => {
    const lines = [
      `${item.title} (${item.visibility === 'private' ? 'Private' : 'Public Library Draft'})`,
      `Resources: ${item.mcqCount} MCQs · ${item.cardCount} Cards · ${item.frqCount} FRQs`,
      `Chapters included: ${item.includedChapters.join(', ') || 'None'}`,
      item.heldBackChapters.length > 0 ? `Held back: ${item.heldBackChapters.join(', ')}` : '',
      item.pricingMode === 'free'
        ? 'Pricing: Free'
        : `Pricing draft: ${item.tokenPrice} tokens · ${Math.round(item.paybackMultiplier * 100)}% payback (${Math.round(item.creationCostCredits * item.paybackMultiplier)} tokens) · ${item.postPaybackCreatorPct}/${100 - item.postPaybackCreatorPct} commission after`,
    ].filter(Boolean);
    void navigator.clipboard.writeText(lines.join('\n')).catch(() => {});
    pushToast('Draft summary copied', 'success');
  };

  const publicDrafts = useMemo(() => {
    const q = browseQuery.trim().toLowerCase();
    return drafts.filter((d) => {
      if (d.visibility !== 'public_draft') return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.description.toLowerCase().includes(q) ||
        d.includedChapters.some((ch) => ch.toLowerCase().includes(q))
      );
    });
  }, [drafts, browseQuery]);

  return (
    <div className="animate-osmosis-in mx-auto max-w-5xl space-y-6 p-4 sm:p-6 lg:p-8">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-xl font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
              Shared Library
            </h2>
            <span className="tag-rect text-[var(--state-learning)] border-[var(--state-learning)]/45 bg-[var(--state-learning-soft)]">
              Draft
            </span>
          </div>
          <p className="max-w-2xl text-xs leading-relaxed text-[var(--text-muted)]">
            Package workspaces selectively—choosing which chapters, MCQs, key-point cards, and FRQs to share or hold back—either as a private link or as a draft listing for the future public marketplace.
          </p>
        </div>

        <button
          type="button"
          onClick={openShareModal}
          className="btn-glass inline-flex items-center gap-2 self-start px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] whitespace-nowrap"
        >
          <Link2 className="h-3.5 w-3.5 text-[var(--accent-text)]" />
          Quick private link
        </button>
      </div>

      {/* Tabs */}
      <div className="tactile-track inline-flex w-full sm:w-auto gap-0.5 p-1">
        {(
          [
            ['publish', 'Prepare & share'],
            ['drafts', `My drafts (${drafts.length})`],
            ['browse', 'Browse library'],
          ] as Array<[LibraryTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            onClick={() => setTab(id)}
            className={`flex-1 sm:flex-none px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              tab === id
                ? 'tactile-thumb-accent'
                : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB 1: PREPARE & SHARE */}
      {tab === 'publish' && (
        <form onSubmit={handleSaveDraft} className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-7">
            {/* Listing info & visibility */}
            <section className="glass-panel p-5 space-y-4">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Listing details
                </h3>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Source workspace: <span className="font-medium text-[var(--text-secondary)]">{activeWorkspace.name}</span>. Your personal progress, history, and email are never included.
                </p>
              </div>

              <div className="tactile-track grid grid-cols-2 gap-1 p-1">
                <button
                  type="button"
                  onClick={() => setVisibility('public_draft')}
                  className={`flex items-center justify-center gap-2 py-2 text-xs font-medium transition-colors ${
                    visibility === 'public_draft'
                      ? 'tactile-thumb-accent'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Globe className="h-3.5 w-3.5" />
                  Public Library (draft)
                </button>
                <button
                  type="button"
                  onClick={() => setVisibility('private')}
                  className={`flex items-center justify-center gap-2 py-2 text-xs font-medium transition-colors ${
                    visibility === 'private'
                      ? 'tactile-thumb-accent'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Lock className="h-3.5 w-3.5" />
                  Private share
                </button>
              </div>

              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Title
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={100}
                  className="glass-input mt-1 w-full px-3 py-2 text-sm"
                />
              </label>

              <label className="block text-xs font-medium text-[var(--text-secondary)]">
                Description
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={320}
                  placeholder="What course, textbook, or exam does this cover?"
                  className="glass-input mt-1 w-full resize-none px-3 py-2 text-xs leading-relaxed"
                />
              </label>
            </section>

            {/* Selective resource & chapter picker */}
            <section className="glass-panel p-5 space-y-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    Choose what to share
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Uncheck any resource types or chapters you want to hold back privately.
                  </p>
                </div>
                <span className="font-mono text-[11px] tabular-nums text-[var(--accent-text)]">
                  {includedCounts.mcqs} Q · {includedCounts.cards} cards · {includedCounts.frqs} FRQ
                </span>
              </div>

              {/* Resource type switches */}
              <div className="divide-y divide-[var(--border-hairline)] border border-[var(--border-base)] bg-[var(--bg-canvas)]/35">
                {[
                  {
                    label: 'Multiple-choice questions',
                    count: activeWorkspace.questions.length,
                    value: includeMcqs,
                    set: setIncludeMcqs,
                  },
                  {
                    label: 'Key-point cards',
                    count: activeWorkspace.cards.length,
                    value: includeCards,
                    set: setIncludeCards,
                  },
                  {
                    label: 'FRQ prompts & rubrics',
                    count: (activeWorkspace.frqPrompts || []).length,
                    value: includeFrqs,
                    set: setIncludeFrqs,
                  },
                  {
                    label: 'Diagram / figure crops',
                    count: null,
                    value: includeFigures,
                    set: setIncludeFigures,
                  },
                ].map((r) => (
                  <div
                    key={r.label}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                  >
                    <div className="text-xs text-[var(--text-primary)]">
                      {r.label}
                      {r.count !== null && (
                        <span className="ml-2 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                          ({r.count})
                        </span>
                      )}
                    </div>
                    <div className="tactile-track inline-flex p-0.5 gap-0.5">
                      <button
                        type="button"
                        onClick={() => r.set(false)}
                        className={`px-2.5 py-0.5 text-[11px] font-medium ${
                          !r.value ? 'tactile-thumb-accent' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        Hold back
                      </button>
                      <button
                        type="button"
                        onClick={() => r.set(true)}
                        className={`px-2.5 py-0.5 text-[11px] font-medium ${
                          r.value ? 'tactile-thumb-accent' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        Include
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Chapter checkboxes */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--text-secondary)]">
                    Chapters ({effectiveSelectedChapters.size} / {allChapters.length})
                  </span>
                  <div className="flex items-center gap-2 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setSelectedChapters(new Set(allChapters))}
                      className="text-[var(--accent-text)] hover:underline"
                    >
                      Select all
                    </button>
                    <span className="text-[var(--text-muted)]">·</span>
                    <button
                      type="button"
                      onClick={() => setSelectedChapters(new Set())}
                      className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      None
                    </button>
                  </div>
                </div>

                {allChapters.length === 0 ? (
                  <p className="border border-dashed border-[var(--border-base)] p-4 text-center text-xs text-[var(--text-muted)]">
                    This workspace is empty. Add questions, cards, or FRQs first.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {allChapters.map((ch) => {
                      const checked = effectiveSelectedChapters.has(ch);
                      const stats = chapterStats.get(ch) || { mcqs: 0, cards: 0, frqs: 0 };
                      return (
                        <button
                          key={ch}
                          type="button"
                          onClick={() => toggleChapter(ch)}
                          className={`flex items-center justify-between gap-2 border px-3 py-2 text-left text-xs transition-colors ${
                            checked
                              ? 'border-[var(--accent-border)] bg-[var(--accent-soft)]'
                              : 'border-[var(--border-base)] bg-[var(--bg-canvas)]/45 hover:bg-[var(--bg-subtle)]'
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center border ${
                                checked
                                  ? 'border-[var(--accent)] bg-[var(--accent)] text-[var(--cta-fg)]'
                                  : 'border-[var(--border-strong)] bg-[var(--bg-surface)]'
                              }`}
                            >
                              {checked && <Check className="h-3 w-3" />}
                            </span>
                            <span className="truncate font-medium text-[var(--text-primary)]">
                              {ch}
                            </span>
                          </span>
                          <span className="shrink-0 font-mono text-[10px] tabular-nums text-[var(--text-muted)]">
                            {stats.mcqs}Q·{stats.cards}C·{stats.frqs}F
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* Right column: Token compensation draft model & save */}
          <div className="space-y-5 lg:col-span-5">
            <section className="glass-panel p-5 space-y-4">
              <div className="flex items-start gap-2.5">
                <Coins className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent-text)]" />
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    Creator compensation (draft)
                  </h3>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
                    Model how creators recoup credits spent building decks before switching to an ongoing commission split. No real tokens are charged in this draft.
                  </p>
                </div>
              </div>

              <div className="tactile-track grid grid-cols-2 gap-1 p-1">
                <button
                  type="button"
                  onClick={() => setPricingMode('free')}
                  className={`py-1.5 text-xs font-medium ${
                    pricingMode === 'free'
                      ? 'tactile-thumb-accent'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Free to scholars
                </button>
                <button
                  type="button"
                  onClick={() => setPricingMode('tokens')}
                  className={`py-1.5 text-xs font-medium ${
                    pricingMode === 'tokens'
                      ? 'tactile-thumb-accent'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Token-priced
                </button>
              </div>

              {pricingMode === 'tokens' ? (
                <div className="space-y-3.5 text-xs">
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block text-[var(--text-secondary)]">
                      Credits spent creating
                      <input
                        type="number"
                        min={0}
                        max={10000}
                        value={creationCostCredits}
                        onChange={(e) => setCreationCostCredits(Math.max(0, Number(e.target.value) || 0))}
                        className="glass-input mt-1 w-full px-2.5 py-1.5 font-mono text-xs tabular-nums"
                      />
                    </label>
                    <label className="block text-[var(--text-secondary)]">
                      Price per unlock (tokens)
                      <input
                        type="number"
                        min={1}
                        max={1000}
                        value={tokenPrice}
                        onChange={(e) => setTokenPrice(Math.max(1, Number(e.target.value) || 1))}
                        className="glass-input mt-1 w-full px-2.5 py-1.5 font-mono text-xs tabular-nums"
                      />
                    </label>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-[var(--text-secondary)]">Creator payback target</span>
                    <div className="tactile-track grid grid-cols-2 gap-1 p-1">
                      {([1.5, 2] as Array<1.5 | 2>).map((mult) => (
                        <button
                          key={mult}
                          type="button"
                          onClick={() => setPaybackMultiplier(mult)}
                          className={`py-1.5 font-mono text-xs tabular-nums ${
                            paybackMultiplier === mult
                              ? 'tactile-thumb-accent'
                              : 'text-[var(--text-secondary)]'
                          }`}
                        >
                          {Math.round(mult * 100)}% of cost
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[var(--text-secondary)]">
                      <span>Commission split after payback</span>
                      <span className="font-mono text-[11px] tabular-nums text-[var(--text-primary)]">
                        {postPaybackCreatorPct}% creator / {100 - postPaybackCreatorPct}% platform
                      </span>
                    </div>
                    <div className="tactile-track grid grid-cols-3 gap-1 p-1">
                      {[60, 70, 80].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => setPostPaybackCreatorPct(pct)}
                          className={`py-1 font-mono text-[11px] tabular-nums ${
                            postPaybackCreatorPct === pct
                              ? 'tactile-thumb-accent'
                              : 'text-[var(--text-secondary)]'
                          }`}
                        >
                          {pct} / {100 - pct}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="border border-[var(--border-base)] bg-[var(--bg-elevated)] p-3.5 space-y-2 text-[11.5px]">
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-muted)]">Payback target</span>
                      <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                        {economics.paybackTarget} tokens
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-muted)]">Unlocks to reach payback</span>
                      <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                        {economics.unlocksToPayback} unlock{economics.unlocksToPayback === 1 ? '' : 's'}
                      </span>
                    </div>
                    <div className="border-t border-[var(--border-hairline)] pt-2 flex items-center justify-between">
                      <span className="text-[var(--text-muted)]">During payback</span>
                      <span className="font-mono tabular-nums text-[var(--state-mastered)]">
                        +{economics.paybackCreatorPerUnlock} creator / +{tokenPrice - economics.paybackCreatorPerUnlock} reserve
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--text-muted)]">After payback</span>
                      <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                        +{economics.creatorSharePerUnlock} creator / +{economics.platformSharePerUnlock} platform
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <p className="border border-[var(--border-base)] bg-[var(--bg-canvas)]/45 p-3.5 text-xs leading-relaxed text-[var(--text-muted)]">
                  Anyone in the Shared Library would be able to clone this snapshot into their workspace for free once public listings go live.
                </p>
              )}

              <button
                type="submit"
                disabled={includedCounts.total === 0}
                className="btn-primary inline-flex w-full items-center justify-center gap-2 py-2.5 text-xs font-medium disabled:opacity-45"
              >
                <Plus className="h-3.5 w-3.5" />
                Save draft listing ({includedCounts.total} items)
              </button>

              {visibility === 'private' && (
                <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                  Need a working revocable URL right now?{' '}
                  <button
                    type="button"
                    onClick={openShareModal}
                    className="font-medium text-[var(--accent-text)] hover:underline"
                  >
                    Create a private snapshot link →
                  </button>
                </p>
              )}
            </section>

            {/* Honest server-side readiness note */}
            <section className="border border-[var(--border-base)] bg-[var(--bg-surface)] p-4 space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-primary)]">
                <Server className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                Server-side requirements (planned)
              </div>
              <ul className="space-y-1 pl-4 text-[11px] leading-relaxed text-[var(--text-muted)] list-disc">
                <li>Public catalog index and search endpoint for published snapshots</li>
                <li>Server-authoritative token ledger tracking creator payback (150%–200%)</li>
                <li>Automated commission split payouts and reporting/moderation queue</li>
              </ul>
            </section>
          </div>
        </form>
      )}

      {/* TAB 2: MY DRAFTS & EXISTING SHARE LINKS */}
      {tab === 'drafts' && (
        <div className="space-y-5">
          {drafts.length === 0 ? (
            <div className="glass-panel p-10 text-center space-y-3">
              <p className="text-sm font-medium text-[var(--text-primary)]">No library drafts yet</p>
              <p className="text-xs text-[var(--text-muted)]">
                Pick chapters and resources in Prepare &amp; share to save your first listing draft.
              </p>
              <button
                type="button"
                onClick={() => setTab('publish')}
                className="btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium"
              >
                <Plus className="h-3.5 w-3.5" />
                Create draft
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {drafts.map((item) => (
                <article
                  key={item.id}
                  className="glass-panel p-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                        {item.title}
                      </h3>
                      <span className="tag-rect text-[var(--text-secondary)]">
                        {item.visibility === 'private' ? 'Private' : 'Public draft'}
                      </span>
                      <span className="tag-rect text-[var(--accent-text)]">
                        {item.pricingMode === 'free'
                          ? 'Free'
                          : `${item.tokenPrice} tokens · ${Math.round(item.paybackMultiplier * 100)}% payback`}
                      </span>
                    </div>
                    {item.description && (
                      <p className="text-xs text-[var(--text-secondary)]">{item.description}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                      <span>{item.mcqCount} Q</span>
                      <span>{item.cardCount} cards</span>
                      <span>{item.frqCount} FRQ</span>
                      <span>·</span>
                      <span>
                        {item.includedChapters.length} chapter
                        {item.includedChapters.length === 1 ? '' : 's'} shared
                        {item.heldBackChapters.length > 0
                          ? ` (${item.heldBackChapters.length} held back)`
                          : ''}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleCopySummary(item)}
                      className="btn-glass inline-flex h-8 items-center gap-1.5 px-2.5 text-xs"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy spec
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(item)}
                      aria-label={`Delete draft ${item.title}`}
                      className="btn-glass inline-flex h-8 w-8 items-center justify-center text-[var(--text-muted)] hover:text-[var(--wrong)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          {user && shares.length > 0 && (
            <section className="glass-panel p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[var(--text-secondary)]">
                  Active private snapshot links ({shares.length})
                </h3>
                <button
                  type="button"
                  onClick={openShareModal}
                  className="text-xs font-medium text-[var(--accent-text)] hover:underline"
                >
                  Manage links →
                </button>
              </div>
              <div className="divide-y divide-[var(--border-hairline)] text-xs">
                {shares.map((s) => (
                  <div key={s.token} className="flex items-center justify-between gap-2 py-2">
                    <span className={s.revokedAt ? 'line-through text-[var(--text-muted)]' : 'text-[var(--text-primary)]'}>
                      {s.title}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      {s.questionCount} Q · {s.cardCount} cards · {s.revokedAt ? 'Revoked' : 'Live'}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 3: BROWSE LIBRARY */}
      {tab === 'browse' && (
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="search"
              value={browseQuery}
              onChange={(e) => setBrowseQuery(e.target.value)}
              placeholder="Search your draft listings…"
              className="glass-input h-10 w-full pl-9 pr-3 text-sm"
            />
          </div>

          {publicDrafts.length === 0 ? (
            <div className="glass-panel p-10 text-center space-y-2.5">
              <Globe className="mx-auto h-6 w-6 text-[var(--text-muted)]" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Public Shared Library isn&apos;t connected to a server yet
              </h3>
              <p className="mx-auto max-w-md text-xs leading-relaxed text-[var(--text-muted)]">
                Once backend publishing and token accounting are turned on, shared workspaces from other scholars will appear here. Any public drafts you create right now appear privately in this preview.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {publicDrafts.map((item) => (
                <article key={item.id} className="glass-panel p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="font-display text-base font-semibold text-[var(--text-primary)]">
                        {item.title}
                      </h3>
                      <span className="tag-rect shrink-0 text-[var(--state-learning)]">
                        Your draft
                      </span>
                    </div>
                    {item.description && (
                      <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                        {item.description}
                      </p>
                    )}
                    <div className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      {item.mcqCount} MCQs · {item.cardCount} cards · {item.frqCount} FRQs
                    </div>
                  </div>
                  <div className="flex items-center justify-between border-t border-[var(--border-hairline)] pt-3 text-xs">
                    <span className="font-mono font-semibold tabular-nums text-[var(--accent-text)]">
                      {item.pricingMode === 'free' ? 'Free' : `${item.tokenPrice} tokens`}
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {item.pricingMode === 'free'
                        ? 'Open snapshot'
                        : `${Math.round(item.paybackMultiplier * 100)}% payback · ${item.postPaybackCreatorPct}/${100 - item.postPaybackCreatorPct} split`}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete draft listing"
        message={`Remove "${deleteTarget?.title || ''}" from your local Shared Library drafts? Your workspace content will not be affected.`}
        confirmLabel="Delete draft"
        destructive
        onConfirm={() => {
          if (deleteTarget) handleDeleteDraft(deleteTarget);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
