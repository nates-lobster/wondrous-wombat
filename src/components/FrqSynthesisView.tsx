import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  FileText,
  MoreHorizontal,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useOsmosis } from '../context/OsmosisContext';
import { api } from '../core/storage';
import { getScopeImportance, SCOPE_IMPORTANCE_LABELS } from '../core/engine';
import { getShortcutDigit } from '../core/platform';
import type { FrqAttempt, FrqPrompt, FrqRubricClaim } from '../core/types';
import { useToast } from './ui/ToastProvider';
import { Modal } from './ui/Modal';
import { ConfirmDialog } from './ui/ConfirmDialog';
import { AnchoredPopover } from './ui/AnchoredPopover';

function makeEmptyPrompt(defaultChapter = 'Cell Biology', defaultTopic = 'Synthesis'): FrqPrompt {
  const id = `frq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const conceptId = `${defaultChapter}:${defaultTopic}`.toLowerCase().replace(/\s+/g, '-');
  return {
    id,
    conceptId,
    chapter: defaultChapter,
    topic: defaultTopic,
    prompt: '',
    rubricClaims: [
      { id: 'c1', label: '', weight: 1, conceptId },
      { id: 'c2', label: '', weight: 1, conceptId },
      { id: 'c3', label: '', weight: 1, conceptId },
    ],
    sampleAnswer: '',
    attempts: [],
    updatedAt: new Date().toISOString(),
  };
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

  const prompts = useMemo(() => {
    const list = activeWorkspace.frqPrompts || [];
    return list.filter((p) => getScopeImportance(activeWorkspace.topicMeta, p.chapter, p.topic) !== 'skip');
  }, [activeWorkspace.frqPrompts, activeWorkspace.topicMeta]);

  const allPrompts = activeWorkspace.frqPrompts || [];

  const [selectedId, setSelectedId] = useState<string>(() => {
    try {
      const pending = window.sessionStorage.getItem('osmosis:frqPromptId');
      if (pending) {
        window.sessionStorage.removeItem('osmosis:frqPromptId');
        return pending;
      }
    } catch {
      // ignore storage errors
    }
    return '';
  });
  const [responseText, setResponseText] = useState('');
  const [selfGradeOpen, setSelfGradeOpen] = useState(false);
  const [checkedClaims, setCheckedClaims] = useState<Record<string, boolean>>({});
  const [showSample, setShowSample] = useState(false);
  const [aiMenuOpen, setAiMenuOpen] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiCostCredits, setAiCostCredits] = useState(0.25);
  const [balanceCredits, setBalanceCredits] = useState<number | null>(null);
  const [lastResult, setLastResult] = useState<FrqAttempt | null>(null);

  const [editorOpen, setEditorOpen] = useState(false);
  const [draftPrompt, setDraftPrompt] = useState<FrqPrompt | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<FrqPrompt | null>(null);

  const aiMenuBtnRef = useRef<HTMLButtonElement>(null);

  const openFrqBank = () => {
    try {
      window.sessionStorage.setItem('osmosis:libraryTab', 'frq');
    } catch {
      // ignore storage errors
    }
    setView('library');
  };

  const activePrompt = useMemo(
    () => prompts.find((p) => p.id === selectedId) || allPrompts.find((p) => p.id === selectedId) || prompts[0] || allPrompts[0] || null,
    [prompts, allPrompts, selectedId]
  );

  useEffect(() => {
    if (activePrompt && activePrompt.id !== selectedId) {
      setSelectedId(activePrompt.id);
    }
  }, [activePrompt, selectedId]);

  useEffect(() => {
    setSelfGradeOpen(false);
    setCheckedClaims({});
    setShowSample(false);
    setLastResult(null);
    setResponseText('');
  }, [activePrompt?.id]);

  // Keyboard shortcuts 1–6 to toggle rubric claim checkboxes while self-grading
  useEffect(() => {
    if (!selfGradeOpen || !activePrompt || editorOpen || aiModalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const digit = getShortcutDigit(e);
      if (digit !== null) {
        const idx = digit - 1;
        const claim = activePrompt.rubricClaims[idx];
        if (!claim) return;
        e.preventDefault();
        setCheckedClaims((prev) => ({ ...prev, [claim.id]: !prev[claim.id] }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selfGradeOpen, activePrompt, editorOpen, aiModalOpen]);

  const openAiConfirmModal = async () => {
    setAiMenuOpen(false);
    if (!user) {
      openAuthModal('login');
      return;
    }
    if (!responseText.trim()) {
      pushToast('Write your response before requesting AI rubric grading.', 'warning');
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

  const handleStartSelfGrade = () => {
    if (!activePrompt) return;
    const initial: Record<string, boolean> = {};
    for (const c of activePrompt.rubricClaims) initial[c.id] = false;
    setCheckedClaims(initial);
    setSelfGradeOpen(true);
    setShowSample(true);
  };

  const handleCommitSelfGrade = () => {
    if (!activePrompt) return;
    const totalWeight = activePrompt.rubricClaims.reduce((sum, c) => sum + Math.max(0.5, c.weight || 1), 0);
    const earnedWeight = activePrompt.rubricClaims.reduce(
      (sum, c) => sum + (checkedClaims[c.id] ? Math.max(0.5, c.weight || 1) : 0),
      0
    );
    const attempt: FrqAttempt = {
      id: `frqa-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: new Date().toISOString(),
      responseText: responseText.trim() || '(Oral / scratchpad recall)',
      mode: 'self',
      earnedWeight,
      totalWeight,
      claimResults: activePrompt.rubricClaims.map((c) => ({
        claimId: c.id,
        met: Boolean(checkedClaims[c.id]),
      })),
    };
    recordFrqAttempt(activePrompt.id, attempt);
    setLastResult(attempt);
    setSelfGradeOpen(false);
    pushToast(
      `Self-graded ${earnedWeight}/${totalWeight} pts. Concept mastery updated.`,
      'success'
    );
  };

  const handleConfirmAiGrade = async () => {
    if (!activePrompt || !responseText.trim()) return;
    setAiBusy(true);
    try {
      const res = await api.aiGradeFrq(activePrompt.id, {
        workspaceId: activeWorkspace.id,
        responseText: responseText.trim(),
      });
      const attempt: FrqAttempt = {
        id: res.attemptId,
        createdAt: new Date().toISOString(),
        responseText: responseText.trim(),
        mode: 'ai',
        earnedWeight: res.earnedWeight,
        totalWeight: res.totalWeight,
        claimResults: res.claimResults,
      };
      recordFrqAttempt(activePrompt.id, attempt);
      setLastResult(attempt);
      setShowSample(true);
      setAiModalOpen(false);
      pushToast(
        `AI graded ${res.earnedWeight}/${res.totalWeight} pts (${res.costCredits.toFixed(2)} cr used).`,
        'success'
      );
    } catch (err) {
      pushToast((err as Error).message || 'AI grading failed. You can still self-grade for free.', 'error');
    } finally {
      setAiBusy(false);
    }
  };

  const openCreateEditor = () => {
    const firstCh = activeWorkspace.questions[0]?.chapter || 'General';
    const firstTopic = activeWorkspace.questions[0]?.topic || 'Synthesis';
    setDraftPrompt(makeEmptyPrompt(firstCh, firstTopic));
    setEditorOpen(true);
  };

  const openEditEditor = (p: FrqPrompt) => {
    setDraftPrompt({
      ...p,
      rubricClaims: p.rubricClaims.map((c) => ({ ...c })),
    });
    setEditorOpen(true);
  };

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
      pushToast('Add at least one rubric claim.', 'warning');
      return;
    }
    const saved: FrqPrompt = {
      ...draftPrompt,
      chapter: draftPrompt.chapter.trim() || 'General',
      topic: draftPrompt.topic.trim() || 'Synthesis',
      conceptId,
      prompt: draftPrompt.prompt.trim(),
      sampleAnswer: draftPrompt.sampleAnswer.trim(),
      rubricClaims: cleanClaims,
      updatedAt: new Date().toISOString(),
    };
    upsertFrqPrompt(saved);
    setSelectedId(saved.id);
    setEditorOpen(false);
    pushToast('FRQ prompt saved.', 'success');
  };

  const earnedPreview = useMemo(() => {
    if (!activePrompt) return { earned: 0, total: 0 };
    const total = activePrompt.rubricClaims.reduce((s, c) => s + Math.max(0.5, c.weight || 1), 0);
    const earned = activePrompt.rubricClaims.reduce(
      (s, c) => s + (checkedClaims[c.id] ? Math.max(0.5, c.weight || 1) : 0),
      0
    );
    return { earned, total };
  }, [activePrompt, checkedClaims]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8 space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            FRQ Practice
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Practice written free-response prompts and grade yourself with atomic rubrics for free. Add, import, or generate FRQs in Question Bank.
          </p>
        </div>
        <button
          type="button"
          onClick={openFrqBank}
          className="btn-glass inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-[var(--text-secondary)]"
        >
          <BookOpen className="h-4 w-4" />
          Manage / add in Question Bank
        </button>
      </div>

      {allPrompts.length === 0 ? (
        <div className="glass-panel rounded-2xl p-10 text-center space-y-4">
          <FileText className="mx-auto h-8 w-8 text-[var(--text-muted)]" />
          <div className="space-y-1">
            <h2 className="text-base font-medium text-[var(--text-primary)]">No FRQ prompts yet</h2>
            <p className="mx-auto max-w-md text-sm text-[var(--text-muted)]">
              Create free-response synthesis prompts with rubric claims tied to concepts, import JSON with our free prompt guide, or process a PDF to auto-generate grounded rubrics.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={openFrqBank}
              className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm"
            >
              <Plus className="h-4 w-4" />
              Add FRQs in Question Bank
            </button>
            <button
              type="button"
              onClick={openCreateEditor}
              className="btn-glass inline-flex items-center gap-2 px-4 py-2 text-sm text-[var(--text-secondary)]"
            >
              Quick manual prompt
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Prompt list rail */}
          <aside className="glass-panel rounded-2xl lg:col-span-4 flex flex-col max-h-[72vh]">
            <div className="flex items-center justify-between border-b border-[var(--glass-line)] px-4 py-3">
              <span className="text-xs font-medium text-[var(--text-muted)]">
                Prompts ({prompts.length} active)
              </span>
              <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                {allPrompts.length - prompts.length > 0 ? `${allPrompts.length - prompts.length} skipped` : ''}
              </span>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-[var(--glass-line)]">
              {(prompts.length > 0 ? prompts : allPrompts).map((p) => {
                const selected = activePrompt?.id === p.id;
                const imp = getScopeImportance(activeWorkspace.topicMeta, p.chapter, p.topic);
                const latest = p.attempts[p.attempts.length - 1];
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedId(p.id)}
                    className={`w-full px-4 py-3 text-left transition-colors ${
                      selected
                        ? 'bg-[var(--bg-hover)]/80 text-[var(--text-primary)]'
                        : 'hover:bg-[var(--bg-subtle)]/50 text-[var(--text-secondary)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
                      <span className="truncate">
                        {p.chapter} · {p.topic}
                      </span>
                      <span className="font-mono uppercase shrink-0">{SCOPE_IMPORTANCE_LABELS[imp]}</span>
                    </div>
                    <div className="mt-1 line-clamp-2 text-sm font-medium text-[var(--text-primary)]">
                      {p.prompt}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-[var(--text-muted)]">
                      <span>{p.rubricClaims.length} claims</span>
                      <span>
                        {latest
                          ? `Last: ${latest.earnedWeight}/${latest.totalWeight} (${latest.mode})`
                          : 'Unattempted'}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Active prompt runner */}
          <section className="lg:col-span-8 space-y-4">
            {activePrompt && (
              <div className="glass-panel rounded-2xl overflow-hidden">
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--glass-line)] px-5 py-4">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                      <span>{activePrompt.chapter}</span>
                      <span>/</span>
                      <span>{activePrompt.topic}</span>
                      {activePrompt.citation?.pageNum && (
                        <button
                          type="button"
                          onClick={() => openCitationViewer(activePrompt.citation!)}
                          className="ml-1 inline-flex items-center gap-1 font-mono text-[11px] text-[var(--accent-text)] hover:underline"
                        >
                          <BookOpen className="h-3 w-3" />
                          p. {activePrompt.citation.pageNum}
                        </button>
                      )}
                    </div>
                    <h2 className="text-base font-medium leading-snug text-[var(--text-primary)]">
                      {activePrompt.prompt}
                    </h2>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => openEditEditor(activePrompt)}
                      aria-label="Edit FRQ prompt"
                      className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(activePrompt)}
                      aria-label="Delete FRQ prompt"
                      className="rounded-lg p-2 text-[var(--text-muted)] hover:bg-red-500/15 hover:text-[var(--state-due)]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <div className="p-5 space-y-4">
                  <label className="block text-xs font-medium text-[var(--text-muted)]">
                    Your synthesis response (optional scratchpad for self-grading; required for AI rubric check)
                    <textarea
                      value={responseText}
                      onChange={(e) => setResponseText(e.target.value)}
                      rows={6}
                      placeholder="Write your argument, mechanism, and supporting evidence..."
                      className="glass-input mt-1.5 w-full resize-y px-3.5 py-2.5 text-sm leading-relaxed"
                    />
                  </label>

                  {/* Primary Free CTA + Secondary AI Menu */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      {!selfGradeOpen ? (
                        <button
                          type="button"
                          onClick={handleStartSelfGrade}
                          className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm font-medium"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          Self-grade (Free)
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleCommitSelfGrade}
                          className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm font-medium"
                        >
                          <Check className="h-4 w-4" />
                          Save self-grade ({earnedPreview.earned}/{earnedPreview.total} pts)
                        </button>
                      )}

                      <button
                        ref={aiMenuBtnRef}
                        type="button"
                        onClick={() => setAiMenuOpen((o) => !o)}
                        aria-haspopup="menu"
                        aria-expanded={aiMenuOpen}
                        className="glass-button inline-flex items-center gap-1.5 px-3 py-2 text-xs text-[var(--text-secondary)]"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                        More
                        <ChevronDown className="h-3.5 w-3.5" />
                      </button>

                      <AnchoredPopover
                        open={aiMenuOpen}
                        onClose={() => setAiMenuOpen(false)}
                        anchorRef={aiMenuBtnRef}
                        side="bottom"
                        align="start"
                        minWidth={236}
                      >
                        <div className="p-1.5" role="menu">
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => void openAiConfirmModal()}
                            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                          >
                            <Sparkles className="h-3.5 w-3.5 text-[var(--stripe-accent)]" />
                            <div className="min-w-0 flex-1">
                              <div className="font-medium">Grade with AI ({aiCostCredits.toFixed(2)} cr)</div>
                              <div className="text-[11px] text-[var(--text-muted)]">
                                {geminiConfigured
                                  ? 'Optional automated rubric scoring'
                                  : 'Server AI key not configured'}
                              </div>
                            </div>
                          </button>
                        </div>
                      </AnchoredPopover>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowSample((s) => !s)}
                      className="text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      {showSample ? 'Hide sample answer' : 'Reveal sample answer'}
                    </button>
                  </div>

                  {/* Rubric claim checklist (press 1-N to toggle) */}
                  {selfGradeOpen && (
                    <div className="rounded-xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/40 p-4 space-y-3">
                      <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                        <span>Check each rubric claim your response satisfied</span>
                        <span className="font-mono">Keys 1–{activePrompt.rubricClaims.length}</span>
                      </div>
                      <div className="space-y-2">
                        {activePrompt.rubricClaims.map((claim, idx) => {
                          const checked = Boolean(checkedClaims[claim.id]);
                          return (
                            <label
                              key={claim.id}
                              className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors ${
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
                                {idx + 1} · {claim.weight} pt
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Latest graded result breakdown */}
                  {lastResult && (
                    <div className="rounded-xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/35 p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-[var(--text-primary)]">
                          Recorded ({lastResult.mode === 'ai' ? 'AI rubric check' : 'Self-grade'})
                        </span>
                        <span className="font-mono text-sm font-semibold tabular-nums text-[var(--text-primary)]">
                          {lastResult.earnedWeight} / {lastResult.totalWeight} pts
                        </span>
                      </div>
                      <div className="divide-y divide-[var(--glass-line)]">
                        {activePrompt.rubricClaims.map((claim) => {
                          const res = lastResult.claimResults.find((r) => r.claimId === claim.id);
                          return (
                            <div key={claim.id} className="flex items-center justify-between gap-3 py-1.5 text-xs">
                              <span className={res?.met ? 'text-[var(--text-primary)]' : 'text-[var(--text-muted)]'}>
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
                    </div>
                  )}

                  {/* Sample answer */}
                  {showSample && activePrompt.sampleAnswer && (
                    <div className="rounded-xl border border-[var(--glass-line)] bg-[var(--bg-canvas)]/50 p-4 space-y-1.5">
                      <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                        Reference answer
                      </div>
                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-secondary)]">
                        {activePrompt.sampleAnswer}
                      </p>
                    </div>
                  )}

                  {/* Attempt history */}
                  {activePrompt.attempts.length > 0 && (
                    <div className="border-t border-[var(--glass-line)] pt-3">
                      <div className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                        Recent attempts ({activePrompt.attempts.length})
                      </div>
                      <div className="mt-2 space-y-1.5">
                        {[...activePrompt.attempts].reverse().slice(0, 5).map((a) => (
                          <div
                            key={a.id}
                            className="flex items-center justify-between text-xs text-[var(--text-muted)]"
                          >
                            <span>
                              {new Date(a.createdAt).toLocaleDateString()} · {a.mode === 'ai' ? 'AI' : 'Self'}
                            </span>
                            <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                              {a.earnedWeight}/{a.totalWeight} pts
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* AI Grading Confirmation Modal */}
      <Modal
        open={aiModalOpen}
        onClose={() => !aiBusy && setAiModalOpen(false)}
        title="Optional AI rubric check"
        description="Scores each rubric claim using calibrated yes/no probability scoring. Self-grading remains free."
        size="sm"
        footer={
          <>
            <button
              type="button"
              disabled={aiBusy}
              onClick={() => setAiModalOpen(false)}
              className="glass-button px-3.5 py-2 text-sm"
            >
              Use Self-grade (Free)
            </button>
            <button
              type="button"
              disabled={aiBusy || !geminiConfigured}
              onClick={() => void handleConfirmAiGrade()}
              className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              {aiBusy ? 'Grading...' : `Grade for ${aiCostCredits.toFixed(2)} cr`}
            </button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-[var(--text-secondary)]">
          <div className="flex items-center justify-between rounded-xl border border-[var(--glass-line)] px-3.5 py-2.5">
            <span>Estimated cost</span>
            <span className="font-mono tabular-nums text-[var(--text-primary)]">
              {aiCostCredits.toFixed(2)} credits
            </span>
          </div>
          {balanceCredits !== null && (
            <div className="flex items-center justify-between rounded-xl border border-[var(--glass-line)] px-3.5 py-2.5">
              <span>Current balance</span>
              <span className="font-mono tabular-nums text-[var(--text-primary)]">
                {balanceCredits.toFixed(2)} credits
              </span>
            </div>
          )}
          {!geminiConfigured && (
            <p className="text-xs text-[var(--state-due)]">
              AI grading is currently unavailable because GEMINI_API_KEY is not configured on this server.
            </p>
          )}
        </div>
      </Modal>

      {/* Create / Edit FRQ Prompt Modal */}
      <Modal
        open={editorOpen && Boolean(draftPrompt)}
        onClose={() => setEditorOpen(false)}
        title={
          draftPrompt && allPrompts.some((p) => p.id === draftPrompt.id)
            ? 'Edit FRQ prompt'
            : 'New FRQ prompt'
        }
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
                placeholder="Explain how proton gradients couple oxidation to ATP synthesis..."
                className="glass-input mt-1 w-full px-3 py-2 text-sm"
              />
            </label>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--text-secondary)]">
                  Rubric claims (3–5 recommended)
                </span>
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
                  + Add claim
                </button>
              </div>
              {draftPrompt.rubricClaims.map((claim, idx) => (
                <div key={claim.id} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={claim.label}
                    placeholder={`Claim ${idx + 1}`}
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
                    aria-label={`Claim ${idx + 1} weight`}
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
                      aria-label={`Remove claim ${idx + 1}`}
                      className="rounded p-1.5 text-[var(--text-muted)] hover:text-[var(--state-due)]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>

            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Sample reference answer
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
                className="glass-button px-3.5 py-2 text-sm"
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
        title="Delete FRQ prompt"
        message="Remove this FRQ prompt and its recorded attempts from the workspace?"
        confirmLabel="Delete prompt"
        destructive
        onConfirm={() => {
          if (deleteTarget) deleteFrqPrompt(deleteTarget.id);
          setDeleteTarget(null);
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
