import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileUp, Loader2, Sparkles } from 'lucide-react';
import { useOsmosis } from '../context/OsmosisContext';
import { api } from '../core/storage';
import type { PdfQuoteResponse, SourceDocumentSummary } from '../core/types';
import { useToast } from './ui/ToastProvider';
import { Modal } from './ui/Modal';

interface JobProgressItem {
  chapterIndex: number;
  title: string;
  stage: string;
  progressPct: number;
  errorMessage?: string | null;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result || '');
      const idx = s.indexOf(',');
      resolve(idx >= 0 ? s.slice(idx + 1) : s);
    };
    reader.onerror = () => reject(new Error('Failed to read PDF file.'));
    reader.readAsDataURL(file);
  });
}

export function PdfUploadQuoteModal() {
  const {
    pdfUploadOpen,
    closePdfUpload,
    activeWorkspace,
    user,
    openAuthModal,
    setView,
  } = useOsmosis();
  const { pushToast } = useToast();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [quoting, setQuoting] = useState(false);
  const [starting, setStarting] = useState(false);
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
    }
  }, [pdfUploadOpen]);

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
            chapterIndex: j.chapterIndex,
            title: j.chapterTitle,
            stage: j.stage,
            progressPct: j.progressPct,
            errorMessage: j.errorMessage,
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
            chapterIndex: number;
            stage: string;
            progressPct: number;
            errorMessage?: string | null;
          };
          setProgress((prev) =>
            prev.map((j) =>
              j.chapterIndex === ev.chapterIndex
                ? { ...j, stage: ev.stage, progressPct: ev.progressPct, errorMessage: ev.errorMessage }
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
    setErrorMsg(null);
    setQuote(null);
    try {
      const pdfBase64 = await fileToBase64(file);
      const q = await api.quotePdf({
        workspaceId: activeWorkspace.id,
        title: file.name.replace(/\.pdf$/i, ''),
        pdfBase64,
      });
      setQuote(q);
    } catch (err) {
      setErrorMsg((err as Error).message || 'Could not inspect PDF.');
    } finally {
      setQuoting(false);
    }
  };

  const handleStart = async (opts: { useTrial?: boolean; onlyChapter1?: boolean }) => {
    if (!quote) return;
    setStarting(true);
    setErrorMsg(null);
    try {
      const res = await api.startIngestion({
        documentId: quote.documentId,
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
          : `Queued ${res.queuedChapters} chapter(s) for ingestion.`,
        'success'
      );
    } catch (err) {
      setErrorMsg((err as Error).message || 'Could not start ingestion.');
    } finally {
      setStarting(false);
    }
  };

  return (
    <Modal
      open={pdfUploadOpen}
      onClose={closePdfUpload}
      title="Upload PDF for AI ingestion"
      description="Inspect page count, chapter plan, and exact credit cost before committing a single credit."
      size="md"
    >
      {!user ? (
        <div className="space-y-4 py-4 text-center">
          <p className="text-sm text-[var(--text-secondary)]">
            Sign in to run server-side PDF extraction and claim your one-time free Chapter-1 trial.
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
          <div className="text-sm font-medium text-[var(--text-primary)]">
            Live ingestion progress
          </div>
          <div className="space-y-2.5">
            {progress.map((job) => (
              <div
                key={job.chapterIndex}
                className="rounded-xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/35 p-3 space-y-2"
              >
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="truncate font-medium text-[var(--text-primary)]">{job.title}</span>
                  <span className="inline-flex items-center gap-1.5 font-mono uppercase text-[var(--text-muted)] shrink-0">
                    {job.stage === 'done' && (
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--state-mastered)]" />
                    )}
                    {job.stage !== 'done' && job.stage !== 'failed' && (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    )}
                    {job.stage} · {job.progressPct}%
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden border border-[var(--border-base)] bg-[var(--bg-canvas)]">
                  <div
                    className="h-full bg-[var(--accent)] transition-all duration-300"
                    style={{ width: `${Math.max(0, Math.min(100, job.progressPct))}%` }}
                  />
                </div>
                {job.errorMessage && (
                  <p className="text-xs text-[var(--state-due)]">{job.errorMessage}</p>
                )}
              </div>
            ))}
          </div>
          <div className="flex justify-end">
            <button type="button" onClick={closePdfUpload} className="glass-button px-4 py-2 text-sm">
              Close (continues in background)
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
            className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--glass-line-hover)] bg-[var(--bg-subtle)]/25 p-8 text-center transition-colors hover:bg-[var(--bg-subtle)]/50"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,.pdf"
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            {quoting ? (
              <>
                <Loader2 className="h-6 w-6 animate-spin text-[var(--stripe-accent)]" />
                <div className="text-sm text-[var(--text-secondary)]">Inspecting pages &amp; chapters...</div>
              </>
            ) : (
              <>
                <FileUp className="h-6 w-6 text-[var(--text-muted)]" />
                <div className="text-sm font-medium text-[var(--text-primary)]">
                  Select a textbook PDF
                </div>
                <div className="text-xs text-[var(--text-muted)]">
                  Unencrypted PDFs only · BYO JSON import stays 100% free
                </div>
              </>
            )}
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-[var(--state-due)]">
              {errorMsg}
            </div>
          )}

          {quote && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-2 rounded-xl border border-[var(--glass-line)] bg-[var(--bg-subtle)]/35 p-3 text-center">
                <div>
                  <div className="font-mono text-lg font-semibold tabular-nums text-[var(--text-primary)]">
                    {quote.pageCount}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">Pages</div>
                </div>
                <div>
                  <div className="font-mono text-lg font-semibold tabular-nums text-[var(--text-primary)]">
                    {quote.chapters.length}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">Chapters</div>
                </div>
                <div>
                  <div className="font-mono text-lg font-semibold tabular-nums text-[var(--text-primary)]">
                    {quote.creditsRequired}
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">Credits est.</div>
                </div>
              </div>

              {quote.isScannedLikely && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>
                    This PDF looks scanned or image-heavy ({quote.estimatedVisionPages} vision pages). Failed jobs refund only unprocessed pages.
                  </span>
                </div>
              )}

              <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                <span>Your credit balance</span>
                <span className="font-mono tabular-nums text-[var(--text-primary)]">
                  {quote.balanceCredits.toFixed(2)} cr
                </span>
              </div>

              {quote.trialEligible && (
                <div className="rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] p-3 text-xs text-[var(--text-secondary)]">
                  One-time Free Chapter-1 Trial eligible (covers up to{' '}
                  <span className="font-mono text-[var(--text-primary)]">{quote.trialPageCap} pages</span>
                  {quote.trialCh1Pages > quote.trialPageCap
                    ? `; remaining ${quote.trialCh1Pages - quote.trialPageCap} pages billed`
                    : ''}
                  ).
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2">
                {quote.trialEligible && (
                  <button
                    type="button"
                    disabled={starting}
                    onClick={() => void handleStart({ useTrial: true, onlyChapter1: true })}
                    className="btn-primary inline-flex items-center gap-2 px-4 py-2 text-sm disabled:opacity-50"
                  >
                    <Sparkles className="h-4 w-4" />
                    {starting ? 'Starting...' : 'Start Chapter 1 (Free trial)'}
                  </button>
                )}

                {quote.balanceCredits >= quote.creditsRequired ? (
                  <button
                    type="button"
                    disabled={starting}
                    onClick={() => void handleStart({ useTrial: false, onlyChapter1: false })}
                    className={`${quote.trialEligible ? 'glass-button' : 'btn-primary'} px-4 py-2 text-sm disabled:opacity-50`}
                  >
                    {starting ? 'Starting...' : `Ingest all (${quote.creditsRequired} cr)`}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      closePdfUpload();
                      setView('settings');
                    }}
                    className="glass-button px-4 py-2 text-sm"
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
