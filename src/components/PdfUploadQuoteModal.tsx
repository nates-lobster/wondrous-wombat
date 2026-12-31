import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileUp,
  KeyRound,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useOsmosis } from '../context/OsmosisContext';
import { api } from '../core/storage';
import type { McqDensityOption, PdfQuoteResponse, SourceDocumentSummary } from '../core/types';
import { useToast } from './ui/ToastProvider';
import { Modal } from './ui/Modal';

interface ManualTocRow {
  key: string;
  title: string;
  tocStart: string;
  tocEnd: string;
  included: boolean;
}

function parseQuickTocPaste(rawText: string): ManualTocRow[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const rows: ManualTocRow[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Matches:
    //   "1, 1" | "1, 1, 33" | "Chapter 1: 1-33" | "Ch 2   34" | "3  68  95"
    const mRange = line.match(
      /^(?:chapter|ch\.?)?\s*([A-Za-z0-9]+(?:\s+[^,:\-\t]+)?)?\s*[,:\t-]\s*(\d+)\s*(?:[-–—,\t]\s*(\d+))?$/i
    );
    const mSpace = line.match(/^(?:(?:chapter|ch\.?)\s*)?(\d+)\s+(\d+)(?:\s+(\d+))?$/i);
    if (mRange) {
      const label = (mRange[1] || String(rows.length + 1)).trim();
      rows.push({
        key: `r-${Date.now()}-${i}`,
        title: /^\d+$/.test(label) ? `Chapter ${label}` : label,
        tocStart: mRange[2],
        tocEnd: mRange[3] || '',
        included: true,
      });
    } else if (mSpace) {
      rows.push({
        key: `r-${Date.now()}-${i}`,
        title: `Chapter ${mSpace[1]}`,
        tocStart: mSpace[2],
        tocEnd: mSpace[3] || '',
        included: true,
      });
    }
  }
  return rows;
}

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
    syncNow,
  } = useOsmosis();
  const { pushToast } = useToast();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const lastDoneCountRef = useRef<number>(0);

  const [uploadPct, setUploadPct] = useState<number>(0);
  const [quoting, setQuoting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null);
  const [retryingAll, setRetryingAll] = useState(false);
  const [exportingDocId, setExportingDocId] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [savedDocs, setSavedDocs] = useState<SourceDocumentSummary[]>([]);
  const [activeDocTitle, setActiveDocTitle] = useState<string>('textbook');
  const [density, setDensity] = useState<McqDensityOption>(100);
  const [showOutline, setShowOutline] = useState(true);
  const [tocDirty, setTocDirty] = useState(false);
  const [pageOffsetInput, setPageOffsetInput] = useState('0');
  const [tocRows, setTocRows] = useState<ManualTocRow[]>([]);
  const [pasteText, setPasteText] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);
  const [savingToc, setSavingToc] = useState(false);
  const [reoffsetDelta, setReoffsetDelta] = useState('0');
  const [shiftingOffset, setShiftingOffset] = useState(false);
  const [bypassPhrase, setBypassPhrase] = useState('');
  const [quote, setQuote] = useState<PdfQuoteResponse | null>(null);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [progress, setProgress] = useState<JobProgressItem[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadSavedDocuments = async () => {
    try {
      const { documents } = await api.listDocuments();
      setSavedDocs(documents as SourceDocumentSummary[]);
    } catch {
      // ignore transient list error
    }
  };

  useEffect(() => {
    if (!pdfUploadOpen) {
      setQuote(null);
      setActiveDocId(null);
      setProgress([]);
      setErrorMsg(null);
      setQuoting(false);
      setStarting(false);
      setRetryingAll(false);
      setExportingDocId(null);
      setRestoring(false);
      setUploadPct(0);
      setShowOutline(true);
      setTocDirty(false);
      setPageOffsetInput('0');
      setTocRows([]);
      setPasteText('');
      setShowPasteBox(false);
      setSavingToc(false);
      setReoffsetDelta('0');
      setShiftingOffset(false);
      setBypassPhrase('');
      setDensity(100);
      lastDoneCountRef.current = 0;
    } else if (user) {
      void loadSavedDocuments();
    }
  }, [pdfUploadOpen, user]);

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
      const offset = Number.isFinite(Number(q.detectedPageOffset)) ? Math.floor(Number(q.detectedPageOffset)) : 0;
      setPageOffsetInput(String(offset));
      setTocRows(
        q.chapters.map((ch, idx) => ({
          key: `init-${idx}-${ch.pageStart}`,
          title: ch.title || `Chapter ${idx + 1}`,
          tocStart: String(
            typeof ch.printedPage === 'number' && ch.printedPage >= 1
              ? ch.printedPage
              : Math.max(1, ch.pageStart - offset)
          ),
          tocEnd: '', // auto-computed from next included chapter unless user overrides
          included: ch.included !== false,
        }))
      );
      setShowOutline(true);
      setTocDirty(false);
      if (q.mcqDensity === 50 || q.mcqDensity === 100 || q.mcqDensity === 150) {
        setDensity(q.mcqDensity);
      }
    } catch (err) {
      setErrorMsg((err as Error).message || 'Could not inspect PDF.');
    } finally {
      setQuoting(false);
    }
  };

  const parsedOffset = Number.isFinite(Number(pageOffsetInput)) ? Math.floor(Number(pageOffsetInput)) : 0;

  // Compute live PDF ranges from included rows only (endPage flows from next included ordered chapter)
  const computedRows = React.useMemo(() => {
    if (!quote) return [];
    const includedIndexed = tocRows
      .map((row, origIdx) => {
        const tStart = Math.floor(Number(row.tocStart));
        const hasStart = row.tocStart.trim() !== '' && Number.isFinite(tStart);
        const pdfStart = hasStart ? tStart + parsedOffset : NaN;
        const hasEnd = row.tocEnd.trim() !== '' && Number.isFinite(Number(row.tocEnd));
        const explicitPdfEnd = hasEnd ? Math.floor(Number(row.tocEnd)) + parsedOffset : undefined;
        return { origIdx, row, hasStart, pdfStart, explicitPdfEnd };
      })
      .filter((x) => x.row.included && x.hasStart)
      .sort((a, b) => a.pdfStart - b.pdfStart);

    const rangeByOrigIdx = new Map<number, { pdfStart: number; pdfEnd: number; inRange: boolean }>();
    for (let i = 0; i < includedIndexed.length; i++) {
      const item = includedIndexed[i];
      const nextItem = includedIndexed[i + 1];
      const rawEnd = item.explicitPdfEnd !== undefined ? item.explicitPdfEnd : nextItem ? nextItem.pdfStart - 1 : quote.pageCount;
      const pdfEnd = Math.min(quote.pageCount, rawEnd);
      const inRange = item.pdfStart >= 1 && item.pdfStart <= quote.pageCount && pdfEnd >= item.pdfStart;
      rangeByOrigIdx.set(item.origIdx, { pdfStart: item.pdfStart, pdfEnd, inRange });
    }
    return tocRows.map((row, origIdx) => ({
      row,
      range: rangeByOrigIdx.get(origIdx) || null,
    }));
  }, [quote, tocRows, parsedOffset]);

  const includedComputed = computedRows.filter((x) => x.row.included && x.range && x.range.inRange);
  const liveSelectedChapters = includedComputed.length;
  const activeBillablePages =
    includedComputed.length > 0
      ? includedComputed.reduce((sum, x) => sum + Math.max(1, x.range!.pdfEnd - x.range!.pdfStart + 1), 0)
      : quote?.billablePages ?? 0;
  const baseRate = quote?.baseRateCreditsPerPage ?? 0;
  const activeCreditsRequired =
    tocDirty && baseRate > 0 && quote?.densityMultiplier
      ? Number((activeBillablePages * baseRate * quote.densityMultiplier).toFixed(2))
      : quote?.densityQuotes?.[density] ?? quote?.creditsRequired ?? 0;
  const activeEstimatedMcqs = (liveSelectedChapters || quote?.chapters.length || 0) * density;

  const handleParsePaste = () => {
    const parsed = parseQuickTocPaste(pasteText);
    if (parsed.length === 0) {
      setErrorMsg('No TOC lines matched. Try one per line like "1, 1" or "12, 412, 448".');
      return;
    }
    setErrorMsg(null);
    setTocRows(parsed);
    setTocDirty(true);
    setShowPasteBox(false);
    pushToast(`Loaded ${parsed.length} chapter line${parsed.length === 1 ? '' : 's'}. Review and confirm.`, 'success');
  };

  const persistConfirmedToc = async (silent = false) => {
    if (!quote) return null;
    const entries = tocRows
      .filter((r) => r.tocStart.trim() !== '' && Number.isFinite(Number(r.tocStart)))
      .map((r) => ({
        title: r.title.trim(),
        tocStart: Number(r.tocStart),
        tocEnd: r.tocEnd.trim() === '' ? null : Number(r.tocEnd),
        included: r.included,
      }));
    if (!entries.some((e) => e.included)) {
      throw new Error('Select at least one chapter with a valid starting page.');
    }
    setSavingToc(true);
    setErrorMsg(null);
    try {
      const updated = await api.updateDocumentToc(quote.documentId, {
        entries,
        pageOffset: parsedOffset,
        mcqDensity: density,
      });
      setQuote((prev) =>
        prev
          ? {
              ...prev,
              tocSource: updated.tocSource,
              chapters: updated.chapters,
              billablePages: updated.billablePages,
              densityQuotes: updated.densityQuotes,
              estimatedMcqs: updated.estimatedMcqs,
              creditsRequired: updated.creditsRequired,
              detectedPageOffset: updated.pageOffset,
              offsetVerification: updated.offsetVerification ?? prev.offsetVerification,
            }
          : prev
      );
      setTocDirty(false);
      if (!silent) {
        pushToast(`Saved ${updated.chapters.length} chapter${updated.chapters.length === 1 ? '' : 's'} (${updated.billablePages} pages).`, 'success');
      }
      return updated;
    } finally {
      setSavingToc(false);
    }
  };

  const handleApplyManualToc = async () => {
    try {
      await persistConfirmedToc(false);
    } catch (err) {
      setErrorMsg((err as Error).message || 'Could not save chapter selection.');
    }
  };

  const handleStart = async (opts: { useTrial?: boolean; onlyChapter1?: boolean } = {}) => {
    if (!quote) return;
    if (!bypassPhrase.trim()) {
      setErrorMsg('Enter the security phrase to proceed.');
      return;
    }
    setStarting(true);
    setErrorMsg(null);
    try {
      let chaptersToQueue = quote.chapters;
      if (tocDirty) {
        const updated = await persistConfirmedToc(true);
        if (updated) chaptersToQueue = updated.chapters;
      }
      const res = await api.startIngestion({
        documentId: quote.documentId,
        mcqDensity: density,
        bypassPhrase: bypassPhrase.trim(),
        useTrial: opts.useTrial,
        onlyChapter1: opts.onlyChapter1,
      });
      setActiveDocId(res.documentId);
      setActiveDocTitle(quote.title);
      setProgress(
        chaptersToQueue
          .slice(0, opts.onlyChapter1 ? 1 : chaptersToQueue.length)
          .map((ch) => ({
            chapterIndex: ch.index,
            title: ch.title,
            stage: 'queued',
            progressPct: 0,
          }))
      );
      pushToast(
        res.creditsBypassed
          ? `Queued ${res.queuedChapters} chapter${res.queuedChapters === 1 ? '' : 's'} (credits bypassed).`
          : opts.useTrial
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

  const handleReoffsetActiveDoc = async () => {
    if (!activeDocId) return;
    const delta = Math.floor(Number(reoffsetDelta));
    if (!Number.isFinite(delta) || delta === 0) {
      pushToast('Enter a non-zero integer page shift (e.g. +24 or -4).', 'error');
      return;
    }
    setShiftingOffset(true);
    try {
      const res = await api.reoffsetDocument(activeDocId, delta);
      setReoffsetDelta('0');
      void syncNow();
      pushToast(
        `Shifted ranges by ${delta > 0 ? `+${delta}` : delta} pp · re-verified ${res.citationsVerified}/${res.citationsUpdated} citations (0 credits).`,
        'success'
      );
    } catch (err) {
      pushToast((err as Error).message || 'Could not shift page offset.', 'error');
    } finally {
      setShiftingOffset(false);
    }
  };

  const tocLabel =
    quote?.tocSource === 'manual'
      ? 'Confirmed chapters'
      : quote?.tocSource === 'llm_composed'
      ? 'Composed from 3-fold TOC scan'
      : quote?.tocSource === 'bookmarks'
      ? 'From PDF bookmarks'
      : quote?.tocSource === 'draft_heuristic'
      ? 'Draft from TOC pages'
      : quote?.tocSource === 'llm_fallback'
      ? 'From contents pages'
      : 'Even chapter spans';

  const handleRetryAllFailed = async (docId: string) => {
    setRetryingAll(true);
    try {
      const res = await api.retryFailedChapters(docId);
      setProgress((prev) =>
        prev.map((j) =>
          j.stage === 'failed' ? { ...j, stage: 'queued', progressPct: 0, errorMessage: null } : j
        )
      );
      pushToast(
        res.retriedCount > 0
          ? `Re-queued ${res.retriedCount} failed chapter${res.retriedCount === 1 ? '' : 's'} using cached main-model output.`
          : 'No failed chapters to retry.',
        'success'
      );
    } catch (err) {
      pushToast((err as Error).message || 'Could not retry failed chapters.', 'error');
    } finally {
      setRetryingAll(false);
    }
  };

  const handleExportProgress = async (docId: string, title: string) => {
    setExportingDocId(docId);
    try {
      await api.exportDocumentProgress(docId, title);
      pushToast('Downloaded progress JSON with parsed outputs and stage cache.', 'success');
    } catch (err) {
      pushToast((err as Error).message || 'Could not export progress.', 'error');
    } finally {
      setExportingDocId(null);
    }
  };

  const handleRestoreProgressFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activeDocId) return;
    setRestoring(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { stageRuns?: unknown[] };
      if (!Array.isArray(parsed.stageRuns) || parsed.stageRuns.length === 0) {
        throw new Error('This file does not contain saved stageRuns.');
      }
      const res = await api.importDocumentStageRuns(activeDocId, parsed.stageRuns);
      pushToast(`Restored ${res.imported} cached batch${res.imported === 1 ? '' : 'es'}. You can retry failed chapters now.`, 'success');
    } catch (err) {
      pushToast((err as Error).message || 'Could not restore progress file.', 'error');
    } finally {
      setRestoring(false);
    }
  };

  const openSavedDocument = (doc: SourceDocumentSummary) => {
    setActiveDocId(doc.id);
    setActiveDocTitle(doc.title);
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
  };

  const failedCount = progress.filter((j) => j.stage === 'failed').length;

  return (
    <Modal
      open={pdfUploadOpen}
      onClose={closePdfUpload}
      title="Upload textbook PDF"
      description="Inspect or manually set chapter ranges from the TOC, pick MCQ density, and enter the security phrase to start."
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
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-medium text-[var(--text-primary)] truncate max-w-xs">
                {activeDocTitle}
              </div>
              <div className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                {progress.filter((j) => j.stage === 'done').length} / {progress.length} chapters done
                {failedCount > 0 ? ` · ${failedCount} failed` : ''}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                ref={restoreInputRef}
                type="file"
                accept="application/json,.json"
                onChange={(e) => void handleRestoreProgressFile(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={exportingDocId === activeDocId}
                onClick={() => void handleExportProgress(activeDocId, activeDocTitle)}
                className="glass-button inline-flex items-center gap-1 px-2.5 py-1 text-[11px]"
              >
                <Download className="h-3 w-3" />
                {exportingDocId === activeDocId ? 'Saving...' : 'Export JSON'}
              </button>
              <button
                type="button"
                disabled={restoring}
                onClick={() => restoreInputRef.current?.click()}
                className="glass-button inline-flex items-center gap-1 px-2.5 py-1 text-[11px]"
              >
                <Upload className="h-3 w-3" />
                {restoring ? 'Restoring...' : 'Restore'}
              </button>
              {failedCount > 0 && (
                <button
                  type="button"
                  disabled={retryingAll}
                  onClick={() => void handleRetryAllFailed(activeDocId)}
                  className="btn-primary inline-flex items-center gap-1 px-2.5 py-1 text-[11px]"
                >
                  <RotateCcw className="h-3 w-3" />
                  {retryingAll ? 'Retrying...' : `Retry failed (${failedCount})`}
                </button>
              )}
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
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-base)] pt-3 text-xs">
            <div className="flex items-center gap-1.5 text-[var(--text-muted)]">
              <span>Fix page offset:</span>
              <input
                type="number"
                value={reoffsetDelta}
                onChange={(e) => setReoffsetDelta(e.target.value)}
                aria-label="Shift page offset delta"
                className="w-16 border border-[var(--border-base)] bg-[var(--bg-canvas)] px-1.5 py-1 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
              />
              <button
                type="button"
                disabled={shiftingOffset}
                onClick={() => void handleReoffsetActiveDoc()}
                className="glass-button px-2.5 py-1 text-[11px] disabled:opacity-50"
              >
                {shiftingOffset ? 'Shifting...' : 'Shift & re-verify'}
              </button>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setActiveDocId(null);
                  setProgress([]);
                  void loadSavedDocuments();
                }}
                className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline-offset-2 hover:underline"
              >
                Back to uploads
              </button>
              <button type="button" onClick={closePdfUpload} className="glass-button shrink-0 px-4 py-2 text-sm">
                Close
              </button>
            </div>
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
                    {activeBillablePages}
                    {activeBillablePages !== quote.pageCount && (
                      <span className="text-[11px] font-normal text-[var(--text-muted)]">
                        /{quote.pageCount}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">Selected pages</div>
                </div>
                <div>
                  <div className="font-mono text-base font-semibold tabular-nums text-[var(--text-primary)]">
                    {liveSelectedChapters}
                    {liveSelectedChapters !== tocRows.length && (
                      <span className="text-[11px] font-normal text-[var(--text-muted)]">
                        /{tocRows.length}
                      </span>
                    )}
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
                  <div className="text-[11px] text-[var(--text-muted)]">Est. credits</div>
                </div>
              </div>

              {/* Pre-ingestion Review & Select Chapters Gate (expanded by default) */}
              <div className="border border-[var(--border-base)] bg-[var(--bg-canvas)]/50">
                <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setShowOutline((v) => !v)}
                    className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)] hover:text-[var(--accent)]"
                  >
                    <span>
                      Review chapters · {tocLabel}
                      {quote.tocPagesDetected && quote.tocPagesDetected.length > 0 && (
                        <span className="ml-1 font-mono font-normal text-[11px] text-[var(--text-muted)]">
                          (TOC pp. {quote.tocPagesDetected.join(', ')})
                        </span>
                      )}
                    </span>
                    {showOutline ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowPasteBox((v) => !v);
                      setShowOutline(true);
                    }}
                    className="font-mono text-[11px] text-[var(--accent)] hover:underline"
                  >
                    {showPasteBox ? 'Hide paste box' : 'Paste TOC lines'}
                  </button>
                </div>

                {showOutline && (
                  <div className="space-y-3 border-t border-[var(--border-base)] p-3">
                    {/* Single Offset Nudge + Content-Verified Status */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                        <span>PDF page offset</span>
                        <button
                          type="button"
                          aria-label="Decrease offset by 1"
                          onClick={() => {
                            setPageOffsetInput(String(parsedOffset - 1));
                            setTocDirty(true);
                          }}
                          className="glass-button h-6 w-6 font-mono text-xs"
                        >
                          -1
                        </button>
                        <input
                          type="number"
                          value={pageOffsetInput}
                          onChange={(e) => {
                            setPageOffsetInput(e.target.value);
                            setTocDirty(true);
                          }}
                          className="w-16 border border-[var(--border-base)] bg-[var(--bg-canvas)] px-2 py-1 text-center font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                        />
                        <button
                          type="button"
                          aria-label="Increase offset by 1"
                          onClick={() => {
                            setPageOffsetInput(String(parsedOffset + 1));
                            setTocDirty(true);
                          }}
                          className="glass-button h-6 w-6 font-mono text-xs"
                        >
                          +1
                        </button>
                      </div>
                      <div className="font-mono text-[11px] text-[var(--text-muted)]">
                        {quote.offsetVerification && quote.offsetVerification.confidence !== 'unverified' ? (
                          <span>
                            Verified {quote.offsetVerification.confidence} ({quote.offsetVerification.matchedEntries.length} matched)
                            {quote.labelOffsetPrior !== null &&
                              quote.labelOffsetPrior !== undefined &&
                              quote.labelOffsetPrior !== quote.offsetVerification.offset && (
                                <span className="ml-1 text-amber-300">
                                  · viewer prior {quote.labelOffsetPrior >= 0 ? `+${quote.labelOffsetPrior}` : quote.labelOffsetPrior} ignored
                                </span>
                              )}
                          </span>
                        ) : (
                          <span className="text-amber-300">
                            Unverified offset — check Chapter 1 PDF page
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="text-[11px] text-[var(--text-muted)]">
                      PDF page = TOC page + offset. Uncheck chapters to skip them; leave End blank to stop right before the next checked chapter.
                    </p>

                    {showPasteBox && (
                      <div className="space-y-2 border border-[var(--border-base)] bg-[var(--bg-subtle)]/30 p-2.5">
                        <textarea
                          rows={4}
                          value={pasteText}
                          onChange={(e) => setPasteText(e.target.value)}
                          placeholder={'One chapter per line:\n1, 1\n2, 34\n3, 68\n12, 412, 448'}
                          className="w-full resize-y border border-[var(--border-base)] bg-[var(--bg-canvas)] p-2 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                        />
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={handleParsePaste}
                            className="glass-button px-2.5 py-1 text-[11px]"
                          >
                            Parse lines
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-[1.5rem_1fr_4.25rem_4.25rem_5.5rem_1.5rem] gap-1.5 text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                      <span title="Include chapter">On</span>
                      <span>Title</span>
                      <span>TOC start</span>
                      <span>End</span>
                      <span>PDF range</span>
                      <span />
                    </div>
                    <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                      {computedRows.map(({ row, range }) => (
                        <div
                          key={row.key}
                          className={`grid grid-cols-[1.5rem_1fr_4.25rem_4.25rem_5.5rem_1.5rem] items-center gap-1.5 transition-opacity ${
                            row.included ? '' : 'opacity-45'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={row.included}
                            aria-label={`Include ${row.title}`}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setTocRows((prev) =>
                                prev.map((r) => (r.key === row.key ? { ...r, included: checked } : r))
                              );
                              setTocDirty(true);
                            }}
                            className="h-3.5 w-3.5 accent-[var(--accent)]"
                          />
                          <input
                            type="text"
                            value={row.title}
                            onChange={(e) => {
                              setTocRows((prev) =>
                                prev.map((r) => (r.key === row.key ? { ...r, title: e.target.value } : r))
                              );
                              setTocDirty(true);
                            }}
                            placeholder="Chapter title"
                            className="min-w-0 border border-[var(--border-base)] bg-[var(--bg-canvas)] px-2 py-1 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                          />
                          <input
                            type="number"
                            value={row.tocStart}
                            onChange={(e) => {
                              setTocRows((prev) =>
                                prev.map((r) => (r.key === row.key ? { ...r, tocStart: e.target.value } : r))
                              );
                              setTocDirty(true);
                            }}
                            placeholder="1"
                            className="border border-[var(--border-base)] bg-[var(--bg-canvas)] px-1.5 py-1 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                          />
                          <input
                            type="number"
                            value={row.tocEnd}
                            onChange={(e) => {
                              setTocRows((prev) =>
                                prev.map((r) => (r.key === row.key ? { ...r, tocEnd: e.target.value } : r))
                              );
                              setTocDirty(true);
                            }}
                            placeholder="auto"
                            className="border border-[var(--border-base)] bg-[var(--bg-canvas)] px-1.5 py-1 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                          />
                          <span
                            className={`truncate font-mono text-[11px] tabular-nums ${
                              !row.included
                                ? 'text-[var(--text-muted)] line-through'
                                : range?.inRange
                                ? 'text-[var(--text-secondary)]'
                                : 'text-[var(--state-due)]'
                            }`}
                          >
                            {!row.included
                              ? 'Skipped'
                              : range
                              ? range.inRange
                                ? `p.${range.pdfStart}–${range.pdfEnd}`
                                : 'Range err'
                              : '—'}
                          </span>
                          <button
                            type="button"
                            aria-label="Remove chapter row"
                            onClick={() => {
                              setTocRows((prev) => prev.filter((r) => r.key !== row.key));
                              setTocDirty(true);
                            }}
                            className="flex h-6 w-6 items-center justify-center text-[var(--text-muted)] hover:text-[var(--state-due)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setTocRows((prev) => [
                            ...prev,
                            {
                              key: `new-${Date.now()}-${prev.length}`,
                              title: `Chapter ${prev.length + 1}`,
                              tocStart: '',
                              tocEnd: '',
                              included: true,
                            },
                          ]);
                          setTocDirty(true);
                        }}
                        className="glass-button inline-flex items-center gap-1 px-2.5 py-1 text-[11px]"
                      >
                        <Plus className="h-3 w-3" />
                        Add chapter
                      </button>
                      <button
                        type="button"
                        disabled={savingToc || liveSelectedChapters === 0}
                        onClick={() => void handleApplyManualToc()}
                        className="glass-button px-3 py-1.5 text-xs disabled:opacity-50"
                      >
                        {savingToc ? 'Saving...' : tocDirty ? 'Save chapter selection' : 'Chapters saved'}
                      </button>
                    </div>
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

              {/* Required testing security phrase gate */}
              <div className="space-y-1.5 border border-[var(--border-base)] bg-[var(--bg-subtle)]/25 p-3">
                <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)]">
                  <KeyRound className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span>Security phrase (required to start)</span>
                </label>
                <input
                  type="password"
                  autoComplete="off"
                  value={bypassPhrase}
                  onChange={(e) => setBypassPhrase(e.target.value)}
                  placeholder="Enter testing phrase to skip credits"
                  className="w-full border border-[var(--border-base)] bg-[var(--bg-canvas)] px-3 py-2 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                />
                <p className="text-[11px] text-[var(--text-muted)]">
                  {quote.bypassPhraseConfigured === false
                    ? 'INGEST_BYPASS_PHRASE is not set on this server yet. Add it in Settings > Secrets to enable testing.'
                    : 'Cannot proceed without a valid phrase. Credits are skipped during testing when accepted.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                {quote.trialEnabled && quote.trialEligible && (
                  <button
                    type="button"
                    disabled={starting || !bypassPhrase.trim() || liveSelectedChapters === 0}
                    onClick={() => void handleStart({ useTrial: true, onlyChapter1: true })}
                    className="glass-button inline-flex items-center gap-2 px-4 py-2 text-sm disabled:opacity-50"
                  >
                    <Sparkles className="h-4 w-4" />
                    Try Chapter 1 free
                  </button>
                )}

                <button
                  type="button"
                  disabled={starting || !bypassPhrase.trim() || liveSelectedChapters === 0}
                  onClick={() => void handleStart()}
                  className="btn-primary px-4 py-2 text-sm disabled:opacity-50"
                >
                  {starting ? 'Starting...' : `Start ingestion (${liveSelectedChapters} ch)`}
                </button>
              </div>
            </div>
          )}

          {!quote && savedDocs.length > 0 && (
            <div className="space-y-2 border-t border-[var(--border-base)] pt-3">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
                Saved &amp; in-progress books
              </div>
              <div className="max-h-48 divide-y divide-[var(--border-hairline)] overflow-y-auto border border-[var(--border-base)] bg-[var(--bg-canvas)]/50">
                {savedDocs.map((doc) => {
                  const done = doc.jobs.filter((j) => j.stage === 'done').length;
                  const failed = doc.jobs.filter((j) => j.stage === 'failed').length;
                  return (
                    <div
                      key={doc.id}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[var(--text-primary)]">{doc.title}</div>
                        <div className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                          {doc.pageCount} pp · {done}/{doc.jobs.length} done
                          {failed > 0 ? ` · ${failed} failed` : ''}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          disabled={exportingDocId === doc.id}
                          onClick={() => void handleExportProgress(doc.id, doc.title)}
                          className="glass-button inline-flex items-center gap-1 px-2 py-1 text-[11px]"
                        >
                          <Download className="h-3 w-3" />
                          JSON
                        </button>
                        {doc.jobs.length > 0 && (
                          <button
                            type="button"
                            onClick={() => openSavedDocument(doc)}
                            className="btn-primary px-2.5 py-1 text-[11px]"
                          >
                            {failed > 0 ? 'Resume' : 'View'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
