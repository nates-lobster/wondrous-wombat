import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Coins,
  Download,
  Eye,
  FileUp,
  KeyRound,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useOsmosis } from '../context/OsmosisContext';
import { api } from '../core/storage';
import {
  computePdfSheetForBookPage,
  deriveLinearOffset,
  describePrintedPagesOnSheet,
  type PagesPerSheet,
  type SpreadSide,
} from '../core/pdfLayout';
import {
  ONBOARDING_PDF_DONE_EVENT,
  ONBOARDING_PDF_STEP_EVENT,
} from '../core/version';
import type {
  GenerationConfig,
  ItemizedQuoteBreakdown,
  PdfQuoteResponse,
  SourceDocumentSummary,
  TokenPricingParams,
} from '../core/types';
import { EmbeddedPdfViewer } from './EmbeddedPdfViewer';
import { Portal, Z_MODAL } from './ui/Portal';
import { useToast } from './ui/ToastProvider';
import { Modal } from './ui/Modal';

type WorkflowStep = 1 | 2 | 3 | 4;

interface ManualTocRow {
  key: string;
  title: string;
  tocStart: string;
  tocEnd: string;
  included: boolean;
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

const DEFAULT_CONFIG: GenerationConfig = {
  includeMcq: true,
  mcqCount: 100,
  includeFrq: true,
  frqCount: 15,
  includeCards: true,
  cardCount: 16,
};

const DEFAULT_PRICING: TokenPricingParams = {
  primaryInputPer1MUsd: 0.3,
  primaryOutputPer1MUsd: 2.5,
  lightInputPer1MUsd: 0.1,
  lightOutputPer1MUsd: 0.4,
  avgTokensPerPageInput: 1400,
  avgTokensPerMcqOutput: 190,
  avgTokensPerMcqFoilInput: 65,
  avgTokensPerMcqFoilOutput: 55,
  avgTokensPerFrqOutput: 150,
  avgTokensPerCardOutput: 85,
  avgTokensPerTopicLockInput: 1800,
  avgTokensPerTopicLockOutput: 220,
  markupMultiplier: 2.0,
  usdPerCredit: 0.01,
};

const STAGE_LABELS: Record<string, string> = {
  queued: 'Queued',
  render_index: 'Rendering pages',
  topic_lock: 'Locking topics',
  pass1_generate: 'Generating items',
  pass2_foils: 'Building distractors',
  verify_hydrate: 'Verifying citations',
  done: 'Done',
  failed: 'Failed',
};

const STEPS: Array<{ num: WorkflowStep; label: string }> = [
  { num: 1, label: 'Upload' },
  { num: 2, label: 'Chapters' },
  { num: 3, label: 'Configure' },
  { num: 4, label: 'Generate' },
];

function computeLocalItemizedQuote(
  pageCount: number,
  chapterCount: number,
  config: GenerationConfig,
  pricing: TokenPricingParams
): ItemizedQuoteBreakdown {
  const safePages = Math.max(0, Math.floor(pageCount || 0));
  const safeChapters = Math.max(0, Math.floor(chapterCount || 0));

  const totalMcqs = config.includeMcq ? safeChapters * Math.max(0, Math.floor(config.mcqCount || 0)) : 0;
  const totalFrqs = config.includeFrq ? safeChapters * Math.max(0, Math.floor(config.frqCount || 0)) : 0;
  const totalCards = config.includeCards ? safeChapters * Math.max(0, Math.floor(config.cardCount || 0)) : 0;

  const pagesInputTokens = safePages * pricing.avgTokensPerPageInput;
  const topicLockInputTokens = safeChapters * pricing.avgTokensPerTopicLockInput;
  const foilInputTokens = totalMcqs * pricing.avgTokensPerMcqFoilInput;

  const mcqPrimaryOutTokens = totalMcqs * pricing.avgTokensPerMcqOutput;
  const mcqFoilOutTokens = totalMcqs * pricing.avgTokensPerMcqFoilOutput;
  const frqOutTokens = totalFrqs * pricing.avgTokensPerFrqOutput;
  const cardOutTokens = totalCards * pricing.avgTokensPerCardOutput;
  const topicLockOutTokens = safeChapters * pricing.avgTokensPerTopicLockOutput;

  const pagesUsd =
    (pagesInputTokens / 1_000_000) * pricing.primaryInputPer1MUsd +
    (topicLockInputTokens / 1_000_000) * pricing.lightInputPer1MUsd +
    (topicLockOutTokens / 1_000_000) * pricing.lightOutputPer1MUsd;
  const mcqUsd =
    (mcqPrimaryOutTokens / 1_000_000) * pricing.primaryOutputPer1MUsd +
    (foilInputTokens / 1_000_000) * pricing.lightInputPer1MUsd +
    (mcqFoilOutTokens / 1_000_000) * pricing.lightOutputPer1MUsd;
  const frqUsd = (frqOutTokens / 1_000_000) * pricing.primaryOutputPer1MUsd;
  const cardUsd = (cardOutTokens / 1_000_000) * pricing.primaryOutputPer1MUsd;

  const estimatedApiCostUsd = pagesUsd + mcqUsd + frqUsd + cardUsd;
  const billedUsd = estimatedApiCostUsd * pricing.markupMultiplier;
  const toCredits = (usd: number) => Number(((usd * pricing.markupMultiplier) / pricing.usdPerCredit).toFixed(1));
  const hasWork = safePages > 0 && (totalMcqs > 0 || totalFrqs > 0 || totalCards > 0);

  return {
    pageCount: safePages,
    chapterCount: safeChapters,
    totalMcqs,
    totalFrqs,
    totalCards,
    inputTokens: Math.round(pagesInputTokens + topicLockInputTokens + foilInputTokens),
    outputTokens: Math.round(mcqPrimaryOutTokens + mcqFoilOutTokens + frqOutTokens + cardOutTokens + topicLockOutTokens),
    estimatedApiCostUsd: Number(estimatedApiCostUsd.toFixed(4)),
    billedUsd: Number(billedUsd.toFixed(4)),
    creditsRequired: hasWork ? Math.max(1, Math.ceil(billedUsd / pricing.usdPerCredit)) : 0,
    pagesCredits: toCredits(pagesUsd),
    mcqCredits: toCredits(mcqUsd),
    frqCredits: toCredits(frqUsd),
    cardCredits: toCredits(cardUsd),
  };
}

function parseQuickTocPaste(rawText: string): ManualTocRow[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const rows: ManualTocRow[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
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

export function PdfUploadQuoteModal() {
  const {
    pdfUploadOpen,
    pdfUploadOnboardingMode,
    closePdfUpload,
    activeWorkspace,
    user,
    openAuthModal,
    syncNow,
    refreshAccount,
    setView,
  } = useOsmosis();
  const { pushToast } = useToast();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const lastDoneCountRef = useRef<number>(0);
  const configSaveTimerRef = useRef<number | null>(null);
  const onboardingDoneFiredRef = useRef(false);

  const [step, setStep] = useState<WorkflowStep>(1);
  const [uploadPct, setUploadPct] = useState(0);
  const [quoting, setQuoting] = useState(false);
  const [savingToc, setSavingToc] = useState(false);
  const [starting, setStarting] = useState(false);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);
  const [retryingJobId, setRetryingJobId] = useState<string | null>(null);
  const [retryingAll, setRetryingAll] = useState(false);
  const [exportingDocId, setExportingDocId] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [showCostBreakdown, setShowCostBreakdown] = useState(false);

  const [savedDocs, setSavedDocs] = useState<SourceDocumentSummary[]>([]);
  const [fetchedBalance, setFetchedBalance] = useState<number | null>(null);
  const [quote, setQuote] = useState<PdfQuoteResponse | null>(null);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [activeDocTitle, setActiveDocTitle] = useState('textbook');
  const [pricing, setPricing] = useState<TokenPricingParams>(DEFAULT_PRICING);
  const [genConfig, setGenConfig] = useState<GenerationConfig>(DEFAULT_CONFIG);

  const [localPdfBuffer, setLocalPdfBuffer] = useState<ArrayBuffer | null>(null);
  const [viewerPage, setViewerPage] = useState(1);
  const [pagesPerSheet, setPagesPerSheet] = useState<PagesPerSheet>(1);
  const [anchorPdfPage, setAnchorPdfPage] = useState(1);
  const [anchorPrintedInput, setAnchorPrintedInput] = useState('1');
  const [anchorSide, setAnchorSide] = useState<SpreadSide>('left');
  const [mobileViewerOpen, setMobileViewerOpen] = useState(false);

  const [tocRows, setTocRows] = useState<ManualTocRow[]>([]);
  const [pageOffsetInput, setPageOffsetInput] = useState('0');
  const [tocDirty, setTocDirty] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [showPasteBox, setShowPasteBox] = useState(false);

  const [bypassPhrase, setBypassPhrase] = useState('');
  const [reoffsetDelta, setReoffsetDelta] = useState('0');
  const [shiftingOffset, setShiftingOffset] = useState(false);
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
      setStep(1);
      setQuote(null);
      setActiveDocId(null);
      setActiveDocTitle('textbook');
      setProgress([]);
      setErrorMsg(null);
      setQuoting(false);
      setSavingToc(false);
      setStarting(false);
      setRetryingAll(false);
      setExportingDocId(null);
      setRestoring(false);
      setUploadPct(0);
      setTocRows([]);
      setPageOffsetInput('0');
      setTocDirty(false);
      setPasteText('');
      setShowPasteBox(false);
      setBypassPhrase('');
      setReoffsetDelta('0');
      setShiftingOffset(false);
      setShowCostBreakdown(false);
      setFetchedBalance(null);
      setGenConfig(DEFAULT_CONFIG);
      setLocalPdfBuffer(null);
      setViewerPage(1);
      setPagesPerSheet(1);
      setAnchorPdfPage(1);
      setAnchorPrintedInput('1');
      setAnchorSide('left');
      setMobileViewerOpen(false);
      onboardingDoneFiredRef.current = false;
      lastDoneCountRef.current = 0;
      if (configSaveTimerRef.current) {
        window.clearTimeout(configSaveTimerRef.current);
        configSaveTimerRef.current = null;
      }
    } else if (user) {
      void loadSavedDocuments();
      void api
        .getBillingPacks()
        .then((res) => {
          if (typeof res.balanceCredits === 'number') {
            setFetchedBalance(res.balanceCredits);
          }
        })
        .catch(() => {});
    }
  }, [pdfUploadOpen, user]);

  // Notify floating onboarding wizard of current PDF step
  useEffect(() => {
    if (!pdfUploadOpen) return;
    window.dispatchEvent(
      new CustomEvent(ONBOARDING_PDF_STEP_EVENT, {
        detail: { step, onboardingMode: pdfUploadOnboardingMode },
      })
    );
  }, [pdfUploadOpen, step, pdfUploadOnboardingMode]);

  // Delta sync as chapters finish so newly generated study items appear right away
  useEffect(() => {
    if (!activeDocId || step !== 4) return;
    const doneCount = progress.filter((j) => j.stage === 'done').length;
    if (doneCount > lastDoneCountRef.current) {
      lastDoneCountRef.current = doneCount;
      void syncNow();
    }
    const ch1Ready = progress.some((j) => j.chapterIndex === 0 && j.stage === 'done');
    if (ch1Ready && pdfUploadOnboardingMode && !onboardingDoneFiredRef.current) {
      onboardingDoneFiredRef.current = true;
      window.dispatchEvent(
        new CustomEvent(ONBOARDING_PDF_DONE_EVENT, {
          detail: {
            documentId: activeDocId,
            chapterTitle: progress.find((j) => j.chapterIndex === 0)?.title || 'Chapter 1',
          },
        })
      );
    }
  }, [progress, activeDocId, step, syncNow, pdfUploadOnboardingMode]);

  // Live SSE progress + polling fallback on Step 4
  useEffect(() => {
    if (!activeDocId || step !== 4 || !pdfUploadOpen) return;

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
  }, [activeDocId, step, pdfUploadOpen]);

  const parsedAnchorPrinted = Number.isFinite(Number(anchorPrintedInput))
    ? Math.floor(Number(anchorPrintedInput))
    : 1;
  const syncAnchor = useMemo(
    () => ({
      pagesPerSheet,
      anchorPdfPage: Math.max(1, Math.floor(anchorPdfPage || 1)),
      anchorPrintedPage: parsedAnchorPrinted,
      anchorSide,
    }),
    [pagesPerSheet, anchorPdfPage, parsedAnchorPrinted, anchorSide]
  );
  const parsedOffset = useMemo(() => deriveLinearOffset(syncAnchor), [syncAnchor]);
  const currentViewerPrintedLabel = useMemo(
    () => describePrintedPagesOnSheet(viewerPage, syncAnchor),
    [viewerPage, syncAnchor]
  );

  const computedRows = useMemo(() => {
    if (!quote) return [];
    const includedIndexed = tocRows
      .map((row, origIdx) => {
        const tStart = Math.floor(Number(row.tocStart));
        const hasStart = row.tocStart.trim() !== '' && Number.isFinite(tStart);
        const pdfStart = hasStart ? computePdfSheetForBookPage(tStart, syncAnchor) : NaN;
        const hasEnd = row.tocEnd.trim() !== '' && Number.isFinite(Number(row.tocEnd));
        const explicitPdfEnd = hasEnd
          ? computePdfSheetForBookPage(Math.floor(Number(row.tocEnd)), syncAnchor)
          : undefined;
        return { origIdx, row, hasStart, pdfStart, explicitPdfEnd };
      })
      .filter((x) => x.row.included && x.hasStart)
      .sort((a, b) => a.pdfStart - b.pdfStart);

    const rangeByOrigIdx = new Map<number, { pdfStart: number; pdfEnd: number; inRange: boolean }>();
    for (let i = 0; i < includedIndexed.length; i++) {
      const item = includedIndexed[i];
      const nextItem = includedIndexed[i + 1];
      const rawEnd =
        item.explicitPdfEnd !== undefined
          ? item.explicitPdfEnd
          : nextItem
          ? Math.max(item.pdfStart, nextItem.pdfStart - (pagesPerSheet === 2 ? 0 : 1))
          : quote.pageCount;
      const pdfEnd = Math.min(quote.pageCount, rawEnd);
      const inRange = item.pdfStart >= 1 && item.pdfStart <= quote.pageCount && pdfEnd >= item.pdfStart;
      rangeByOrigIdx.set(item.origIdx, { pdfStart: item.pdfStart, pdfEnd, inRange });
    }
    return tocRows.map((row, origIdx) => ({
      row,
      range: rangeByOrigIdx.get(origIdx) || null,
    }));
  }, [quote, tocRows, syncAnchor, pagesPerSheet]);

  const includedComputed = computedRows.filter((x) => x.row.included && x.range && x.range.inRange);
  const effectiveChaptersForQuote = pdfUploadOnboardingMode
    ? includedComputed.slice(0, 1)
    : includedComputed;
  const liveChapterCount =
    step === 4
      ? progress.length || quote?.chapters.length || 0
      : effectiveChaptersForQuote.length || quote?.chapters.length || 0;
  const liveBillablePages =
    step === 2 && effectiveChaptersForQuote.length > 0
      ? effectiveChaptersForQuote.reduce((sum, x) => sum + Math.max(1, x.range!.pdfEnd - x.range!.pdfStart + 1), 0)
      : step === 3 && pdfUploadOnboardingMode && quote?.chapters[0]
      ? Math.max(1, quote.chapters[0].pageEnd - quote.chapters[0].pageStart + 1)
      : quote?.billablePages ?? 0;

  const liveCost = useMemo(
    () => computeLocalItemizedQuote(liveBillablePages, liveChapterCount, genConfig, pricing),
    [liveBillablePages, liveChapterCount, genConfig, pricing]
  );

  const scheduleConfigSave = (docId: string, nextCfg: GenerationConfig) => {
    if (configSaveTimerRef.current) window.clearTimeout(configSaveTimerRef.current);
    if (!nextCfg.includeMcq && !nextCfg.includeFrq && !nextCfg.includeCards) return;
    configSaveTimerRef.current = window.setTimeout(() => {
      void api.saveDocumentConfig(docId, nextCfg).catch(() => {
        // non-blocking auto-save
      });
    }, 500);
  };

  const updateGenConfig = (patch: Partial<GenerationConfig>) => {
    setGenConfig((prev) => {
      const next = { ...prev, ...patch };
      if (quote && step === 3) {
        scheduleConfigSave(quote.documentId, next);
      }
      return next;
    });
  };

  const hydrateDraftIntoWizard = (doc: SourceDocumentSummary) => {
    const offset = Number.isFinite(Number(doc.detectedPageOffset)) ? Math.floor(Number(doc.detectedPageOffset)) : 0;
    const restoredChapters = (doc.toc || []).map((ch, idx) => ({
      index: typeof ch.index === 'number' ? ch.index : idx,
      chapterId: ch.chapterId,
      title: ch.title || `Chapter ${idx + 1}`,
      pageStart: ch.pageStart,
      pageEnd: ch.pageEnd,
      printedPage: ch.printedPage ?? null,
      included: ch.included !== false,
    }));
    const restoredConfig = doc.generationConfig ?? DEFAULT_CONFIG;
    if (doc.tokenPricing) setPricing(doc.tokenPricing);
    setGenConfig(restoredConfig);
    setQuote({
      documentId: doc.id,
      assetId: doc.assetId,
      pdfUrl: doc.pdfUrl,
      pagesPerSheet: doc.pagesPerSheet === 2 ? 2 : 1,
      anchorPdfPage: doc.anchorPdfPage ?? null,
      anchorPrintedPage: doc.anchorPrintedPage ?? null,
      anchorSide: doc.anchorSide === 'right' ? 'right' : 'left',
      title: doc.title,
      pageCount: doc.pageCount,
      billablePages:
        doc.billablePages ??
        restoredChapters.reduce((acc, c) => acc + Math.max(1, c.pageEnd - c.pageStart + 1), 0),
      detectedPageOffset: offset,
      labelOffsetPrior: doc.offsetVerification?.labelPrior ?? null,
      offsetVerification: doc.offsetVerification ?? undefined,
      tocPagesDetected: doc.tocPagesDetected ?? [],
      tocConfirmed: doc.tocConfirmed,
      estimatedVisionPages: doc.billablePages ?? doc.pageCount,
      isScannedLikely: false,
      tocSource: doc.tocSource,
      chapters: restoredChapters,
      generationConfig: restoredConfig,
      tokenPricing: doc.tokenPricing,
      itemizedQuote: doc.itemizedQuote,
      creditsRequired: doc.itemizedQuote?.creditsRequired ?? 0,
      balanceCredits: fetchedBalance ?? 0,
      trialEligible: false,
      trialPageCap: 30,
      trialCoversChapter1: false,
      trialCh1Pages: 0,
    });
    const ch1StartPdf = restoredChapters[0]?.pageStart ?? 1;
    const ch1Printed =
      typeof restoredChapters[0]?.printedPage === 'number' && restoredChapters[0].printedPage >= 1
        ? restoredChapters[0].printedPage
        : Math.max(1, ch1StartPdf - offset);
    setLocalPdfBuffer(null);
    setPagesPerSheet(doc.pagesPerSheet === 2 ? 2 : 1);
    setAnchorPdfPage(doc.anchorPdfPage ?? ch1StartPdf);
    setAnchorPrintedInput(String(doc.anchorPrintedPage ?? ch1Printed));
    setAnchorSide(doc.anchorSide === 'right' ? 'right' : 'left');
    setViewerPage(doc.anchorPdfPage ?? ch1StartPdf);
    setPageOffsetInput(String(offset));
    setTocRows(
      restoredChapters.map((ch, idx) => ({
        key: `res-${idx}-${ch.pageStart}`,
        title: ch.title,
        tocStart: String(
          typeof ch.printedPage === 'number' && ch.printedPage >= 1
            ? ch.printedPage
            : Math.max(1, ch.pageStart - offset)
        ),
        tocEnd: '',
        included: ch.included !== false,
      }))
    );
    setTocDirty(false);
    setErrorMsg(null);
    setActiveDocTitle(doc.title);

    if (doc.jobs && doc.jobs.length > 0) {
      setActiveDocId(doc.id);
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
      setStep(4);
    } else if (doc.tocConfirmed) {
      setActiveDocId(null);
      setStep(3);
    } else {
      setActiveDocId(null);
      setStep(2);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!user) {
      setErrorMsg('Sign in to run cloud PDF processing. You can still add questions manually below.');
      return;
    }
    setQuoting(true);
    setUploadPct(0);
    setErrorMsg(null);
    try {
      // Read locally right away so the embedded PDF viewer opens instantaneously in Step 2
      const bufferPromise = file.arrayBuffer().catch(() => null);
      const [q, buffer] = await Promise.all([
        api.quotePdfFile(file, {
          workspaceId: activeWorkspace.id,
          title: file.name.replace(/\.pdf$/i, ''),
          mcqDensity: 100,
          onProgress: setUploadPct,
        }),
        bufferPromise,
      ]);
      setLocalPdfBuffer(buffer);
      setQuote(q);
      if (typeof q.balanceCredits === 'number') {
        setFetchedBalance(q.balanceCredits);
      }
      setActiveDocTitle(q.title);
      if (q.tokenPricing) setPricing(q.tokenPricing);
      setGenConfig(q.generationConfig ?? DEFAULT_CONFIG);
      const offset = Number.isFinite(Number(q.detectedPageOffset)) ? Math.floor(Number(q.detectedPageOffset)) : 0;
      const initialCh1Pdf = Math.max(1, q.chapters[0]?.pageStart ?? 1);
      const initialCh1Printed =
        typeof q.chapters[0]?.printedPage === 'number' && q.chapters[0].printedPage >= 1
          ? q.chapters[0].printedPage
          : Math.max(1, initialCh1Pdf - offset);
      setPagesPerSheet(q.pagesPerSheet === 2 ? 2 : 1);
      setAnchorPdfPage(initialCh1Pdf);
      setAnchorPrintedInput(String(initialCh1Printed));
      setAnchorSide('left');
      setViewerPage(initialCh1Pdf);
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
          tocEnd: '',
          included: ch.included !== false,
        }))
      );
      setTocDirty(false);
      setStep(2);
      void loadSavedDocuments();
    } catch (err) {
      setErrorMsg((err as Error).message || 'Could not inspect PDF.');
    } finally {
      setQuoting(false);
    }
  };

  const handleParsePaste = () => {
    const parsed = parseQuickTocPaste(pasteText);
    if (parsed.length === 0) {
      setErrorMsg('No lines matched. Try one per line like "1, 1" or "12, 412, 448".');
      return;
    }
    setErrorMsg(null);
    setTocRows(parsed);
    setTocDirty(true);
    setShowPasteBox(false);
    pushToast(`Loaded ${parsed.length} chapter line${parsed.length === 1 ? '' : 's'}. Review and confirm.`, 'success');
  };

  const handleConfirmChaptersAndContinue = async () => {
    if (!quote) return;
    const entries = tocRows
      .filter((r) => r.tocStart.trim() !== '' && Number.isFinite(Number(r.tocStart)))
      .map((r) => ({
        title: r.title.trim(),
        tocStart: Number(r.tocStart),
        tocEnd: r.tocEnd.trim() === '' ? null : Number(r.tocEnd),
        included: r.included,
      }));
    if (!entries.some((e) => e.included)) {
      setErrorMsg('Check at least one chapter with a valid starting page.');
      return;
    }
    setSavingToc(true);
    setErrorMsg(null);
    try {
      const updated = await api.updateDocumentToc(quote.documentId, {
        entries,
        pageOffset: parsedOffset,
        pagesPerSheet,
        anchorPdfPage: syncAnchor.anchorPdfPage,
        anchorPrintedPage: syncAnchor.anchorPrintedPage,
        anchorSide: syncAnchor.anchorSide,
        mcqDensity: genConfig.mcqCount,
      });
      if (updated.tokenPricing) setPricing(updated.tokenPricing);
      setQuote((prev) =>
        prev
          ? {
              ...prev,
              tocSource: updated.tocSource,
              tocConfirmed: true,
              pagesPerSheet: updated.pagesPerSheet ?? pagesPerSheet,
              anchorPdfPage: updated.anchorPdfPage ?? syncAnchor.anchorPdfPage,
              anchorPrintedPage: updated.anchorPrintedPage ?? syncAnchor.anchorPrintedPage,
              anchorSide: updated.anchorSide ?? syncAnchor.anchorSide,
              chapters: updated.chapters,
              billablePages: updated.billablePages,
              detectedPageOffset: updated.pageOffset,
              offsetVerification: updated.offsetVerification ?? prev.offsetVerification,
              itemizedQuote: updated.itemizedQuote ?? prev.itemizedQuote,
              creditsRequired: updated.creditsRequired,
            }
          : prev
      );
      setTocDirty(false);
      setMobileViewerOpen(false);
      setStep(3);
      void loadSavedDocuments();
    } catch (err) {
      setErrorMsg((err as Error).message || 'Could not save chapters.');
    } finally {
      setSavingToc(false);
    }
  };

  const handleBeginGeneration = async () => {
    if (!quote) return;
    if (!genConfig.includeMcq && !genConfig.includeFrq && !genConfig.includeCards) {
      setErrorMsg('Enable at least one item type (MCQs, FRQs, or Key Point Cards).');
      return;
    }
    const useFreeCreditsFlow = pdfUploadOnboardingMode && !bypassPhrase.trim();
    if (!useFreeCreditsFlow && !bypassPhrase.trim()) {
      setErrorMsg('Enter the security phrase to begin.');
      return;
    }
    setStarting(true);
    setErrorMsg(null);
    try {
      const res = await api.startIngestion({
        documentId: quote.documentId,
        mcqDensity: genConfig.mcqCount,
        generationConfig: genConfig,
        ...(useFreeCreditsFlow
          ? { onlyChapter1: true, useFreeCredits: true }
          : { bypassPhrase: bypassPhrase.trim() }),
      });
      setActiveDocId(res.documentId);
      setActiveDocTitle(quote.title);
      const queuedList = useFreeCreditsFlow ? quote.chapters.slice(0, 1) : quote.chapters;
      setProgress(
        queuedList.map((ch) => ({
          chapterIndex: ch.index,
          title: ch.title,
          stage: 'queued',
          progressPct: 0,
        }))
      );
      if (useFreeCreditsFlow) {
        void refreshAccount();
      }
      void api
        .getBillingPacks()
        .then((b) => {
          if (typeof b.balanceCredits === 'number') setFetchedBalance(b.balanceCredits);
        })
        .catch(() => {});
      setStep(4);
      void loadSavedDocuments();
      pushToast(
        useFreeCreditsFlow
          ? 'Generating Chapter 1 with your free credits!'
          : `Queued ${res.queuedChapters} chapter${res.queuedChapters === 1 ? '' : 's'} chronologically.`,
        'success'
      );
    } catch (err) {
      setErrorMsg((err as Error).message || 'Could not start generation.');
    } finally {
      setStarting(false);
    }
  };

  const handleDeleteDocument = async (doc: SourceDocumentSummary) => {
    setDeletingDocId(doc.id);
    try {
      await api.deleteDocument(doc.id);
      setSavedDocs((prev) => prev.filter((d) => d.id !== doc.id));
      pushToast(`Deleted "${doc.title}".`, 'success');
    } catch (err) {
      pushToast((err as Error).message || 'Could not delete upload.', 'error');
    } finally {
      setDeletingDocId(null);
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
          ? `Re-queued ${res.retriedCount} failed chapter${res.retriedCount === 1 ? '' : 's'}.`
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
      pushToast('Downloaded progress JSON.', 'success');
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
      pushToast(`Restored ${res.imported} cached batch${res.imported === 1 ? '' : 'es'}.`, 'success');
    } catch (err) {
      pushToast((err as Error).message || 'Could not restore progress file.', 'error');
    } finally {
      setRestoring(false);
    }
  };

  const handleReoffsetActiveDoc = async () => {
    if (!activeDocId) return;
    const delta = Math.floor(Number(reoffsetDelta));
    if (!Number.isFinite(delta) || delta === 0) {
      pushToast('Enter a non-zero integer shift (e.g. +2 or -1).', 'error');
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

  const handleStartStudyingCh1 = async () => {
    await syncNow();
    closePdfUpload();
    setView('study');
  };

  const ch1Done = progress.some((j) => j.chapterIndex === 0 && j.stage === 'done');
  const failedCount = progress.filter((j) => j.stage === 'failed').length;
  const doneCount = progress.filter((j) => j.stage === 'done').length;
  const anyEnabled = genConfig.includeMcq || genConfig.includeFrq || genConfig.includeCards;
  const creditBalance = fetchedBalance ?? quote?.balanceCredits ?? 0;

  const costIndicator =
    user && step >= 2 && quote ? (
      <div className="relative">
        <button
          type="button"
          onClick={() => setShowCostBreakdown((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--glass-line)] bg-[var(--bg-subtle)]/75 px-3 py-1.5 font-mono text-xs tabular-nums text-[var(--text-primary)] transition-colors hover:border-[var(--accent)]"
          title="View credit cost and balance"
        >
          <Coins className="h-3.5 w-3.5 text-[var(--accent)]" />
          <span className="font-semibold">{liveCost.creditsRequired}</span>
          <span className="text-[11px] text-[var(--text-muted)]">cr</span>
        </button>
        {showCostBreakdown && (
          <div className="absolute right-0 top-full z-30 mt-2 w-72 rounded-2xl border border-[var(--glass-line-strong)] bg-[var(--bg-elevated)] p-4 text-xs shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--glass-line)] pb-2.5">
              <span className="font-semibold text-[var(--text-primary)]">Credit breakdown</span>
              <button
                type="button"
                onClick={() => setShowCostBreakdown(false)}
                className="rounded-full px-2 py-0.5 text-[11px] text-[var(--text-muted)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
              >
                Hide
              </button>
            </div>
            <div className="mt-3 space-y-1.5 font-mono text-[11px] tabular-nums">
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>Pages ({liveCost.pageCount} pp)</span>
                <span>{liveCost.pagesCredits} cr</span>
              </div>
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>MCQs ({liveCost.totalMcqs})</span>
                <span>{liveCost.mcqCredits} cr</span>
              </div>
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>FRQs ({liveCost.totalFrqs})</span>
                <span>{liveCost.frqCredits} cr</span>
              </div>
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>Cards ({liveCost.totalCards})</span>
                <span>{liveCost.cardCredits} cr</span>
              </div>
              <div className="mt-2 flex justify-between border-t border-[var(--glass-line)] pt-2 text-xs font-semibold text-[var(--text-primary)]">
                <span>Total cost</span>
                <span>{liveCost.creditsRequired} cr</span>
              </div>
              <div className="flex justify-between text-xs text-[var(--text-secondary)]">
                <span>Your balance</span>
                <span
                  className={`font-semibold ${
                    creditBalance < liveCost.creditsRequired
                      ? 'text-[var(--state-due)]'
                      : 'text-[var(--accent-text)]'
                  }`}
                >
                  {Math.round(creditBalance)} cr
                </span>
              </div>
            </div>
          </div>
        )}
      </div>
    ) : null;

  const modalTitle =
    step === 1
      ? 'Import textbook PDF'
      : step === 2
      ? 'Confirm chapters'
      : step === 3
      ? 'Configure generation'
      : activeDocTitle;

  const modalDesc =
    step === 1
      ? 'Upload a textbook or notes PDF to generate MCQs, free-response prompts, and key-point cards all at once.'
      : step === 2
      ? quote?.title
      : step === 3
      ? `Choose what to generate for ${liveChapterCount} chapter${liveChapterCount === 1 ? '' : 's'} (${liveBillablePages} pages).`
      : 'Chapters generate chronologically in the background — you can close this anytime.';

  return (
    <Modal
      open={pdfUploadOpen}
      onClose={closePdfUpload}
      title={modalTitle}
      description={modalDesc}
      size={step === 2 ? 'wide' : 'lg'}
      headerRight={costIndicator}
    >
      <div className="space-y-5">
        {/* Guided 4-step stepper (shown once signed in or advancing past Step 1) */}
        {user && (
          <div className="grid grid-cols-4 overflow-hidden rounded-2xl border border-[var(--border-base)] bg-[var(--bg-canvas)]/60">
            {STEPS.map((s) => {
              const isCurrent = step === s.num;
              const isDone = step > s.num;
              return (
                <div
                  key={s.num}
                  className={`flex items-center justify-center gap-1.5 border-r border-[var(--border-base)] px-2 py-2 text-xs last:border-r-0 ${
                    isCurrent
                      ? 'bg-[var(--accent)]/15 font-medium text-[var(--text-primary)]'
                      : isDone
                      ? 'text-[var(--text-secondary)]'
                      : 'text-[var(--text-muted)]'
                  }`}
                >
                  <span
                    className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full font-mono text-[10px] ${
                      isCurrent
                        ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                        : isDone
                        ? 'border border-[var(--accent)] text-[var(--accent)]'
                        : 'border border-[var(--border-strong)] text-[var(--text-muted)]'
                    }`}
                  >
                    {isDone ? <Check className="h-2.5 w-2.5" /> : s.num}
                  </span>
                  <span className="truncate">{s.label}</span>
                </div>
              );
            })}
          </div>
        )}

        {errorMsg && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs text-[var(--state-due)]">
            <span>{errorMsg}</span>
            {!user && (
              <button
                type="button"
                onClick={() => {
                  closePdfUpload();
                  openAuthModal('login');
                }}
                className="btn-primary rounded-full px-3 py-1 text-[11px] font-medium shrink-0"
              >
                Sign in
              </button>
            )}
          </div>
        )}

        {/* STEP 1 — UPLOAD & RESUME (accessible to both local/guest & signed-in users) */}
        {step === 1 && (
          <div className="space-y-5">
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
              className="flex cursor-pointer flex-col items-center justify-center gap-2.5 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--bg-subtle)]/25 px-6 py-10 text-center transition-colors hover:border-[var(--accent)] hover:bg-[var(--bg-subtle)]/45"
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
              />
              {quoting ? (
                <div className="w-full max-w-xs space-y-2.5">
                  <Loader2 className="mx-auto h-5 w-5 animate-spin text-[var(--accent)]" />
                  <div className="text-sm text-[var(--text-secondary)]">
                    {uploadPct < 100
                      ? `Uploading PDF · ${uploadPct}%`
                      : 'Detecting table of contents & page offset...'}
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full border border-[var(--border-base)] bg-[var(--bg-canvas)]">
                    <div
                      className="h-full bg-[var(--accent)] transition-all duration-150"
                      style={{ width: `${uploadPct}%` }}
                    />
                  </div>
                </div>
              ) : (
                <>
                  <FileUp className="h-6 w-6 text-[var(--accent)]" />
                  <div className="text-sm font-medium text-[var(--text-primary)]">
                    Drop or select a textbook PDF
                  </div>
                  <div className="text-xs text-[var(--text-muted)]">
                    Generates MCQs, FRQs &amp; cards together · Up to 850 pages
                  </div>
                  {!user && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        closePdfUpload();
                        openAuthModal('login');
                      }}
                      className="btn-glass mt-1 rounded-full px-3.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    >
                      Sign in for cloud PDF processing
                    </button>
                  )}
                </>
              )}
            </div>

            <div className="text-center">
              <button
                type="button"
                data-tour="free-json-trigger"
                onClick={() => {
                  (window as unknown as { __osmosisPendingManualOpen?: boolean }).__osmosisPendingManualOpen = true;
                  closePdfUpload();
                  setView('library');
                  window.dispatchEvent(new CustomEvent('osmosis:manual-author'));
                }}
                className="text-xs font-medium text-[var(--text-muted)] underline-offset-4 transition-colors hover:text-[var(--text-primary)] hover:underline"
              >
                Or use free JSON upload
              </button>
            </div>

              {savedDocs.length > 0 && (
                <div className="space-y-2">
                  <div className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                    Saved drafts &amp; books
                  </div>
                  <div className="max-h-64 divide-y divide-[var(--border-base)] overflow-y-auto rounded-2xl border border-[var(--border-base)] bg-[var(--bg-subtle)]/20">
                    {savedDocs.map((doc) => {
                      const isDraft = !doc.jobs || doc.jobs.length === 0;
                      const docDone = doc.jobs.filter((j) => j.stage === 'done').length;
                      const docFailed = doc.jobs.filter((j) => j.stage === 'failed').length;
                      const isRunning = doc.jobs.some(
                        (j) => !['done', 'failed', 'queued'].includes(j.stage)
                      );
                      const statusLine = isDraft
                        ? doc.tocConfirmed
                          ? 'Draft · Step 3: Configure'
                          : 'Draft · Step 2: Confirm chapters'
                        : `${docDone}/${doc.jobs.length} chapters done${
                            docFailed > 0 ? ` · ${docFailed} failed` : ''
                          }`;

                      return (
                        <div
                          key={doc.id}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium text-[var(--text-primary)]">
                              {doc.title}
                            </div>
                            <div className="font-mono text-[11px] text-[var(--text-muted)] tabular-nums">
                              {statusLine} · {doc.pageCount} pp
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {!isDraft && (
                              <button
                                type="button"
                                disabled={exportingDocId === doc.id}
                                onClick={() => void handleExportProgress(doc.id, doc.title)}
                                className="glass-button inline-flex items-center gap-1 px-2.5 py-1 text-[11px]"
                              >
                                <Download className="h-3 w-3" />
                                JSON
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => hydrateDraftIntoWizard(doc)}
                              className="btn-primary inline-flex items-center gap-1 px-2.5 py-1 text-[11px]"
                            >
                              {isDraft ? 'Continue' : 'View'}
                              <ArrowRight className="h-3 w-3" />
                            </button>
                            {!isRunning && (
                              <button
                                type="button"
                                disabled={deletingDocId === doc.id}
                                aria-label={`Delete ${doc.title}`}
                                onClick={() => void handleDeleteDocument(doc)}
                                className="inline-flex h-7 w-7 items-center justify-center text-[var(--text-muted)] transition-colors hover:text-[var(--state-due)]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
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

          {/* STEP 2 — CONFIRM CHAPTERS WITH SYNCED EMBEDDED PDF VIEWER */}
          {step === 2 && quote && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] lg:items-start">
                {/* Left column: Zero-math page sync + chapter table */}
                <div className="min-w-0 space-y-3.5">
                  {/* Zero-math synced offset bar */}
                  <div
                    data-tour="pdf-sync-controls"
                    className="space-y-2.5 rounded-2xl border border-[var(--border-base)] bg-[var(--bg-subtle)]/35 p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-[var(--text-primary)]">Sync PDF pages</span>
                        <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                          Viewer on PDF p. {viewerPage}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setMobileViewerOpen(true)}
                        className="btn-glass inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[11px] font-medium text-[var(--text-primary)] lg:hidden whitespace-nowrap"
                      >
                        <Eye className="h-3.5 w-3.5 text-[var(--accent)]" />
                        Preview PDF
                      </button>
                    </div>

                    {/* Pages per sheet selector (1-up vs 2-up spread) */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-[var(--text-secondary)]">
                        Pages shown per PDF sheet
                      </span>
                      <div className="inline-flex overflow-hidden rounded-lg border border-[var(--border-base)] bg-[var(--bg-canvas)]">
                        <button
                          type="button"
                          onClick={() => {
                            setPagesPerSheet(1);
                            setTocDirty(true);
                          }}
                          className={`px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                            pagesPerSheet === 1
                              ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          1 page / sheet
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setPagesPerSheet(2);
                            setTocDirty(true);
                          }}
                          className={`border-l border-[var(--border-base)] px-2.5 py-1.5 text-[11px] font-medium whitespace-nowrap transition-colors ${
                            pagesPerSheet === 2
                              ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          2 pages / sheet
                        </button>
                      </div>
                    </div>

                    {/* Printed page number input synced automatically to viewerPage */}
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-secondary)]">
                        <span>Page number written on PDF p. {anchorPdfPage}:</span>
                        <input
                          type="number"
                          value={anchorPrintedInput}
                          aria-label="Printed book page number visible on the PDF"
                          onChange={(e) => {
                            setAnchorPrintedInput(e.target.value);
                            setAnchorPdfPage(viewerPage);
                            setTocDirty(true);
                          }}
                          className="h-8 w-16 rounded-lg border border-[var(--border-base)] bg-[var(--bg-canvas)] px-2 text-center font-mono text-xs tabular-nums text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                        />
                      </label>
                      {pagesPerSheet === 2 && (
                        <div className="inline-flex overflow-hidden rounded-lg border border-[var(--border-base)] bg-[var(--bg-canvas)]">
                          <button
                            type="button"
                            onClick={() => {
                              setAnchorSide('left');
                              setTocDirty(true);
                            }}
                            className={`px-2 py-1 text-[11px] font-medium ${
                              anchorSide === 'left'
                                ? 'bg-[var(--accent)]/20 text-[var(--text-primary)]'
                                : 'text-[var(--text-muted)]'
                            }`}
                          >
                            Left
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setAnchorSide('right');
                              setTocDirty(true);
                            }}
                            className={`border-l border-[var(--border-base)] px-2 py-1 text-[11px] font-medium ${
                              anchorSide === 'right'
                                ? 'bg-[var(--accent)]/20 text-[var(--text-primary)]'
                                : 'text-[var(--text-muted)]'
                            }`}
                          >
                            Right
                          </button>
                        </div>
                      )}
                      {anchorPdfPage !== viewerPage && (
                        <button
                          type="button"
                          onClick={() => {
                            setAnchorPdfPage(viewerPage);
                            setTocDirty(true);
                          }}
                          className="btn-glass h-8 rounded-lg px-2.5 text-[11px] font-medium text-[var(--accent)] whitespace-nowrap"
                        >
                          Sync to p. {viewerPage}
                        </button>
                      )}
                    </div>

                    {/* Clear live summary */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-base)]/60 pt-2 font-mono text-[11px] tabular-nums">
                      <span className="text-[var(--text-secondary)]">
                        PDF {viewerPage} →{' '}
                        <span className="font-semibold text-[var(--text-primary)]">
                          {currentViewerPrintedLabel}
                        </span>
                      </span>
                      <span className="text-[var(--text-muted)]">
                        {pagesPerSheet === 2
                          ? '2-up spread synced'
                          : `Offset ${parsedOffset >= 0 ? `+${parsedOffset}` : parsedOffset}`}
                      </span>
                    </div>
                  </div>

                  {/* Clean Chapter Review Table */}
                  <div className="overflow-hidden rounded-2xl border border-[var(--border-base)] bg-[var(--bg-canvas)]/40">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-base)] px-3 py-2 text-xs">
                      <div className="text-[var(--text-secondary)]">
                        <span className="font-mono font-semibold text-[var(--text-primary)]">
                          {includedComputed.length}
                        </span>{' '}
                        of {tocRows.length} selected ·{' '}
                        <span className="font-mono font-semibold text-[var(--text-primary)]">
                          {liveBillablePages}
                        </span>{' '}
                        sheets
                      </div>
                      <div className="flex items-center gap-3 text-[11px]">
                        <button
                          type="button"
                          onClick={() => {
                            const allOn = tocRows.every((r) => r.included);
                            setTocRows((prev) => prev.map((r) => ({ ...r, included: !allOn })));
                            setTocDirty(true);
                          }}
                          className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline whitespace-nowrap"
                        >
                          {tocRows.every((r) => r.included) ? 'Uncheck all' : 'Check all'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowPasteBox((v) => !v)}
                          className="font-mono text-[var(--accent)] hover:underline whitespace-nowrap"
                        >
                          {showPasteBox ? 'Hide paste' : 'Paste TOC'}
                        </button>
                      </div>
                    </div>

                    {showPasteBox && (
                      <div className="space-y-2 border-b border-[var(--border-base)] bg-[var(--bg-subtle)]/25 p-3">
                        <textarea
                          rows={4}
                          value={pasteText}
                          onChange={(e) => setPasteText(e.target.value)}
                          placeholder={'One chapter per line:\n1, 1\n2, 34\n3, 68\n12, 412, 448'}
                          className="w-full resize-y rounded-xl border border-[var(--border-base)] bg-[var(--bg-canvas)] p-2.5 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                        />
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={handleParsePaste}
                            className="glass-button px-3 py-1 text-[11px]"
                          >
                            Replace list
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-[1.75rem_1fr_4.2rem_4.2rem_5.6rem_1.75rem] gap-1.5 border-b border-[var(--border-base)] bg-[var(--bg-subtle)]/30 px-3 py-2 font-mono text-[10px] uppercase tracking-wider text-[var(--text-muted)]">
                      <span />
                      <span>Chapter title</span>
                      <span>Book p.</span>
                      <span>End</span>
                      <span>PDF</span>
                      <span />
                    </div>

                    <div className="max-h-72 divide-y divide-[var(--border-base)]/60 overflow-y-auto">
                      {computedRows.map(({ row, range }) => (
                        <div
                          key={row.key}
                          className={`grid grid-cols-[1.75rem_1fr_4.2rem_4.2rem_5.6rem_1.75rem] items-center gap-1.5 px-3 py-2 transition-opacity ${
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
                            className="min-w-0 rounded-lg border border-transparent bg-transparent px-1.5 py-1 text-xs text-[var(--text-primary)] hover:border-[var(--border-base)] focus:border-[var(--accent)] focus:bg-[var(--bg-canvas)] focus:outline-none"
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
                            className="rounded-lg border border-[var(--border-base)] bg-[var(--bg-canvas)] px-1.5 py-1 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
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
                            className="rounded-lg border border-[var(--border-base)] bg-[var(--bg-canvas)] px-1.5 py-1 font-mono text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={!row.included || !range?.inRange}
                            onClick={() => {
                              if (range?.inRange) {
                                setViewerPage(range.pdfStart);
                                if (window.innerWidth < 1024) setMobileViewerOpen(true);
                              }
                            }}
                            title="Jump embedded PDF viewer to this chapter"
                            className={`truncate text-left font-mono text-[11px] tabular-nums ${
                              !row.included
                                ? 'text-[var(--text-muted)] line-through'
                                : range?.inRange
                                ? 'text-[var(--accent)] hover:underline'
                                : 'text-[var(--state-due)]'
                            }`}
                          >
                            {!row.included
                              ? 'Skipped'
                              : range
                              ? range.inRange
                                ? `${range.pdfStart}–${range.pdfEnd}`
                                : 'Out of range'
                              : '—'}
                          </button>
                          <button
                            type="button"
                            aria-label="Remove row"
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

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-base)] px-3 py-2">
                      <button
                        type="button"
                        onClick={() => {
                          setTocRows((prev) => [
                            ...prev,
                            {
                              key: `add-${Date.now()}`,
                              title: `Chapter ${prev.length + 1}`,
                              tocStart: '',
                              tocEnd: '',
                              included: true,
                            },
                          ]);
                          setTocDirty(true);
                        }}
                        className="inline-flex items-center gap-1 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Add chapter
                      </button>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        Tap a PDF range to preview it.
                      </span>
                    </div>
                  </div>
                </div>

                {/* Right column (Desktop side-by-side): Live Embedded PDF Viewer */}
                <div className="hidden lg:block lg:sticky lg:top-0">
                  <EmbeddedPdfViewer
                    fileBuffer={localPdfBuffer}
                    pdfUrl={quote.pdfUrl}
                    currentPage={viewerPage}
                    onPageChange={setViewerPage}
                    syncedLabel={currentViewerPrintedLabel}
                  />
                </div>
              </div>

              {/* Footer navigation */}
              <div className="flex items-center justify-between gap-3 border-t border-[var(--border-base)] pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setStep(1);
                    setErrorMsg(null);
                    setMobileViewerOpen(false);
                    void loadSavedDocuments();
                  }}
                  className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back to uploads
                </button>
                <button
                  type="button"
                  disabled={savingToc || includedComputed.length === 0}
                  onClick={() => void handleConfirmChaptersAndContinue()}
                  className="btn-primary inline-flex items-center gap-1.5 px-5 py-2.5 text-sm disabled:opacity-50"
                >
                  {savingToc ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Saving...
                    </>
                  ) : (
                    <>
                      {tocDirty ? 'Save & continue' : 'Continue to configure'}
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </div>

              {/* Mobile PDF Viewer Bottom Sheet */}
              {mobileViewerOpen && (
                <Portal>
                  <div
                    className="fixed inset-0 flex items-end justify-center lg:hidden"
                    style={{ zIndex: Z_MODAL + 10 }}
                  >
                    <div
                      className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
                      onClick={() => setMobileViewerOpen(false)}
                    />
                    <div className="liquid-sheet relative z-10 flex w-full max-h-[85dvh] flex-col rounded-t-[26px] border-t border-[var(--glass-line)] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                      <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-[var(--text-muted)]/40" />
                      <div className="mb-2 flex items-center justify-between gap-2 px-1">
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                            PDF preview · Sheet {viewerPage}
                          </div>
                          <div className="font-mono text-[11px] text-[var(--accent)]">
                            Mapped to {currentViewerPrintedLabel}
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setAnchorPdfPage(viewerPage);
                              setTocDirty(true);
                              setMobileViewerOpen(false);
                            }}
                            className="btn-primary h-8 rounded-full px-3 text-[11px] whitespace-nowrap"
                          >
                            Sync p. {viewerPage}
                          </button>
                          <button
                            type="button"
                            aria-label="Close PDF preview"
                            onClick={() => setMobileViewerOpen(false)}
                            className="btn-glass inline-flex h-8 w-8 items-center justify-center rounded-full"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                      <EmbeddedPdfViewer
                        fileBuffer={localPdfBuffer}
                        pdfUrl={quote.pdfUrl}
                        currentPage={viewerPage}
                        onPageChange={setViewerPage}
                        syncedLabel={currentViewerPrintedLabel}
                        compact
                      />
                    </div>
                  </div>
                </Portal>
              )}
            </div>
          )}

          {/* STEP 3 — CONFIGURE & COST */}
          {step === 3 && quote && (
            <div className="space-y-4">
              <div className="divide-y divide-[var(--border-base)] overflow-hidden rounded-2xl border border-[var(--border-base)] bg-[var(--bg-canvas)]/45">
                {/* MCQs row */}
                <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 ${genConfig.includeMcq ? '' : 'opacity-55'}`}>
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={genConfig.includeMcq}
                      onChange={(e) => updateGenConfig({ includeMcq: e.target.checked })}
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                    <div>
                      <div className="text-sm font-medium text-[var(--text-primary)]">
                        Multiple Choice (MCQs)
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        Recommended: 100 per chapter · includes 3 plausible distractors
                      </div>
                    </div>
                  </label>
                  <div className="flex items-center gap-2">
                    {[50, 100, 150].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        disabled={!genConfig.includeMcq}
                        onClick={() => updateGenConfig({ mcqCount: preset })}
                        className={`rounded-full px-2.5 py-1 font-mono text-[11px] border transition-colors ${
                          genConfig.includeMcq && genConfig.mcqCount === preset
                            ? 'border-[var(--accent)] bg-[var(--accent)]/15 text-[var(--text-primary)]'
                            : 'border-[var(--border-base)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                    <input
                      type="number"
                      min={1}
                      max={250}
                      disabled={!genConfig.includeMcq}
                      value={genConfig.mcqCount}
                      aria-label="MCQs per chapter"
                      onChange={(e) =>
                        updateGenConfig({
                          mcqCount: Math.max(1, Math.min(250, Math.round(Number(e.target.value) || 1))),
                        })
                      }
                      className="w-16 rounded-xl border border-[var(--border-base)] bg-[var(--bg-canvas)] px-2 py-1 text-right font-mono text-xs tabular-nums text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                    <span className="text-[11px] text-[var(--text-muted)]">/ ch</span>
                  </div>
                </div>

                {/* FRQs row */}
                <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 ${genConfig.includeFrq ? '' : 'opacity-55'}`}>
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={genConfig.includeFrq}
                      onChange={(e) => updateGenConfig({ includeFrq: e.target.checked })}
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                    <div>
                      <div className="text-sm font-medium text-[var(--text-primary)]">
                        Free Response (FRQs)
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        Recommended: 15 per chapter · standalone single-question prompts
                      </div>
                    </div>
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={60}
                      disabled={!genConfig.includeFrq}
                      value={genConfig.frqCount}
                      aria-label="FRQs per chapter"
                      onChange={(e) =>
                        updateGenConfig({
                          frqCount: Math.max(1, Math.min(60, Math.round(Number(e.target.value) || 1))),
                        })
                      }
                      className="w-16 rounded-xl border border-[var(--border-base)] bg-[var(--bg-canvas)] px-2 py-1 text-right font-mono text-xs tabular-nums text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                    <span className="text-[11px] text-[var(--text-muted)]">/ ch</span>
                  </div>
                </div>

                {/* Key Point Cards row */}
                <div className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 ${genConfig.includeCards ? '' : 'opacity-55'}`}>
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={genConfig.includeCards}
                      onChange={(e) => updateGenConfig({ includeCards: e.target.checked })}
                      className="h-4 w-4 accent-[var(--accent)]"
                    />
                    <div>
                      <div className="text-sm font-medium text-[var(--text-primary)]">
                        Key Point Cards
                      </div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        Recommended: 16 per chapter · crisp 2–3 bullet cards
                      </div>
                    </div>
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      max={80}
                      disabled={!genConfig.includeCards}
                      value={genConfig.cardCount}
                      aria-label="Key Point Cards per chapter"
                      onChange={(e) =>
                        updateGenConfig({
                          cardCount: Math.max(1, Math.min(80, Math.round(Number(e.target.value) || 1))),
                        })
                      }
                      className="w-16 rounded-xl border border-[var(--border-base)] bg-[var(--bg-canvas)] px-2 py-1 text-right font-mono text-xs tabular-nums text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                    />
                    <span className="text-[11px] text-[var(--text-muted)]">/ ch</span>
                  </div>
                </div>
              </div>

              {/* Totals + credit cost & balance strip */}
              <div className="rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/30 p-3.5 space-y-3">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div>
                    <div className="font-mono text-base font-semibold tabular-nums text-[var(--text-primary)]">
                      {liveCost.totalMcqs}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">MCQs</div>
                  </div>
                  <div>
                    <div className="font-mono text-base font-semibold tabular-nums text-[var(--text-primary)]">
                      {liveCost.totalFrqs}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">FRQs</div>
                  </div>
                  <div>
                    <div className="font-mono text-base font-semibold tabular-nums text-[var(--text-primary)]">
                      {liveCost.totalCards}
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">Cards</div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--glass-line)] pt-2.5 text-xs">
                  <div className="flex items-center gap-2">
                    <Coins className="h-3.5 w-3.5 text-[var(--accent)]" />
                    <span className="text-[var(--text-secondary)]">Cost:</span>
                    <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                      {liveCost.creditsRequired} cr
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                      ({liveCost.pagesCredits} pages · {liveCost.mcqCredits} MCQ · {liveCost.frqCredits} FRQ · {liveCost.cardCredits} cards)
                    </span>
                  </div>
                  <div className="font-mono text-xs tabular-nums">
                    <span className="text-[var(--text-muted)]">Balance: </span>
                    <span
                      className={`font-semibold ${
                        creditBalance < liveCost.creditsRequired
                          ? 'text-[var(--state-due)]'
                          : 'text-[var(--accent-text)]'
                      }`}
                    >
                      {Math.round(creditBalance)} cr
                    </span>
                  </div>
                </div>
              </div>

              {/* Onboarding free-credit Chapter 1 mode OR testing security phrase gate */}
              {pdfUploadOnboardingMode ? (
                <div className="space-y-2 rounded-2xl border border-[var(--accent-border)] bg-[var(--accent-soft)]/50 p-3.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                      <Coins className="h-3.5 w-3.5 text-[var(--accent)]" />
                      First-chapter walkthrough (free credits)
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-[var(--accent)]">
                      Balance: {Math.round(creditBalance)} cr
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                    We will generate Chapter 1 using your free credits so you can test your first real lesson right away.
                  </p>
                </div>
              ) : (
                <div className="space-y-2 rounded-2xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/25 p-3.5">
                  <label className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-primary)]">
                    <KeyRound className="h-3.5 w-3.5 text-[var(--accent)]" />
                    Security phrase (required to begin)
                  </label>
                  <input
                    type="password"
                    value={bypassPhrase}
                    onChange={(e) => {
                      setBypassPhrase(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    placeholder="Enter testing security phrase"
                    autoComplete="off"
                    className="w-full rounded-xl border border-[var(--border-base)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Credit cost shown above is bypassed while entering the testing phrase.
                  </p>
                </div>
              )}

              {/* Footer navigation */}
              <div className="flex items-center justify-between gap-3 border-t border-[var(--border-base)] pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setStep(2);
                    setErrorMsg(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back to chapters
                </button>
                <button
                  type="button"
                  disabled={starting || !anyEnabled || (!pdfUploadOnboardingMode && !bypassPhrase.trim())}
                  onClick={() => void handleBeginGeneration()}
                  className="btn-primary inline-flex items-center gap-1.5 rounded-full px-5 py-2.5 text-sm disabled:opacity-50"
                >
                  {starting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Starting...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      {pdfUploadOnboardingMode ? 'Generate Chapter 1' : 'Begin generation'}
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* STEP 4 — GENERATING (BACKGROUND-SAFE) */}
          {step === 4 && activeDocId && (
            <div className="space-y-4">
              {ch1Done && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--state-mastered)]/40 bg-[var(--state-mastered)]/10 px-4 py-3">
                  <div className="text-xs text-[var(--text-primary)]">
                    <span className="font-medium">Chapter 1 is ready.</span> You can start studying while remaining chapters finish.
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleStartStudyingCh1()}
                    className="btn-primary inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Start studying Chapter 1
                  </button>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-mono text-xs text-[var(--text-muted)] tabular-nums">
                  {doneCount} / {progress.length} chapters done
                  {failedCount > 0 ? ` · ${failedCount} failed` : ''}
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

              <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                {progress.map((job) => {
                  const stageLabel = STAGE_LABELS[job.stage] || job.stage;
                  return (
                    <div
                      key={job.chapterIndex}
                      className="space-y-2 rounded-2xl border border-[var(--border-base)] bg-[var(--bg-subtle)]/30 p-3.5"
                    >
                      <div className="flex items-center justify-between gap-3 text-xs">
                        <span className="truncate font-medium text-[var(--text-primary)]">
                          {job.title}
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-[var(--text-muted)] tabular-nums">
                          {job.stage === 'done' && (
                            <CheckCircle2 className="h-3.5 w-3.5 text-[var(--state-mastered)]" />
                          )}
                          {job.stage !== 'done' && job.stage !== 'failed' && job.stage !== 'queued' && (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          )}
                          {stageLabel} · {job.progressPct}%
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full border border-[var(--border-base)] bg-[var(--bg-canvas)]">
                        <div
                          className="h-full bg-[var(--accent)] transition-all duration-300"
                          style={{ width: `${Math.max(0, Math.min(100, job.progressPct))}%` }}
                        />
                      </div>
                      {job.stage === 'done' && (
                        <div className="font-mono text-[11px] text-[var(--text-muted)]">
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

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-base)] pt-3 text-xs">
                <div className="flex items-center gap-1.5 text-[var(--text-muted)]">
                  <span>Shift page offset:</span>
                  <input
                    type="number"
                    value={reoffsetDelta}
                    onChange={(e) => setReoffsetDelta(e.target.value)}
                    aria-label="Shift page offset delta"
                    className="w-14 rounded-xl border border-[var(--border-base)] bg-[var(--bg-canvas)] px-1.5 py-1 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={shiftingOffset}
                    onClick={() => void handleReoffsetActiveDoc()}
                    className="glass-button px-2.5 py-1 text-[11px] disabled:opacity-50"
                  >
                    {shiftingOffset ? 'Shifting...' : 'Re-verify'}
                  </button>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setStep(1);
                      setActiveDocId(null);
                      setQuote(null);
                      setProgress([]);
                      void loadSavedDocuments();
                    }}
                    className="text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline"
                  >
                    Back to uploads
                  </button>
                  <button type="button" onClick={closePdfUpload} className="glass-button px-4 py-1.5 text-xs">
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
    </Modal>
  );
}
