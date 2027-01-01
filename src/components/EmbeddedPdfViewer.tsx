import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileWarning,
  Loader2,
  Maximize2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { getAuthToken } from '../core/storage';

interface EmbeddedPdfViewerProps {
  /** Local PDF bytes retained right after file selection for instant preview. */
  fileBuffer?: ArrayBuffer | null;
  /** Authenticated server URL for resumed drafts. */
  pdfUrl?: string | null;
  /** Controlled 1-indexed PDF sheet number. */
  currentPage: number;
  onPageChange: (page: number) => void;
  onTotalPages?: (total: number) => void;
  /** Optional caption shown in the toolbar (e.g. "pp. 1–2" or "Front matter"). */
  syncedLabel?: string;
  /** Compact height mode for mobile bottom sheet or tight layouts. */
  compact?: boolean;
  className?: string;
}

interface PdfDocLike {
  numPages: number;
  getPage: (pageNum: number) => Promise<{
    getViewport: (opts: { scale: number }) => { width: number; height: number };
    render: (opts: {
      canvasContext: CanvasRenderingContext2D;
      viewport: { width: number; height: number };
      canvas: HTMLCanvasElement;
    }) => { promise: Promise<void>; cancel?: () => void };
  }>;
  destroy?: () => Promise<void>;
}

export function EmbeddedPdfViewer({
  fileBuffer,
  pdfUrl,
  currentPage,
  onPageChange,
  onTotalPages,
  syncedLabel,
  compact = false,
  className = '',
}: EmbeddedPdfViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const docRef = useRef<PdfDocLike | null>(null);
  const renderTaskRef = useRef<{ cancel?: () => void } | null>(null);

  const [loadingDoc, setLoadingDoc] = useState(false);
  const [renderingPage, setRenderingPage] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [zoom, setZoom] = useState(1); // multiplier on fit-width scale
  const [pageInput, setPageInput] = useState(String(currentPage || 1));
  const [containerWidth, setContainerWidth] = useState(0);
  const [docReadySeq, setDocReadySeq] = useState(0);

  useEffect(() => {
    setPageInput(String(currentPage || 1));
  }, [currentPage]);

  // Observe container width for crisp fit-width rendering
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const nextW = Math.max(200, el.clientWidth - 20);
      setContainerWidth((prev) => (Math.abs(prev - nextW) > 6 ? nextW : prev));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Load PDF document once per source (buffer or pdfUrl)
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!fileBuffer && !pdfUrl) {
        setErrorMsg(null);
        setNumPages(0);
        return;
      }
      setLoadingDoc(true);
      setErrorMsg(null);

      // Tear down previous doc
      if (docRef.current?.destroy) {
        try {
          await docRef.current.destroy();
        } catch {
          // ignore
        }
        docRef.current = null;
      }

      try {
        const pdfjs = await import('pdfjs-dist');
        try {
          const workerMod = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
          if (workerMod?.default && pdfjs.GlobalWorkerOptions) {
            pdfjs.GlobalWorkerOptions.workerSrc = workerMod.default;
          }
        } catch {
          // Allow pdfjs fake-worker fallback if worker URL import isn't resolved
        }

        let bytes: Uint8Array;
        if (fileBuffer) {
          // Clone slice so pdf.js transferring buffer to worker never detaches caller's copy
          bytes = new Uint8Array(fileBuffer.slice(0));
        } else if (pdfUrl) {
          const token = getAuthToken();
          const res = await fetch(pdfUrl, {
            credentials: 'include',
            headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          });
          if (!res.ok) {
            throw new Error(`Could not load PDF preview (${res.status}).`);
          }
          const buf = await res.arrayBuffer();
          bytes = new Uint8Array(buf);
        } else {
          return;
        }

        if (cancelled) return;
        const task = pdfjs.getDocument({ data: bytes });
        const doc = (await task.promise) as unknown as PdfDocLike;
        if (cancelled) {
          await doc.destroy?.();
          return;
        }
        docRef.current = doc;
        setNumPages(doc.numPages);
        onTotalPages?.(doc.numPages);
        setDocReadySeq((s) => s + 1);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg((err as Error).message || 'Could not render PDF preview.');
        }
      } finally {
        if (!cancelled) setLoadingDoc(false);
      }
    };

    void load();
    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel?.();
    };
  }, [fileBuffer, pdfUrl]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      renderTaskRef.current?.cancel?.();
      void docRef.current?.destroy?.();
      docRef.current = null;
    };
  }, []);

  // Render active page to canvas
  useEffect(() => {
    const doc = docRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas || numPages <= 0 || containerWidth <= 0) return;

    let cancelled = false;
    const safePage = Math.max(1, Math.min(numPages, Math.floor(currentPage || 1)));
    renderTaskRef.current?.cancel?.();
    setRenderingPage(true);

    (async () => {
      try {
        const page = await doc.getPage(safePage);
        if (cancelled) return;
        const baseViewport = page.getViewport({ scale: 1 });
        const fitScale = containerWidth / Math.max(1, baseViewport.width);
        const cssScale = Math.max(0.35, Math.min(2.8, fitScale * zoom));
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const viewport = page.getViewport({ scale: cssScale * dpr });

        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        canvas.style.width = `${Math.ceil(viewport.width / dpr)}px`;
        canvas.style.height = `${Math.ceil(viewport.height / dpr)}px`;

        const ctx = canvas.getContext('2d');
        if (!ctx || cancelled) return;
        const task = page.render({ canvasContext: ctx, viewport, canvas });
        renderTaskRef.current = task;
        await task.promise;
      } catch (err) {
        const name = (err as Error)?.name || '';
        if (!cancelled && name !== 'RenderingCancelledException') {
          setErrorMsg((err as Error).message || 'Could not render this page.');
        }
      } finally {
        if (!cancelled) setRenderingPage(false);
      }
    })();

    return () => {
      cancelled = true;
      renderTaskRef.current?.cancel?.();
    };
  }, [docReadySeq, currentPage, numPages, zoom, containerWidth]);

  const safeCurrent = numPages > 0 ? Math.max(1, Math.min(numPages, currentPage)) : currentPage;

  const commitPageInput = () => {
    const parsed = Math.floor(Number(pageInput));
    if (!Number.isFinite(parsed) || numPages <= 0) {
      setPageInput(String(safeCurrent));
      return;
    }
    const clamped = Math.max(1, Math.min(numPages, parsed));
    setPageInput(String(clamped));
    if (clamped !== currentPage) onPageChange(clamped);
  };

  return (
    <div
      className={`flex flex-col overflow-hidden rounded-2xl border border-[var(--border-base)] bg-[var(--bg-canvas)]/70 ${className}`}
    >
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-base)] bg-[var(--bg-subtle)]/40 px-2.5 py-2 shrink-0">
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={safeCurrent <= 1 || numPages <= 0}
            onClick={() => onPageChange(Math.max(1, safeCurrent - 1))}
            aria-label="Previous PDF sheet"
            className="btn-glass inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-35"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div className="flex items-center gap-1 px-1 font-mono text-xs tabular-nums text-[var(--text-secondary)]">
            <span className="hidden sm:inline text-[var(--text-muted)]">PDF</span>
            <input
              type="number"
              min={1}
              max={numPages || 1}
              value={pageInput}
              aria-label="Current PDF page number"
              onChange={(e) => setPageInput(e.target.value)}
              onBlur={commitPageInput}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitPageInput();
                }
              }}
              className="h-7 w-12 rounded-md border border-[var(--border-base)] bg-[var(--bg-canvas)] text-center font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
            />
            <span className="text-[var(--text-muted)]">/ {numPages || '—'}</span>
          </div>
          <button
            type="button"
            disabled={numPages <= 0 || safeCurrent >= numPages}
            onClick={() => onPageChange(Math.min(numPages, safeCurrent + 1))}
            aria-label="Next PDF sheet"
            className="btn-glass inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-35"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center gap-1">
          {syncedLabel && (
            <span className="mr-1 font-mono text-[11px] tabular-nums text-[var(--accent)] whitespace-nowrap">
              {syncedLabel}
            </span>
          )}
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.2).toFixed(2)))}
            aria-label="Zoom out PDF"
            className="btn-glass inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom(1)}
            aria-label="Fit PDF width"
            title="Fit width"
            className="btn-glass inline-flex h-8 items-center justify-center gap-1 rounded-lg px-2 font-mono text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
          >
            <Maximize2 className="h-3 w-3" />
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.4, +(z + 0.2).toFixed(2)))}
            aria-label="Zoom in PDF"
            className="btn-glass inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Canvas Viewport */}
      <div
        ref={containerRef}
        className={`relative flex-1 overflow-auto bg-[var(--bg-canvas)]/90 p-2.5 ${
          compact ? 'min-h-[42dvh] max-h-[60dvh]' : 'min-h-[380px] max-h-[62vh]'
        }`}
      >
        {loadingDoc ? (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
            <Loader2 className="h-5 w-5 animate-spin text-[var(--accent)]" />
            <span>Loading PDF preview...</span>
          </div>
        ) : errorMsg ? (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-2 px-6 text-center text-xs text-[var(--text-muted)]">
            <FileWarning className="h-5 w-5 text-amber-400" />
            <span>{errorMsg}</span>
          </div>
        ) : !fileBuffer && !pdfUrl ? (
          <div className="flex h-full min-h-[260px] flex-col items-center justify-center gap-2 px-6 text-center text-xs text-[var(--text-muted)]">
            <span>PDF preview unavailable for this draft.</span>
          </div>
        ) : (
          <div className="relative flex min-h-full items-start justify-center">
            <canvas
              ref={canvasRef}
              className="max-w-none rounded-md border border-[var(--border-base)] bg-white shadow-sm"
            />
            {renderingPage && (
              <div className="pointer-events-none absolute right-2 top-2 rounded-md bg-[var(--bg-elevated)]/85 p-1.5 shadow">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
