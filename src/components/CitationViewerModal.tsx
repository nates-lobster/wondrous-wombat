import React, { useEffect, useRef, useState } from 'react';
import { BookOpen, FileText, ZoomIn, ZoomOut } from 'lucide-react';
import { useOsmosis } from '../context/OsmosisContext';
import { api } from '../core/storage';
import { Modal } from './ui/Modal';

interface CitationPayload {
  documentId: string;
  title: string;
  pdfUrl: string;
  webpUrl?: string | null;
  pageWidth?: number | null;
  pageHeight?: number | null;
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
    if (citationTarget.documentId === 'osmosis-handbook-demo') {
      setLoading(false);
      setErrorMsg(null);
      setData({
        documentId: 'osmosis-handbook-demo',
        title: 'Osmosis Study Handbook (Sample Source)',
        pdfUrl: '',
        webpUrl: null,
        pageNum: citationTarget.pageNum || 4,
        excerpt:
          citationTarget.excerpt ||
          'Osmosis schedules reviews dynamically from your real recall history. When a question trips you up, jump straight to the exact source page, review the Key-Point Card, or open Explain for a step-by-step AI breakdown.',
        figures: [],
      });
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
  const bbox =
    citationTarget?.bbox &&
    Array.isArray(citationTarget.bbox) &&
    citationTarget.bbox.length === 4
      ? citationTarget.bbox
      : null;

  return (
    <Modal
      open={Boolean(citationTarget)}
      onClose={closeCitationViewer}
      title={title}
      description={`${pageLabel}${citationTarget?.figureId ? ` · Figure ${citationTarget.figureId}` : ''}${
        citationTarget?.verified === false ? ' · Page hint match' : ''
      }`}
      size={fullPdfMode || data?.webpUrl ? 'xl' : 'md'}
    >
      {citationTarget && (
        <div className="space-y-4">
          {loading ? (
            <div className="py-10 text-center text-sm text-[var(--text-muted)]">
              Loading source page...
            </div>
          ) : data ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-xs text-[var(--text-muted)]">
                  <BookOpen className="h-3.5 w-3.5" />
                  Page {data.pageNum}
                  {bbox ? ' · Highlighted quote' : ''}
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
                  {data.pdfUrl && (
                    <button
                      type="button"
                      onClick={() => setFullPdfMode((m) => !m)}
                      className="glass-button inline-flex items-center gap-1.5 px-3 py-1.5 text-xs"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      {fullPdfMode
                        ? data.webpUrl
                          ? 'Show cached page'
                          : 'Show excerpt'
                        : 'Open full PDF page'}
                    </button>
                  )}
                </div>
              </div>

              {fullPdfMode ? (
                <div className="overflow-auto rounded-2xl border border-[var(--border-base)] bg-black/30 p-3 text-center">
                  {pdfError ? (
                    <div className="py-8 text-sm text-[var(--state-due)]">{pdfError}</div>
                  ) : (
                    <canvas ref={canvasRef} className="mx-auto max-w-full rounded-xl shadow" />
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Fast cached server-side WebP page with normalized bounding-box highlight */}
                  {data.webpUrl && (
                    <div className="overflow-auto rounded-2xl border border-[var(--border-base)] bg-black/20 p-2">
                      <div className="relative mx-auto w-fit max-w-full overflow-hidden rounded-xl">
                        <img
                          src={data.webpUrl}
                          alt={`Page ${data.pageNum} of ${data.title}`}
                          className="block max-h-[60vh] w-auto max-w-full bg-white"
                        />
                        {bbox && (
                          <div
                            aria-label="Cited quote highlight"
                            className="pointer-events-none absolute rounded-md border-2 border-[var(--accent)] bg-[var(--accent)]/25"
                            style={{
                              left: `${bbox[0] * 100}%`,
                              top: `${bbox[1] * 100}%`,
                              width: `${bbox[2] * 100}%`,
                              height: `${bbox[3] * 100}%`,
                            }}
                          />
                        )}
                      </div>
                    </div>
                  )}

                  {citationTarget.excerpt && (
                    <div className="rounded-xl border border-[var(--border-base)] bg-[var(--bg-subtle)]/35 p-3.5">
                      <div className="mb-1 text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                        {citationTarget.verified === false
                          ? 'Unverified quote anchor (page hint)'
                          : 'Verified quote anchor'}
                      </div>
                      <p className="text-sm leading-relaxed text-[var(--text-primary)]">
                        &ldquo;{citationTarget.excerpt}&rdquo;
                      </p>
                    </div>
                  )}

                  {data.figures.length > 0 && (
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {data.figures.map((fig, idx) => (
                        <figure
                          key={fig.assetId || fig.figureId || idx}
                          className="overflow-hidden rounded-xl border border-[var(--border-base)] bg-[var(--bg-subtle)]/40"
                        >
                          {fig.assetId && (
                            <img
                              src={`/api/v1/assets/${encodeURIComponent(fig.assetId)}`}
                              alt={fig.caption || fig.figureId || 'Source figure'}
                              className="max-h-56 w-full bg-white/5 object-contain"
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

                  {!data.webpUrl && (data.excerpt || citationTarget.excerpt) && (
                    <div className="rounded-xl border border-[var(--border-base)] bg-[var(--bg-subtle)]/35 p-4">
                      <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                        Extracted text snippet
                      </div>
                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--text-secondary)]">
                        {data.excerpt || citationTarget.excerpt}
                      </p>
                    </div>
                  )}

                  {!data.webpUrl && !data.excerpt && !citationTarget.excerpt && (
                    <div className="rounded-xl border border-[var(--border-base)] p-4 text-sm text-[var(--text-muted)]">
                      No cached page image or snippet yet. Click &ldquo;Open full PDF page&rdquo; to inspect it directly.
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
                  className="max-h-72 w-full rounded-xl border border-[var(--border-base)] object-contain"
                />
              )}
              <div className="space-y-2 rounded-xl border border-[var(--border-base)] bg-[var(--bg-subtle)]/35 p-4 text-sm text-[var(--text-secondary)]">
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
