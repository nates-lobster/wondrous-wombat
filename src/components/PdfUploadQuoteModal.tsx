import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileUp,
  Loader2,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { useOsmosis } from '../context/OsmosisContext';
import { api } from '../core/storage';
import type { McqDensityOption, PdfQuoteResponse, SourceDocumentSummary } from '../core/types';
import { useToast } from './ui/ToastProvider';
import { Modal } from './ui/Modal';

interface JobProgressItem {
  id?: string;
  chapterIndex: number;
  title: string;
  stage: string;
  progressPct: number;
  errorMessage?: string | null;
  questionsCreated?: number;
  cardsCreated?: number;
  frqsCreated?: number;
  creditsRefunded?: number;
}

const STAGE_LABELS: Record<string, string> = {
  queued: 'Queued',
  render_index: 'Rendering pages',
  topic_lock: 'Locking topics',
  pass1_generate: 'Generating Q&A',
  pass2_foils: 'Building distractors',
  verify_hydrate: 'Verifying citations',
  done: 'Done',
  failed: 'Failed',
};

const DENSITY_OPTIONS: Array<{ value: McqDensityOption; label: string; hint: string }> = [
  { value: 50, label: '50', hint: 'Light review' },
  { value: 100, label: '100', hint: 'Standard (default)' },
  { value: 150, label: '150', hint: 'Exam deep dive' },
];

export function PdfUploadQuoteModal() {
  const {
    pdfUploadOpen,
    closePdfUpload,
    activeWorkspace,
    user,
    openAuthModal,
    setView,
    syncNow,
  } = useOsmosis();
  const { pushToast } = useToast();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const lastDoneCountRef = useRef<number>(0);

  const [uploadPct, setUploadPct] = useState<number>(0);
  const [quoting, setQuoting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null);
  const [density, setDensity] = useState<McqDensityOption>(100);
  const [showOutline, setShowOutline] = useState(false);
  const [quote, setQuote] = useState<PdfQuoteResponse | null>(null);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [progress, setProgress] = useState<JobProgressItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!pdfUploadOpen) {
      setQuote(null);
      setActiveDocId(null);
      setProgress([]);
      setErrorMsg(null);
      setQuoting(false);
      setStarting(false);
      setUploadPct(0);
      setShowOutline(false);
      setDensity(100);
      lastDoneCountRef.current = 0;
    }
  }, [pdfUploadOpen]);

  // Trigger a clean delta sync when a chapter newly completes so artifacts appear immediately
  useEffect(() => {
    if (!activeDocId) return;
    const doneCount = progress.filter((j) => j.stage === 'done').length;
    if (doneCount > lastDoneCountRef.current) {
      lastDoneCountRef.current = doneCount;
      void syncNow();
    }
  }, [progress, activeDocId, syncNow]);

  // Live SSE progress + graceful polling fallback
  useEffect(() => {
    if (!activeDocId || !pdfUploadOpen) return;

    let closed = false;
    let pollTimer: number | null = null;

    const refreshFromApi = async () => {
      try {
        const { documents } = await api.listDocuments();
        const doc = (documents as SourceDocumentSummary[]).find((d) => d.id === activeDocId);
        if (!doc || closed) return;
        setProgress(
          doc.jobs.map((j) => ({
            id: j.id,
            chapterIndex: j.chapterIndex,
            title: j.chapterTitle,
            stage: j.stage,
            progressPct: j.progressPct,
            errorMessage: j.errorMessage,
            questionsCreated: j.questionsCreated,
            cardsCreated: j.cardsCreated,
            frqsCreated: j.frqsCreated,
            creditsRefunded: j.creditsRefunded,
          }))
        );
      } catch {
        // ignore transient poll error
      }
    };

    void refreshFromApi();

    let es: EventSource | null = null;
    try {
      es = new EventSource(`/api/v1/ingest/documents/${encodeURIComponent(activeDocId)}/events`, {
        withCredentials: true,
      });
      es.onmessage = (e) => {
        try {
          const ev = JSON.parse(e.data) as {
            jobId?: string;
            chapterIndex: number;
            stage: string;
            progressPct: number;
            errorMessage?: string | null;
            questionsCreated?: number;
            cardsCreated?: number;
            frqsCreated?: number;
            creditsRefunded?: number;
          };
          setProgress((prev) =>
            prev.map((j) =>
              j.chapterIndex === ev.chapterIndex
                ? {
                    ...j,
                    id: ev.jobId || j.id,
                    stage: ev.stage,
                    progressPct: ev.progressPct,
                    errorMessage: ev.errorMessage,
                    questionsCreated: ev.questionsCreated ?? j.questionsCreated,
                    cardsCreated: ev.cardsCreated ?? j.cardsCreated,
                    frqsCreated: ev.frqsCreated ?? j.frqsCreated,
                    creditsRefunded: ev.creditsRefunded ?? j.creditsRefunded,
                  }
                : j
            )
          );
        } catch {
          // ignore malformed SSE chunk
        }
      };
      es.onerror = () => {
        if (!pollTimer && !closed) {
          pollTimer = window.setInterval(() => void refreshFromApi(), 3000);
        }
      };
    } catch {
      pollTimer = window.setInterval(() => void refreshFromApi(), 3000);
    }

    return () => {
      closed = true;
      es?.close();
      if (pollTimer) window.clearInterval(pollTimer);
    };
  }, [activeDocId, pdfUploadOpen]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!user) {
      closePdfUpload();
      openAuthModal('login');
      return;
    }
    setQuoting(true);
    setUploadPct(0);
    setErrorMsg(null);
    setQuote(null);
    try {
      const q = await api.quotePdfFile(file, {
        workspaceId: activeWorkspace.id,
        title: file.name.replace(/\.pdf$/i, ''),
        mcqDensity: density,
        onProgress: setUploadPct,
      });
      setQuote(q);
      if (q.mcqDensity === 50 || q.mcqDensity === 100 || q.mcqDensity === 150) {
        setDensity(q.mcqDensity);
      }
    } catch (err) {
      setErrorMsg((err as Error).message || 'Could not inspect PDF.');
    } finally {
      setQuoting(false);
    }
  };

  const activeCreditsRequired = quote?.densityQuotes?.[density] ?? quote?.creditsRequired ?? 0;
  const activeEstimatedMcqs = quote ? quote.chapters.length * density : 0;

  const handleStart = async (opts: { useTrial?: boolean; onlyChapter1?: boolean } = {}) => {
    if (!quote) return;
    setStarting(true);
    setErrorMsg(null);
    try {
      const res = await api.startIngestion({
        documentId: quote.documentId,
        mcqDensity: density,
        useTrial: opts.useTrial,
        onlyChapter1: opts.onlyChapter1,
      });
      setActiveDocId(res.documentId);
      setProgress(
        quote.chapters
          .slice(0, opts.onlyChapter1 ? 1 : quote.chapters.length)
          .map((ch) => ({
            chapterIndex: ch.index,
            title: ch.title,
            stage: 'queued',
            progressPct: 0,
          }))
      );
      pushToast(
        opts.useTrial
          ? `Free Chapter-1 trial started (${res.trialGrantedPages} pages covered).`
          : `Queued ${res.queuedChapters} chapter${res.queuedChapters === 1 ? '' : 's'} for generation.`,
        'success'
      );
    } catch (err) {
      setErrorMsg((err as Error).message || 'Could not start ingestion.');
    } finally {
      setStarting(false);
    }
  };

  const handleRetryChapter = async (jobId: string) => {
    if (!activeDocId) return;
    setRetryingJobId(jobId);
    try {
      await api.retryChapter(activeDocId, jobId);
      setProgress((prev) =>
        prev.map((j) =>
          j.id === jobId ? { ...j, stage: 'queued', progressPct: 0, errorMessage: null } : j
        )
      );
      pushToast('Chapter re-queued from last saved stage.', 'success');
    } catch (err) {
      pushToast((err as Error).message || 'Could not retry chapter.', 'error');
    } finally {
      setRetryingJobId(null);
    }
  };

  const tocLabel =
    quote?.tocSource === 'bookmarks'
      ? 'Split from PDF bookmarks'
      : quote?.tocSource === 'llm_fallback'
      ? 'Split from contents pages'
      : 'Split into even chapter spans';

  return (
    <Modal
      open={pdfUploadOpen}
      onClose={closePdfUpload}
      title="Upload textbook PDF"
      description="Inspect chapters, pick MCQ density per chapter, and confirm the whole-book quote before reserving credits."
      size="md"
    >
      {!user ? (
        <div className="space-y-4 py-4 text-center">
          <p className="text-sm text-[var(--text-secondary)]">
            Sign in to process textbook PDFs chapter by chapter into Key Point Cards, MCQs, and FRQs.
          </p>
          <button
            type="button"
            onClick={() => {
              closePdfUpload();
              openAuthModal('register');
            }}
            className="btn-primary px-4 py-2 text-sm"
          >
            Sign in or create account
          </button>
        </div>
      ) : activeDocId ? (
        <div className="space-y-4">
          <div className="flex items-baseline justify-between gap-2">
            <div className="text-sm font-medium text-[var(--text-primary)]">
              Whole-book progress
            </div>
            <div className="font-mono text-xs text-[var(--text-muted)] tabular-nums">
              {progress.filter((j) => j.stage === 'done').length} / {progress.length} chapters done
            </div>
          </div>
          <div className="max-h-80 space-y-2.5 overflow-y-auto pr-1">
            {progress.map((job) => {
              const stageLabel = STAGE_LABELS[job.stage] || job.stage;
              return (
                <div
                  key={job.chapterIndex}
                  className="border border-[var(--border-base)] bg-[var(--bg-subtle)]/35 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="truncate font-medium text-[var(--text-primary)]">
                      {job.title}
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[var(--text-muted)] tabular-nums">
                      {job.stage === 'done' && (
                        <CheckCircle2 className="h-3.5 w-3.5 text-[var(--state-mastered)]" />
                      )}
                      {job.stage !== 'done' && job.stage !== 'failed' && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      {stageLabel} · {job.progressPct}%
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden border border-[var(--border-base)] bg-[var(--bg-canvas)]">
                    <div
                      className="h-full bg-[var(--accent)] transition-all duration-300"
                      style={{ width: `${Math.max(0, Math.min(100, job.progressPct))}%` }}
                    />
                  </div>
                  {job.stage === 'done' &&
                    (job.questionsCreated || job.cardsCreated || job.frqsCreated) && (
                      <div className="text-[11px] font-mono text-[var(--text-muted)]">
                        {job.questionsCreated || 0} MCQs · {job.cardsCreated || 0} cards ·{' '}
                        {job.frqsCreated || 0} FRQs
                      </div>
                    )}
                  {job.errorMessage && (
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-[var(--state-due)]">{job.errorMessage}</p>
                      {job.stage === 'failed' && job.id && (
                        <button
                          type="button"
                          disabled={retryingJobId === job.id}
                          onClick={() => void handleRetryChapter(job.id!)}
                          className="glass-button inline-flex shrink-0 items-center gap-1 px-2.5 py-1 text-[11px]"
                        >
                          <RotateCcw className="h-3 w-3" />
                          {retryingJobId === job.id ? 'Retrying...' : 'Retry'}
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
            <span>Chapter 1 runs first so you can begin studying while later chapters finish.</span>
            <button type="button" onClick={closePdfUpload} className="glass-button shrink-0 px-4 py-2 text-sm">
              Close
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div
            onClick={() => !quoting && fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className="flex cursor-pointer flex-col items-center justify-center gap-2 border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/25 p-7 text-center transition-colors hover:bg-[var(--bg-subtle)]/50"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            {quoting ? (
              <div className="w-full max-w-xs space-y-2">
                <Loader2 className="mx-auto h-5 w-5 animate-spin text-[var(--accent)]" />
                <div className="text-sm text-[var(--text-secondary)]">
                  {uploadPct < 100
                    ? `Uploading textbook · ${uploadPct}%`
                    : 'Inspecting chapters and pages...'}
                </div>
                <div className="h-1.5 overflow-hidden border border-[var(--border-base)] bg-[var(--bg-canvas)]">
                  <div
                    className="h-full bg-[var(--accent)] transition-all duration-150"
                    style={{ width: `${uploadPct}%` }}
                  />
                </div>
              </div>
            ) : (
              <>
                <FileUp className="h-6 w-6 text-[var(--text-muted)]" />
                <div className="text-sm font-medium text-[var(--text-primary)]">
                  {quote ? quote.title : 'Select a textbook PDF (up to 850 pages)'}
                </div>
                <div className="text-xs text-[var(--text-muted)]">
                  Unencrypted PDFs · BYO JSON import stays free
                </div>
              </>
            )}
          </div>

          {errorMsg && (
            <div className="border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-[var(--state-due)]">
              {errorMsg}
            </div>
          )}

          {quote && (
            <div className="space-y-4">
              {/* Density selector (questions per chapter) */}
              <div className="space-y-2">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-medium text-[var(--text-primary)]">
                    MCQ target density per chapter
                  </span>
                  <span className="text-[var(--text-muted)]">
                    {DENSITY_OPTIONS.find((o) => o.value === density)?.hint}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1 border border-[var(--border-base)] bg-[var(--bg-canvas)] p-1">
                  {DENSITY_OPTIONS.map((opt) => {
                    const active = density === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setDensity(opt.value)}
                        className={`px-3 py-2 text-xs font-medium transition-colors ${
                          active
                            ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                            : 'text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        <span className="font-mono">{opt.label}</span> MCQs / ch
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Unboxed summary row */}
              <div className="grid grid-cols-4 gap-2 border border-[var(--border-base)] bg-[var(--bg-subtle)]/35 p-3 text-center">
                <div>
                  <div className="font-mono text-base font-semibold tabular-nums text-[var(--text-primary)]">
                    {quote.pageCount}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">Pages</div>
                </div>
                <div>
                  <div className="font-mono text-base font-semibold tabular-nums text-[var(--text-primary)]">
                    {quote.chapters.length}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">Chapters</div>
                </div>
                <div>
                  <div className="font-mono text-base font-semibold tabular-nums text-[var(--text-primary)]">
                    ~{activeEstimatedMcqs}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">Est. MCQs</div>
                </div>
                <div>
                  <div className="font-mono text-base font-semibold tabular-nums text-[var(--text-primary)]">
                    {activeCreditsRequired}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">Credits</div>
                </div>
              </div>

              {/* Collapsible detected chapter outline */}
              <div className="border border-[var(--border-base)] bg-[var(--bg-canvas)]/50">
                <button
                  type="button"
                  onClick={() => setShowOutline((v) => !v)}
                  className="flex w-full items-center justify-between px-3 py-2 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <span>
                    {tocLabel} · {quote.chapters.length} chapters
                  </span>
                  {showOutline ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
                {showOutline && (
                  <div className="max-h-40 divide-y divide-[var(--border-hairline)] overflow-y-auto border-t border-[var(--border-base)] px-3 py-1">
                    {quote.chapters.map((ch) => (
                      <div
                        key={ch.index}
                        className="flex items-center justify-between gap-3 py-1.5 text-xs"
                      >
                        <span className="truncate text-[var(--text-secondary)]">{ch.title}</span>
                        <span className="shrink-0 font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                          p. {ch.pageStart}–{ch.pageEnd}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {quote.isScannedLikely && (
                <div className="flex items-start gap-2.5 border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    Image-heavy or scanned PDF detected ({quote.estimatedVisionPages} vision pages).
                    Every page is rendered cleanly for vision reading, and incomplete chapters refund automatically.
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>Your credit balance</span>
                <span className="font-mono tabular-nums text-[var(--text-primary)]">
                  {quote.balanceCredits.toFixed(2)} cr
                </span>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                {quote.trialEnabled && quote.trialEligible && (
                  <button
                    type="button"
                    disabled={starting}
                    onClick={() => void handleStart({ useTrial: true, onlyChapter1: true })}
                    className="glass-button inline-flex items-center gap-2 px-4 py-2 text-sm disabled:opacity-50"
                  >
                    <Sparkles className="h-4 w-4" />
                    Try Chapter 1 free
                  </button>
                )}

                {quote.balanceCredits >= activeCreditsRequired ? (
                  <button
                    type="button"
                    disabled={starting}
                    onClick={() => void handleStart()}
                    className="btn-primary px-4 py-2 text-sm disabled:opacity-50"
                  >
                    {starting
                      ? 'Reserving...'
                      : `Start whole-book ingestion (${activeCreditsRequired} cr)`}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      closePdfUpload();
                      setView('settings');
                    }}
                    className="btn-primary px-4 py-2 text-sm"
                  >
                    Buy credits in Settings
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
