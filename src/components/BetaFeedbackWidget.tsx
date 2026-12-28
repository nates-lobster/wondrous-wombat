import React, { useCallback, useEffect, useRef, useState } from 'react';
import { domToCanvas } from 'modern-screenshot';
import {
  Camera,
  Compass,
  Download,
  ImagePlus,
  LayoutGrid,
  MessageSquarePlus,
  PencilRuler,
  Send,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { AppView, BetaFeedbackCategory, BetaFeedbackItem } from '../core/types';
import {
  APP_RELEASE_CHANNEL,
  APP_RELEASE_LABEL,
  APP_VERSION,
  OPEN_CHANGELOG_EVENT,
  readLastSeenVersion,
  readOnboardingSeen,
  requestUpdateTour,
  requestWelcomeTour,
  writeLastSeenVersion,
  type ChangelogTab,
} from '../core/version';
import { PARSED_CHANGELOG, type ChangelogCategory } from '../core/changelog';
import { api } from '../core/storage';
import { useOsmosis } from '../context/OsmosisContext';
import { useToast } from './ui/ToastProvider';
import { Portal, Z_DIALOG } from './ui/Portal';
import { Modal } from './ui/Modal';
import { ScreenshotAnnotator } from './ScreenshotAnnotator';
import { MiniOsmosisPicker, type MiniPickerSelection } from './MiniOsmosisPicker';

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
    placeholder: 'Share anything else on your mind about this alpha build.',
  },
];

const VIEW_LABELS: Record<string, string> = {
  dashboard: 'Overview',
  study: 'Active session',
  frq: 'FRQ Practice',
  flashcards: 'Key-Point Cards',
  library: 'Question Bank',
  insights: 'Knowledge Map',
  statistics: 'Statistics',
  settings: 'Settings',
  admin: 'Admin Inbox',
};

const SECTION_STYLE: Record<ChangelogCategory, string> = {
  Added: 'text-[var(--state-mastered)]',
  Changed: 'text-[var(--state-consolidating)]',
  Moved: 'text-[var(--state-learning)]',
  Fixed: 'text-[var(--accent-text)]',
  Removed: 'text-[var(--state-due)]',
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
  const { ready, shareToken, view, setView, activeWorkspace, themeMode, user } = useOsmosis();
  const { pushToast } = useToast();

  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<ChangelogTab>('changelog');
  const [isUpdatePrompt, setIsUpdatePrompt] = useState(false);

  // Feedback form state
  const [category, setCategory] = useState<BetaFeedbackCategory>('ui');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [targetView, setTargetView] = useState<AppView>(view);
  const [targetSection, setTargetSection] = useState<string | undefined>(undefined);
  const [pickerOpen, setPickerOpen] = useState(false);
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

  // Keep default target view synced when opening feedback
  useEffect(() => {
    if (open && !pickerOpen) {
      setTargetView(view);
    }
  }, [open, view, pickerOpen]);

  // Returning user after an update: show Changelog (never full onboarding)
  useEffect(() => {
    if (!ready || shareToken) return;
    if (readOnboardingSeen() && readLastSeenVersion() !== APP_VERSION) {
      const timer = window.setTimeout(() => {
        setTab('changelog');
        setIsUpdatePrompt(true);
        setOpen(true);
      }, 320);
      return () => window.clearTimeout(timer);
    }
  }, [ready, shareToken]);

  // Open from sidebar version button or Settings
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent<{ tab?: ChangelogTab }>).detail;
      setTab(detail?.tab || 'changelog');
      setIsUpdatePrompt(false);
      setTargetView(view);
      setTargetSection(undefined);
      setOpen(true);
    };
    window.addEventListener(OPEN_CHANGELOG_EVENT, handler);
    return () => window.removeEventListener(OPEN_CHANGELOG_EVENT, handler);
  }, [view]);

  const handleClose = useCallback(() => {
    if (isUpdatePrompt) {
      writeLastSeenVersion(APP_VERSION);
      setIsUpdatePrompt(false);
    }
    setOpen(false);
  }, [isUpdatePrompt]);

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
    if (open && tab === 'notes') {
      void loadRecent();
    }
  }, [open, tab, loadRecent]);

  // Handle Ctrl/Cmd+V image paste while feedback tab is open
  useEffect(() => {
    if (!open || tab !== 'feedback' || annotatingUrl) return;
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
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          window.setTimeout(resolve, 240);
        });
      });

      const bgColor =
        getComputedStyle(document.documentElement).getPropertyValue('--bg-canvas').trim() || '#090B0E';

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
      pushToast('Auto-capture failed in this browser. Try Pick screen or Upload image.', 'warning');
      setTab('feedback');
      setOpen(true);
    } finally {
      setCapturing(false);
    }
  }, [pushToast]);

  const handleJumpAndCapture = useCallback(
    async (sel: MiniPickerSelection) => {
      setTargetView(sel.view);
      setTargetSection(sel.section);
      setPickerOpen(false);
      setView(sel.view);
      await capturePageScreenshot();
    },
    [setView, capturePageScreenshot]
  );

  const contextRoute =
    typeof window !== 'undefined' ? window.location.pathname + window.location.search : '/';

  const contextMeta = {
    view: targetSection ? `${targetView} (${targetSection})` : targetView,
    workspaceName: activeWorkspace.name,
    viewport: `${typeof window !== 'undefined' ? window.innerWidth : 1280}×${typeof window !== 'undefined' ? window.innerHeight : 720}`,
    themeMode,
    route: contextRoute,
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
      setTargetSection(undefined);
      pushToast('Thanks — feedback saved.', 'success');
      setTab('notes');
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
  const targetLabel = `${VIEW_LABELS[targetView] || targetView}${targetSection ? ` · ${targetSection}` : ''}`;

  return (
    <>
      <Modal
        open={open}
        onClose={handleClose}
        title={isUpdatePrompt ? `What’s new in ${APP_RELEASE_LABEL}` : `Osmosis ${APP_RELEASE_LABEL}`}
        description={
          isUpdatePrompt
            ? 'You’re returning after an update. Review what changed or click "Show me what’s new".'
            : `${APP_RELEASE_CHANNEL} release history, walkthrough tours, and feedback.`
        }
        size="lg"
        ignoreScreenshot
      >
        <div className="space-y-4">
          {/* Unified Changelog | Feedback | Notes tabs */}
          <div className="tactile-track flex items-center gap-1 p-1">
            <button
              type="button"
              onClick={() => setTab('changelog')}
              className={`flex-1 px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === 'changelog'
                  ? 'tactile-thumb'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Changelog
            </button>
            <button
              type="button"
              onClick={() => setTab('feedback')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === 'feedback'
                  ? 'tactile-thumb'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              <span>Feedback</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('notes')}
              className={`flex-1 px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                tab === 'notes'
                  ? 'tactile-thumb'
                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              Submitted feedback
              {recentItems.length > 0 && (
                <span className="ml-1.5 font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                  {recentItems.length}
                </span>
              )}
            </button>
          </div>

          {tab === 'changelog' && (
            <div className="space-y-5">
              {/* Quick tour actions */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 border border-[var(--glass-line)] bg-[var(--bg-canvas)]/55 p-3">
                <div className="min-w-0 text-xs text-[var(--text-secondary)]">
                  Want a quick visual pointer on what changed or how Osmosis works?
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      writeLastSeenVersion(APP_VERSION);
                      setIsUpdatePrompt(false);
                      setOpen(false);
                      requestUpdateTour();
                    }}
                    className="btn-primary inline-flex h-8 items-center gap-1.5 px-3 text-xs font-medium whitespace-nowrap"
                  >
                    <Search className="h-3.5 w-3.5" />
                    Show me what&apos;s new
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      writeLastSeenVersion(APP_VERSION);
                      setIsUpdatePrompt(false);
                      setOpen(false);
                      requestWelcomeTour();
                    }}
                    className="btn-glass inline-flex h-8 items-center gap-1.5 px-3 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap"
                  >
                    <Compass className="h-3.5 w-3.5" />
                    Full onboarding
                  </button>
                </div>
              </div>

              {PARSED_CHANGELOG.note && (
                <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                  {PARSED_CHANGELOG.note}
                </p>
              )}

              {/* Release entries parsed from CHANGELOG.md */}
              <div className="space-y-6">
                {PARSED_CHANGELOG.releases.map((rel, idx) => (
                  <article
                    key={rel.version}
                    className={idx > 0 ? 'border-t border-[var(--glass-line)] pt-5' : ''}
                  >
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <h3 className="font-mono text-sm font-semibold text-[var(--text-primary)] tabular-nums">
                          {rel.version.toLowerCase() === 'unreleased' ? 'Unreleased' : `v${rel.version}`}
                        </h3>
                        {rel.title && (
                          <span className="text-sm font-medium text-[var(--text-secondary)]">
                            {rel.title}
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-[11px] tabular-nums text-[var(--text-muted)]">
                        {rel.version.toLowerCase() === 'unreleased' ? 'Next release draft' : rel.date}
                      </span>
                    </div>

                    <div className="mt-3 space-y-3">
                      {rel.sections.map((section) => (
                        <div key={section.category} className="space-y-1.5">
                          <div
                            className={`font-mono text-[11px] font-medium ${SECTION_STYLE[section.category]}`}
                          >
                            {section.category}
                          </div>
                          <ul className="space-y-1.5 pl-4 text-[13px] leading-relaxed text-[var(--text-secondary)] list-disc">
                            {section.items.map((item, bi) => (
                              <li key={bi}>
                                {item.lead && (
                                  <span className="font-medium text-[var(--text-primary)]">
                                    {item.lead}:{' '}
                                  </span>
                                )}
                                <span>{item.body}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </article>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--glass-line)] pt-3">
                <button
                  type="button"
                  onClick={() => setTab('feedback')}
                  className="text-xs font-medium text-[var(--accent-text)] hover:underline"
                >
                  Spot a bug or have an idea? Send feedback →
                </button>
                <button
                  type="button"
                  onClick={handleClose}
                  className="btn-glass inline-flex h-8 items-center px-3.5 text-xs font-medium"
                >
                  {isUpdatePrompt ? 'Got it' : 'Close'}
                </button>
              </div>
            </div>
          )}

          {tab === 'feedback' && (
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
                      className={`px-2.5 py-2 text-xs font-medium transition-colors ${
                        active
                          ? 'tactile-thumb-accent'
                          : 'btn-glass text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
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

              {/* Screenshot capture + Mini Osmosis picker */}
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
                className={`border border-dashed p-3 transition-colors space-y-3 ${
                  dragOver
                    ? 'border-[var(--stripe-accent)] bg-[color-mix(in_srgb,var(--stripe-accent)_8%,transparent)]'
                    : 'border-[var(--glass-line-hover)] bg-[var(--bg-canvas)]/45'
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
                    <div className="relative overflow-hidden border border-[var(--glass-line)] bg-[var(--bg-canvas)]">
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
                          onClick={() => setPickerOpen((o) => !o)}
                          className="btn-glass inline-flex h-8 items-center gap-1.5 px-2.5 text-xs"
                        >
                          <LayoutGrid className="h-3.5 w-3.5" />
                          <span>Pick screen</span>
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
                        className="inline-flex h-8 items-center gap-1 px-2 text-xs text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--state-due)]"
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
                        Point to a screen or attach a screenshot
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Pick any screen in mini Osmosis, capture this view, drop an image, or press Ctrl/Cmd+V.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setPickerOpen((o) => !o)}
                        className={`inline-flex h-8 items-center gap-1.5 px-3 text-xs font-medium ${
                          pickerOpen ? 'tactile-thumb-accent' : 'btn-primary'
                        }`}
                      >
                        <LayoutGrid className="h-3.5 w-3.5" />
                        <span>Pick screen</span>
                      </button>
                      <button
                        type="button"
                        onClick={capturePageScreenshot}
                        disabled={capturing}
                        className="btn-glass inline-flex h-8 items-center gap-1.5 px-2.5 text-xs"
                      >
                        <Camera className="h-3.5 w-3.5" />
                        <span>{capturing ? 'Capturing...' : 'Capture'}</span>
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

                {pickerOpen && (
                  <MiniOsmosisPicker
                    selectedView={targetView}
                    selectedSection={targetSection}
                    capturing={capturing}
                    onSelect={(sel) => {
                      setTargetView(sel.view);
                      setTargetSection(sel.section);
                    }}
                    onJumpAndCapture={(sel) => void handleJumpAndCapture(sel)}
                  />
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
                  {targetLabel} · {contextMeta.viewport} · {themeMode} · {activeWorkspace.name}
                </p>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={handleClose}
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
          )}

          {tab === 'notes' && (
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
                    const catLabel =
                      CATEGORY_META.find((c) => c.id === item.category)?.label || item.category;
                    return (
                      <div
                        key={item.id}
                        className="flex gap-3 border border-[var(--glass-line)] bg-[var(--bg-canvas)]/45 p-3"
                      >
                        {item.screenshotDataUrl && (
                          <button
                            type="button"
                            onClick={() => setPreviewItem(item)}
                            className="h-16 w-24 shrink-0 overflow-hidden border border-[var(--glass-line)] bg-[var(--bg-canvas)] transition-transform hover:scale-[1.03]"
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
                              <span className="font-medium text-[var(--text-primary)]">
                                {catLabel}
                              </span>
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
                              className="p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--state-due)]"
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
            setTab('feedback');
            setOpen(true);
            pushToast('Annotated screenshot attached.', 'success');
          }}
          onCancel={() => {
            setAnnotatingUrl(null);
            setTab('feedback');
            setOpen(true);
          }}
          onRecapture={capturePageScreenshot}
        />
      )}

      {/* Lightbox for viewing/downloading a past note screenshot */}
      {previewItem && previewItem.screenshotDataUrl && (
        <Portal>
          <div
            className="fixed inset-0 flex items-center justify-center bg-[var(--modal-scrim)] p-4"
            style={{ zIndex: Z_DIALOG }}
            data-feedback-ignore="true"
            onClick={() => setPreviewItem(null)}
          >
            <div
              className="glass-overlay relative max-h-[90vh] max-w-4xl overflow-hidden p-3"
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
                    className="inline-flex h-8 w-8 items-center justify-center text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <img
                src={previewItem.screenshotDataUrl}
                alt="Saved feedback screenshot"
                className="max-h-[78vh] w-full object-contain"
              />
            </div>
          </div>
        </Portal>
      )}
    </>
  );
}
