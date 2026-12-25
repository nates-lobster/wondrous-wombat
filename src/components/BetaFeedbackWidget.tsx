import React, { useCallback, useEffect, useRef, useState } from 'react';
import { domToCanvas } from 'modern-screenshot';
import {
  Camera,
  Download,
  ImagePlus,
  MessageSquarePlus,
  MonitorUp,
  PencilRuler,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type { BetaFeedbackCategory, BetaFeedbackItem } from '../core/types';
import { api } from '../core/storage';
import { useOsmosis } from '../context/OsmosisContext';
import { useToast } from './ui/ToastProvider';
import { Portal, Z_DIALOG, Z_FEEDBACK } from './ui/Portal';
import { Modal } from './ui/Modal';
import { ScreenshotAnnotator } from './ScreenshotAnnotator';

const LOCAL_FEEDBACK_KEY = 'osmosis_beta_feedback_local';

const CATEGORY_META: Array<{ id: BetaFeedbackCategory; label: string; placeholder: string }> = [
  {
    id: 'ui',
    label: 'UI / Design',
    placeholder: 'What feels off, crowded, or could look sharper on this screen?',
  },
  {
    id: 'bug',
    label: 'Bug',
    placeholder: 'What happened vs. what you expected? Steps to reproduce help a ton.',
  },
  {
    id: 'idea',
    label: 'Feature idea',
    placeholder: 'What workflow or shortcut would make studying smoother here?',
  },
  {
    id: 'other',
    label: 'Other',
    placeholder: 'Share anything else on your mind about this beta build.',
  },
];

const VIEW_LABELS: Record<string, string> = {
  dashboard: 'Overview',
  study: 'Practice',
  flashcards: 'Key-point cards',
  library: 'Library',
  insights: 'Knowledge map',
  statistics: 'Analytics',
  settings: 'Settings',
};

function readLocalReports(): BetaFeedbackItem[] {
  try {
    const raw = localStorage.getItem(LOCAL_FEEDBACK_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalReports(items: BetaFeedbackItem[]) {
  try {
    localStorage.setItem(LOCAL_FEEDBACK_KEY, JSON.stringify(items.slice(0, 15)));
  } catch {
    // Fallback without screenshots if localStorage quota is tight
    try {
      const stripped = items.slice(0, 15).map((item) => ({ ...item, screenshotDataUrl: null }));
      localStorage.setItem(LOCAL_FEEDBACK_KEY, JSON.stringify(stripped));
    } catch {
      // ignore storage errors
    }
  }
}

function compressCanvasToJpeg(canvas: HTMLCanvasElement, maxWidth = 1600): string {
  const ratio = canvas.width > maxWidth ? maxWidth / canvas.width : 1;
  const targetW = Math.round(canvas.width * ratio);
  const targetH = Math.round(canvas.height * ratio);

  if (ratio === 1) {
    return canvas.toDataURL('image/jpeg', 0.86);
  }
  const out = document.createElement('canvas');
  out.width = targetW;
  out.height = targetH;
  const ctx = out.getContext('2d');
  if (!ctx) return canvas.toDataURL('image/jpeg', 0.84);
  ctx.drawImage(canvas, 0, 0, targetW, targetH);
  return out.toDataURL('image/jpeg', 0.86);
}

function compressImageDataUrl(dataUrl: string, maxWidth = 1600): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const ratio = img.naturalWidth > maxWidth ? maxWidth / img.naturalWidth : 1;
      const out = document.createElement('canvas');
      out.width = Math.round(img.naturalWidth * ratio);
      out.height = Math.round(img.naturalHeight * ratio);
      const ctx = out.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, out.width, out.height);
      resolve(out.toDataURL('image/jpeg', 0.86));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function downloadDataUrl(dataUrl: string, filename: string) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function BetaFeedbackWidget() {
  const { view, activeWorkspace, themeMode, user } = useOsmosis();
  const { pushToast } = useToast();

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'compose' | 'recent'>('compose');
  const [category, setCategory] = useState<BetaFeedbackCategory>('ui');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState<string | null>(null);
  const [annotatingUrl, setAnnotatingUrl] = useState<string | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const [recentItems, setRecentItems] = useState<BetaFeedbackItem[]>([]);
  const [loadingRecent, setLoadingRecent] = useState(false);
  const [previewItem, setPreviewItem] = useState<BetaFeedbackItem | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (user?.email && !email) {
      setEmail(user.email);
    }
  }, [user?.email, email]);

  const loadRecent = useCallback(async () => {
    setLoadingRecent(true);
    try {
      if (user) {
        const res = await api.listFeedback();
        setRecentItems(res.items || []);
      } else {
        setRecentItems(readLocalReports());
      }
    } catch {
      setRecentItems(readLocalReports());
    } finally {
      setLoadingRecent(false);
    }
  }, [user]);

  useEffect(() => {
    if (open && tab === 'recent') {
      void loadRecent();
    }
  }, [open, tab, loadRecent]);

  // Handle Ctrl/Cmd+V image paste while modal is open
  useEffect(() => {
    if (!open || tab !== 'compose' || annotatingUrl) return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (!file) continue;
          const reader = new FileReader();
          reader.onload = async () => {
            if (typeof reader.result === 'string') {
              const compressed = await compressImageDataUrl(reader.result);
              setScreenshotDataUrl(compressed);
              setAnnotatingUrl(compressed);
              pushToast('Pasted image ready to annotate.', 'success');
            }
          };
          reader.readAsDataURL(file);
          break;
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [open, tab, annotatingUrl, pushToast]);

  const handleFileImport = useCallback(
    (file: File | undefined | null) => {
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        pushToast('Please choose an image file (PNG, JPG, or WebP).', 'warning');
        return;
      }
      const reader = new FileReader();
      reader.onload = async () => {
        if (typeof reader.result === 'string') {
          const compressed = await compressImageDataUrl(reader.result);
          setScreenshotDataUrl(compressed);
          setAnnotatingUrl(compressed);
        }
      };
      reader.readAsDataURL(file);
    },
    [pushToast]
  );

  const capturePageScreenshot = useCallback(async () => {
    setCapturing(true);
    setOpen(false);
    setAnnotatingUrl(null);

    try {
      // Wait so the feedback modal unmounts completely before capture
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          window.setTimeout(resolve, 200);
        });
      });

      const bgColor =
        getComputedStyle(document.documentElement).getPropertyValue('--bg-canvas').trim() || '#060709';

      const canvas = await domToCanvas(document.body, {
        scale: Math.min(2, window.devicePixelRatio || 1),
        backgroundColor: bgColor,
        filter: (node) => {
          if (node instanceof HTMLElement && node.dataset.feedbackIgnore === 'true') {
            return false;
          }
          return true;
        },
      });

      const dataUrl = compressCanvasToJpeg(canvas, 1600);
      setScreenshotDataUrl(dataUrl);
      setAnnotatingUrl(dataUrl);
    } catch {
      pushToast('Auto-capture failed in this browser. Try Share window or Upload image.', 'warning');
      setOpen(true);
    } finally {
      setCapturing(false);
    }
  }, [pushToast]);

  const captureDisplayMedia = useCallback(async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      pushToast('Window capture is not supported in this browser.', 'warning');
      return;
    }
    setCapturing(true);
    setOpen(false);
    try {
      await new Promise((r) => window.setTimeout(r, 150));
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: { preferCurrentTab: true } as MediaTrackConstraints,
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      }
      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      await new Promise((r) => requestAnimationFrame(() => r(null)));

      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 1280;
      canvas.height = video.videoHeight || 720;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(video, 0, 0, canvas.width, canvas.height);
      stream.getTracks().forEach((t) => t.stop());

      const dataUrl = compressCanvasToJpeg(canvas, 1600);
      setScreenshotDataUrl(dataUrl);
      setAnnotatingUrl(dataUrl);
    } catch {
      pushToast('Window capture was canceled or blocked.', 'info');
      setOpen(true);
    } finally {
      setCapturing(false);
    }
  }, [pushToast]);

  const contextMeta = {
    view,
    workspaceName: activeWorkspace.name,
    viewport: `${window.innerWidth}×${window.innerHeight}`,
    themeMode,
    route: window.location.pathname + window.location.search,
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = message.trim();
    if (!trimmed) {
      pushToast('Add a quick note before sending.', 'warning');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.submitFeedback({
        category,
        message: trimmed,
        email: email.trim() || undefined,
        screenshotDataUrl,
        context: contextMeta,
      });

      const localList = readLocalReports();
      saveLocalReports([res.feedback, ...localList]);

      setMessage('');
      setScreenshotDataUrl(null);
      pushToast('Thanks — feedback saved.', 'success');
      setTab('recent');
      await loadRecent();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not send feedback.';
      pushToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteNote = async (id: string) => {
    try {
      if (user) {
        await api.deleteFeedback(id);
      }
      const nextLocal = readLocalReports().filter((item) => item.id !== id);
      saveLocalReports(nextLocal);
      setRecentItems((prev) => prev.filter((item) => item.id !== id));
      if (previewItem?.id === id) setPreviewItem(null);
      pushToast('Report removed.', 'info');
    } catch {
      pushToast('Could not remove report.', 'error');
    }
  };

  const activeCategoryMeta = CATEGORY_META.find((c) => c.id === category) || CATEGORY_META[0];
  const viewLabel = VIEW_LABELS[view] || view;

  return (
    <>
      {/* Always-hovering bottom-right feedback button */}
      <Portal>
        <button
          type="button"
          data-feedback-ignore="true"
          data-tour="feedback-fab"
          onClick={() => setOpen(true)}
          aria-label="Send beta feedback"
          title="Beta feedback & screenshot annotator"
          style={{ zIndex: Z_FEEDBACK }}
          className="feedback-fab fixed bottom-4 right-4 inline-flex h-11 w-11 items-center justify-center rounded-full sm:bottom-6 sm:right-6 sm:w-auto sm:gap-2 sm:px-4"
        >
          <span className="relative flex items-center justify-center">
            <MessageSquarePlus className="h-[18px] w-[18px] text-[var(--accent-text)]" />
            <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[var(--stripe-accent)] ring-2 ring-[var(--bg-elevated)]" />
          </span>
          <span className="hidden text-[13px] font-medium tracking-tight text-[var(--text-primary)] sm:inline">
            Feedback
          </span>
        </button>
      </Portal>

      {/* Main Feedback Modal */}
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Beta feedback"
        description="Spot something awkward? Capture this screen, mark it up, and send a note."
        size="lg"
        ignoreScreenshot
      >
        <div className="space-y-4">
          {/* Tabs */}
          <div className="flex items-center gap-1 rounded-[10px] border border-[var(--glass-line)] bg-black/20 p-1">
            <button
              type="button"
              onClick={() => setTab('compose')}
              className={`flex-1 rounded-[7px] px-3 py-1.5 text-xs font-medium transition-colors ${
                tab === 'compose'
                  ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Send feedback
            </button>
            <button
              type="button"
              onClick={() => setTab('recent')}
              className={`flex-1 rounded-[7px] px-3 py-1.5 text-xs font-medium transition-colors ${
                tab === 'recent'
                  ? 'bg-[var(--bg-subtle)] text-[var(--text-primary)]'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Recent notes
              {recentItems.length > 0 && (
                <span className="ml-1.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {recentItems.length}
                </span>
              )}
            </button>
          </div>

          {tab === 'compose' ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Category selector */}
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {CATEGORY_META.map((cat) => {
                  const active = category === cat.id;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setCategory(cat.id)}
                      className={`rounded-[9px] border px-2.5 py-2 text-xs font-medium transition-colors ${
                        active
                          ? 'border-[var(--stripe-accent)] bg-[color-mix(in_srgb,var(--stripe-accent)_14%,transparent)] text-[var(--text-primary)]'
                          : 'border-[var(--glass-line)] bg-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  );
                })}
              </div>

              {/* Message */}
              <div className="space-y-1.5">
                <label htmlFor="beta-feedback-message" className="text-xs font-medium text-[var(--text-secondary)]">
                  Note
                </label>
                <textarea
                  id="beta-feedback-message"
                  data-autofocus
                  rows={4}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={activeCategoryMeta.placeholder}
                  className="glass-input w-full resize-y px-3 py-2.5 text-sm leading-relaxed"
                />
              </div>

              {/* Screenshot capture & annotation section */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  handleFileImport(e.dataTransfer.files?.[0]);
                }}
                className={`rounded-[12px] border border-dashed p-3 transition-colors ${
                  dragOver
                    ? 'border-[var(--stripe-accent)] bg-[color-mix(in_srgb,var(--stripe-accent)_8%,transparent)]'
                    : 'border-[var(--glass-line-hover)] bg-black/15'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    handleFileImport(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />

                {screenshotDataUrl ? (
                  <div className="space-y-2.5">
                    <div className="relative overflow-hidden rounded-[9px] border border-[var(--glass-line)] bg-black/40">
                      <img
                        src={screenshotDataUrl}
                        alt="Attached feedback screenshot"
                        className="max-h-56 w-full object-contain"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setOpen(false);
                            setAnnotatingUrl(screenshotDataUrl);
                          }}
                          className="btn-primary inline-flex h-8 items-center gap-1.5 px-3 text-xs"
                        >
                          <PencilRuler className="h-3.5 w-3.5" />
                          <span>Annotate</span>
                        </button>
                        <button
                          type="button"
                          onClick={capturePageScreenshot}
                          disabled={capturing}
                          className="btn-glass inline-flex h-8 items-center gap-1.5 px-2.5 text-xs"
                        >
                          <Camera className="h-3.5 w-3.5" />
                          <span>Re-capture</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            downloadDataUrl(
                              screenshotDataUrl,
                              `osmosis-screenshot-${Date.now()}.jpg`
                            )
                          }
                          className="btn-glass inline-flex h-8 items-center gap-1.5 px-2.5 text-xs"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Save</span>
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setScreenshotDataUrl(null)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--state-due)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Remove</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="space-y-0.5">
                      <p className="text-xs font-medium text-[var(--text-primary)]">
                        Attach a screenshot to mark up changes
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Auto-capture this page, drop an image, or press Ctrl/Cmd+V to paste.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={capturePageScreenshot}
                        disabled={capturing}
                        className="btn-primary inline-flex h-8 items-center gap-1.5 px-3 text-xs"
                      >
                        <Camera className="h-3.5 w-3.5" />
                        <span>{capturing ? 'Capturing...' : 'Capture screen'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={captureDisplayMedia}
                        disabled={capturing}
                        className="btn-glass inline-flex h-8 items-center gap-1.5 px-2.5 text-xs"
                        title="Share browser tab or window"
                      >
                        <MonitorUp className="h-3.5 w-3.5" />
                        <span>Window</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="btn-glass inline-flex h-8 items-center gap-1.5 px-2.5 text-xs"
                      >
                        <ImagePlus className="h-3.5 w-3.5" />
                        <span>Upload</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Optional contact email */}
              <div className="space-y-1.5">
                <label htmlFor="beta-feedback-email" className="text-xs font-medium text-[var(--text-secondary)]">
                  Reply email <span className="font-normal text-[var(--text-muted)]">(optional)</span>
                </label>
                <input
                  id="beta-feedback-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="glass-input h-9 w-full px-3 text-sm"
                />
              </div>

              {/* Context line + Submit */}
              <div className="flex flex-col gap-3 border-t border-[var(--glass-line)] pt-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="font-mono text-[11px] text-[var(--text-muted)]">
                  {viewLabel} · {contextMeta.viewport} · {themeMode} · {activeWorkspace.name}
                </p>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="btn-glass inline-flex h-9 items-center px-3.5 text-xs font-medium"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={submitting || !message.trim()}
                    className="btn-primary inline-flex h-9 items-center gap-1.5 px-4 text-xs"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{submitting ? 'Sending...' : 'Send feedback'}</span>
                  </button>
                </div>
              </div>
            </form>
          ) : (
            <div className="space-y-3">
              {loadingRecent ? (
                <p className="py-8 text-center text-sm text-[var(--text-muted)]">Loading notes...</p>
              ) : recentItems.length === 0 ? (
                <div className="py-10 text-center">
                  <p className="text-sm font-medium text-[var(--text-primary)]">No notes sent yet</p>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">
                    Submitted feedback and annotated screenshots will show up here.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {recentItems.map((item) => {
                    const catLabel = CATEGORY_META.find((c) => c.id === item.category)?.label || item.category;
                    return (
                      <div
                        key={item.id}
                        className="flex gap-3 rounded-[11px] border border-[var(--glass-line)] bg-black/15 p-3"
                      >
                        {item.screenshotDataUrl && (
                          <button
                            type="button"
                            onClick={() => setPreviewItem(item)}
                            className="h-16 w-24 shrink-0 overflow-hidden rounded-md border border-[var(--glass-line)] bg-black/40 transition-transform hover:scale-[1.03]"
                            title="Open annotated screenshot"
                          >
                            <img
                              src={item.screenshotDataUrl}
                              alt="Feedback attachment"
                              className="h-full w-full object-cover"
                            />
                          </button>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--text-muted)]">
                              <span className="font-medium text-[var(--text-primary)]">{catLabel}</span>
                              <span>·</span>
                              <span className="font-mono">
                                {VIEW_LABELS[item.context?.view] || item.context?.view || 'App'}
                              </span>
                              <span>·</span>
                              <span className="font-mono tabular-nums">
                                {new Date(item.createdAt).toLocaleDateString()}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleDeleteNote(item.id)}
                              aria-label="Delete report"
                              className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--state-due)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                          <p className="mt-1 whitespace-pre-wrap text-sm leading-snug text-[var(--text-secondary)]">
                            {item.message}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Fullscreen Annotation Studio */}
      {annotatingUrl && (
        <ScreenshotAnnotator
          imageDataUrl={annotatingUrl}
          onDone={(annotated) => {
            setScreenshotDataUrl(annotated);
            setAnnotatingUrl(null);
            setOpen(true);
            pushToast('Annotated screenshot attached.', 'success');
          }}
          onCancel={() => {
            setAnnotatingUrl(null);
            setOpen(true);
          }}
          onRecapture={capturePageScreenshot}
        />
      )}

      {/* Lightbox for viewing/downloading a past note screenshot */}
      {previewItem && previewItem.screenshotDataUrl && (
        <Portal>
          <div
            className="fixed inset-0 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
            style={{ zIndex: Z_DIALOG }}
            data-feedback-ignore="true"
            onClick={() => setPreviewItem(null)}
          >
            <div
              className="glass-overlay relative max-h-[90vh] max-w-4xl overflow-hidden rounded-2xl p-3"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-2 flex items-center justify-between gap-3 px-1">
                <span className="truncate text-xs font-medium text-[var(--text-secondary)]">
                  {previewItem.message}
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      downloadDataUrl(
                        previewItem.screenshotDataUrl!,
                        `osmosis-report-${previewItem.id.slice(0, 8)}.jpg`
                      )
                    }
                    className="btn-glass inline-flex h-8 items-center gap-1.5 px-2.5 text-xs"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewItem(null)}
                    aria-label="Close preview"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <img
                src={previewItem.screenshotDataUrl}
                alt="Saved feedback screenshot"
                className="max-h-[78vh] w-full rounded-xl object-contain"
              />
            </div>
          </div>
        </Portal>
      )}
    </>
  );
}
