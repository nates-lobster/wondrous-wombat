import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, FileText, ZoomIn, ZoomOut } from 'lucide-react';
import { useOsmosis } from '../context/OsmosisContext';
import { api } from '../core/storage';
import { Modal } from './ui/Modal';

interface CitationPayload {
  documentId: string;
  title: string;
  pdfUrl: string;
  pageNum: number;
  excerpt: string;
  figures: Array<{ figureId?: string; assetId?: string; caption?: string }>;
}

export function CitationViewerModal() {
  const { citationTarget, closeCitationViewer } = useOsmosis();

  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<CitationPayload | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fullPdfMode, setFullPdfMode] = useState(false);
  const [pdfZoom, setPdfZoom] = useState(1.25);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!citationTarget) {
      setData(null);
      setErrorMsg(null);
      setFullPdfMode(false);
      setPdfError(null);
      return;
    }
    if (!citationTarget.documentId || !citationTarget.pageNum) {
      setData(null);
      setErrorMsg(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    api
      .getCitationPage(citationTarget.documentId, citationTarget.pageNum)
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch((err) => {
        if (!cancelled) {
          setData(null);
          setErrorMsg((err as Error).message || 'Source document is unavailable for this account.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [citationTarget]);

  // Lazy-load pdfjs-dist only when owner/admin explicitly clicks "Open full PDF page"
  useEffect(() => {
    if (!fullPdfMode || !data?.pdfUrl || !canvasRef.current) return;
    let cancelled = false;
    setPdfError(null);
    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        const res = await fetch(data.pdfUrl, { credentials: 'include' });
        if (!res.ok) throw new Error(`PDF asset unavailable (${res.status}).`);
        const buf = await res.arrayBuffer();
        const task = pdfjs.getDocument({ data: new Uint8Array(buf) });
        const doc = await task.promise;
        if (cancelled) {
          await (doc as unknown as { destroy?: () => Promise<void> }).destroy?.();
          return;
        }
        const safePage = Math.max(1, Math.min(doc.numPages, data.pageNum));
        const page = await doc.getPage(safePage);
        const viewport = page.getViewport({ scale: pdfZoom });
        const canvas = canvasRef.current;
        if (canvas && !cancelled) {
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            await page.render({ canvasContext: ctx, viewport, canvas } as never).promise;
          }
        }
        await (doc as unknown as { destroy?: () => Promise<void> }).destroy?.();
      } catch (err) {
        if (!cancelled) setPdfError((err as Error).message || 'Could not render PDF page.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fullPdfMode, data?.pdfUrl, data?.pageNum, pdfZoom]);

  const title = data?.title || 'Source citation';
  const pageLabel = citationTarget?.pageNum ? `Page ${citationTarget.pageNum}` : 'Reference';

  return (
    <Modal
      open={Boolean(citationTarget)}
      onClose={closeCitationViewer}
      title={title}
      description={`${pageLabel}${citationTarget?.figureId ? ` · Figure ${citationTarget.figureId}` : ''}`}
      size={fullPdfMode ? 'xl' : 'md'}
    >
      {citationTarget && (
        <div className="space-y-4">
          {loading ? (
            <div className="py-10 text-center text-sm text-[var(--text-muted)]">
              Loading source excerpt...
            </div>
          ) : data ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-xs text-[var(--text-muted)]">
                  <BookOpen className="h-3.5 w-3.5" />
                  Page {data.pageNum}
                </span>
                <div className="flex items-center gap-2">
                  {fullPdfMode && (
                    <>
                      <button
                        type="button"
                        onClick={() => setPdfZoom((z) => Math.max(0.75, +(z - 0.25).toFixed(2)))}
                        aria-label="Zoom out"
                        className="glass-button p-1.5"
                      >
                        <ZoomOut className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPdfZoom((z) => Math.min(2.5, +(z + 0.25).toFixed(2)))}
                        aria-label="Zoom in"
                        className="glass-button p-1.5"
                      >
                        <ZoomIn className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setFullPdfMode((m) => !m)}
                    className="glass-button inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    {fullPdfMode ? 'Show excerpt' : 'Open full PDF page'}
                  </button>
                </div>
              </div>

              {fullPdfMode ? (
                <div className="overflow-auto rounded-xl border border-[var(--glass-line)] bg-black/30 p-3 text-center">
                  {pdfError ? (
                    <div className="py-8 text-sm text-[var(--state-due)]">{pdfError}</div>
                  ) : (
                    <canvas ref={canvasRef} className="mx-auto max-w-full rounded shadow" />
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {data.figures.length > 0 && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {data.figures.map((fig, idx) => (
                        <figure
                          key={fig.assetId || fig.figureId || idx}
                          className="overflow-hidden rounded-xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/40"
                        >
                          {fig.assetId && (
                            <img
                              src={`/api/v1/assets/${encodeURIComponent(fig.assetId)}`}
                              alt={fig.caption || fig.figureId || 'Source figure'}
                              className="max-h-56 w-full object-contain bg-white/5"
                            />
                          )}
                          {(fig.figureId || fig.caption) && (
                            <figcaption className="px-3 py-2 text-xs text-[var(--text-muted)]">
                              {fig.figureId ? `${fig.figureId}: ` : ''}
                              {fig.caption || ''}
                            </figcaption>
                          )}
                        </figure>
                      ))}
                    </div>
                  )}

                  {data.excerpt || citationTarget.excerpt ? (
                    <div className="rounded-xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/35 p-4">
                      <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                        Extracted text snippet
                      </div>
                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-secondary)]">
                        {data.excerpt || citationTarget.excerpt}
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-[var(--glass-line)] p-4 text-sm text-[var(--text-muted)]">
                      No cached text excerpt for this page. Click &ldquo;Open full PDF page&rdquo; to inspect it directly.
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            <div className="space-y-3">
              {citationTarget.assetId && (
                <img
                  src={`/api/v1/assets/${encodeURIComponent(citationTarget.assetId)}`}
                  alt={citationTarget.figureId || 'Shared source figure'}
                  className="max-h-72 w-full rounded-xl border border-[var(--glass-line)] object-contain"
                />
              )}
              <div className="rounded-xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/35 p-4 text-sm text-[var(--text-secondary)] space-y-2">
                <div className="font-mono text-xs text-[var(--text-primary)]">
                  {citationTarget.pageNum ? `Cited page ${citationTarget.pageNum}` : 'Citation reference'}
                  {citationTarget.figureId ? ` · Figure ${citationTarget.figureId}` : ''}
                </div>
                {citationTarget.excerpt ? (
                  <p className="whitespace-pre-wrap leading-relaxed">{citationTarget.excerpt}</p>
                ) : (
                  <p className="text-xs text-[var(--text-muted)]">
                    {errorMsg ||
                      'Full private textbook PDFs are never included on shared snapshots. Only page/figure references and optional shared crops are displayed.'}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
