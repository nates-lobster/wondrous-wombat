import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  ActiveRunResult,
  AppView,
  ConfidenceLevel,
  DraftSession,
  FrqAttempt,
  FrqPrompt,
  KeyPointCard,
  Question,
  QuestionOverride,
  RecoveryEvent,
  RunCountOption,
  RunMode,
  RunPreset,
  ScopeImportance,
  ShareLinkInfo,
  SourceCitation,
  StrictnessPresetId,
  StudySession,
  SyncMutation,
  SyncStatus,
  TabletDockPosition,
  ThemeMode,
  TopicMetaEntry,
  UserAccount,
  Workspace,
  WorkspaceSettings,
} from '../core/types';
import {
  applyConceptReview,
  applyFrqConceptReview,
  applyReview,
  buildCheckpoint,
  buildRunItem,
  canShareWorkspace,
  computeAchievements,
  computeFrqAttemptRatio,
  computeWordCount,
  DEFAULT_WORKSPACE_SETTINGS,
  getQuestionConceptId,
  getScopeImportance,
  localDateKey,
  overrideKey,
  resolveEffectiveConfig,
  selectQuestionsForRun,
  updateBaselineWpm,
} from '../core/engine';
import {
  computeGuardedAccent,
  DEFAULT_ACCENT_HEX,
  LOGO_PALETTE,
  type GuardedAccent,
} from '../core/contrast';
import {
  api,
  clearCloudCache,
  clearGuestData,
  createBlankWorkspace,
  createStarterWorkspace,
  loadCachedUser,
  loadCloudMirror,
  loadGuestData,
  loadLastSyncedAt,
  loadLastSyncSeq,
  loadPendingMutations,
  loadPendingWorkspaceIds,
  saveCachedUser,
  saveCloudMirror,
  saveGuestData,
  saveLastSyncedAt,
  saveLastSyncSeq,
  savePendingMutations,
  savePendingWorkspaceIds,
  setAuthToken,
} from '../core/storage';
import { applyRemoteDeltas, mergeWorkspaceLists } from '../core/syncMerge';
import { SyncChannel } from '../core/syncChannel';
import { useOnlineStatus } from '../core/useOnlineStatus';
import { useToast } from '../components/ui/ToastProvider';

const THEME_KEY = 'osmosis-theme-mode';
const ACCENT_KEY = 'osmosis-accent-color';
const TABLET_DOCK_POS_KEY = 'osmosis-tablet-dock-pos';

export interface StartRunOptions {
  mode: RunMode;
  count: RunCountOption;
  timed?: boolean;
  minutes?: number;
  chapters?: string[];
  topic?: string;
  questionIds?: string[];
  prioritizeUnmastered?: boolean;
  presetOverride?: StrictnessPresetId;
  label?: string;
  avoidFirstId?: string;
  blindRecall?: boolean;
  sessionType?: 'mcq' | 'frq' | 'cards';
}

export interface CardsFilterLink {
  chapter: string;
  topic: string;
}

interface OsmosisContextValue {
  ready: boolean;
  view: AppView;
  setView: (v: AppView) => void;
  pendingLeaveView: AppView | null;
  confirmLeaveSession: () => void;
  cancelLeaveSession: () => void;
  shareToken: string | null;
  clearShareRoute: () => void;

  // Theme & contrast-guarded accent
  themeMode: ThemeMode;
  setThemeMode: (mode: ThemeMode) => void;
  isDark: boolean;
  accentColor: string;
  setAccentColor: (hex: string) => void;
  guardedAccent: GuardedAccent;
  tabletDockPosition: TabletDockPosition;
  setTabletDockPosition: (pos: TabletDockPosition) => void;

  // Auth & Sync
  user: UserAccount | null;
  isOnline: boolean;
  syncStatus: SyncStatus;
  lastSyncedAt: string | null;
  syncConflictCount: number;
  smtpConfigured: boolean;
  geminiConfigured: boolean;
  stripeConfigured: boolean;
  pendingMergeWorkspaces: Workspace[] | null;
  pendingMutationCount: number;
  syncNow: () => Promise<void>;
  authModalOpen: boolean;
  authModalMode: 'login' | 'register';
  openAuthModal: (mode?: 'login' | 'register') => void;
  closeAuthModal: () => void;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (
    email: string,
    password: string,
    displayName?: string
  ) => Promise<{
    verificationRequired?: boolean;
    verificationCodeSent?: boolean;
    devCode?: string;
    eduVerificationRequired?: boolean;
    eduCodeSent?: boolean;
  }>;
  logoutAccount: () => Promise<void>;
  updateAccountProfile: (patch: { displayName?: string; themeMode?: ThemeMode; accentColor?: string }) => Promise<void>;
  refreshAccount: () => Promise<void>;
  executeGuestMerge: (strategy: 'keep_cloud' | 'upload_new' | 'smart_merge') => Promise<void>;
  dismissMergeWizard: () => void;

  // Workspaces
  workspaces: Workspace[];
  activeWorkspace: Workspace;
  switchWorkspace: (id: string) => void;
  createWorkspace: (name: string, settingsPatch?: Partial<WorkspaceSettings>) => void;
  importWorkspace: (ws: Workspace, opts?: { name?: string; includeProgress?: boolean }) => void;
  renameWorkspace: (id: string, name: string) => void;
  deleteWorkspace: (id: string) => void;
  mutateActiveWorkspace: (updater: (ws: Workspace) => Workspace) => void;
  updateWorkspaceSettings: (patch: Partial<WorkspaceSettings>) => void;
  cloneSharedWorkspace: (snapshot: import('../core/types').SharedBankSnapshot) => void;

  // Scope weighting, overrides, leech ack & FRQs
  setScopeImportance: (scopeLevel: 'chapter' | 'topic', scopeKey: string, importance: ScopeImportance) => void;
  saveQuestionOverride: (override: Omit<QuestionOverride, 'updatedAt'>) => void;
  clearQuestionOverride: (questionId: string, variantIndex?: number) => void;
  acknowledgeLeech: (questionId: string) => void;
  recordFrqAttempt: (frqId: string, attempt: FrqAttempt) => void;
  upsertFrqPrompt: (prompt: FrqPrompt) => void;
  deleteFrqPrompt: (frqId: string) => void;
  createChapter: (name: string) => boolean;
  renameChapter: (oldName: string, newName: string, opts?: { order?: string[] }) => boolean;
  setChapterOrder: (order: string[]) => void;

  // Study runs & drafts
  startRun: (opts: StartRunOptions) => boolean;
  resumeDraft: () => void;
  discardDraft: () => void;
  toggleDraftBlindRecall: () => void;
  submitAnswer: (
    questionId: string,
    selectedIndex: number,
    activeSeconds: number,
    confidence: ConfidenceLevel | null,
    opts?: {
      usedBlindRecall?: boolean;
      latencyLogRatio?: number | null;
      firstSelectedIndex?: number;
      answerSwitches?: number;
      switchedAnswer?: boolean;
    }
  ) => {
    correct: boolean;
    triggeredLeech: boolean;
    promotedToMastered: boolean;
    latencyLogRatio: number | null;
  } | null;
  advanceRunCursor: (deltaMs?: number) => void;
  updateDraftRemaining: (remainingMs: number, activeDurationMs: number) => void;
  extendTimeboxedRun: () => boolean;
  completeActiveRun: () => StudySession | null;
  saveRunPreset: (preset: Omit<RunPreset, 'id'> & { id?: string }) => void;
  deleteRunPreset: (id: string) => void;
  logRecoveryEvent: (event: RecoveryEvent, updatedQuestions: Question[]) => void;

  // Global overlays & cross-view links
  runSetupOpen: boolean;
  runSetupSeed: Partial<StartRunOptions> | null;
  openRunSetup: (seed?: Partial<StartRunOptions>) => void;
  closeRunSetup: () => void;
  calendarModalOpen: boolean;
  openCalendarModal: () => void;
  closeCalendarModal: () => void;
  shareModalOpen: boolean;
  openShareModal: () => void;
  closeShareModal: () => void;
  citationTarget: SourceCitation | null;
  openCitationViewer: (citation: SourceCitation) => void;
  closeCitationViewer: () => void;
  pdfUploadOpen: boolean;
  pdfUploadOnboardingMode: boolean;
  openPdfUpload: (opts?: { onboardingSingleChapter?: boolean }) => void;
  closePdfUpload: () => void;
  cardsFilterLink: CardsFilterLink | null;
  openCardsForTopic: (chapter: string, topic: string) => void;
  consumeCardsFilterLink: () => void;

  // Share link management
  shares: ShareLinkInfo[];
  refreshShares: () => Promise<void>;
  createShareLink: (
    title: string,
    description: string,
    includeFigureCrops?: boolean,
    includeProgress?: boolean
  ) => Promise<ShareLinkInfo | null>;
  revokeShareLink: (token: string) => Promise<void>;
}

const OsmosisContext = createContext<OsmosisContextValue | null>(null);

export function useOsmosis(): OsmosisContextValue {
  const ctx = useContext(OsmosisContext);
  if (!ctx) throw new Error('useOsmosis must be used inside OsmosisProvider');
  return ctx;
}

function parseShareTokenFromHash(): string | null {
  const hash = window.location.hash || '';
  const match = hash.match(/^#\/share\/([A-Za-z0-9_-]{8,128})$/);
  return match ? match[1] : null;
}

function workspaceHasMeaningfulGuestData(workspaces: Workspace[]): boolean {
  return workspaces.some(
    (ws) =>
      ws.sessions.length > 0 ||
      ws.questions.some((q) => q.progress.seen > 0) ||
      ws.checkpoints.length > 0 ||
      ws.cards.some((c) => Boolean(c.reviewedAt)) ||
      (ws.questions.length > 0 && ws.questions.length !== 12) ||
      (ws.cards.length > 0 && ws.questions.length === 0)
  );
}

function hexToRgba(hex: string, alpha: number): string {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16) || 37;
  const g = parseInt(h.slice(2, 4), 16) || 99;
  const b = parseInt(h.slice(4, 6), 16) || 235;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function OsmosisProvider({ children }: { children: React.ReactNode }) {
  const { pushToast } = useToast();

  const [ready, setReady] = useState(false);
  const [view, setRawView] = useState<AppView>('dashboard');
  const [pendingLeaveView, setPendingLeaveView] = useState<AppView | null>(null);
  const [shareToken, setShareToken] = useState<string | null>(() => parseShareTokenFromHash());

  // Theme state synced with index.html pre-paint script
  const [themeMode, setThemeModeState] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
    } catch {
      // ignore
    }
    return 'dark';
  });
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)').matches : true
  );
  const [accentColor, setAccentColorState] = useState<string>(() => {
    try {
      const saved = localStorage.getItem(ACCENT_KEY);
      if (saved && /^#[0-9a-fA-F]{6}$/.test(saved)) {
        // Migrate legacy crimson default to the logo-extracted Amethyst palette
        if (saved.toLowerCase() === '#ff5757' || saved.toLowerCase() === '#ff6161') {
          return DEFAULT_ACCENT_HEX;
        }
        return saved;
      }
    } catch {
      // ignore
    }
    return DEFAULT_ACCENT_HEX;
  });
  const [tabletDockPosition, setTabletDockPositionState] = useState<TabletDockPosition>(() => {
    try {
      const saved = localStorage.getItem(TABLET_DOCK_POS_KEY);
      if (saved === 'left' || saved === 'center' || saved === 'right') return saved;
    } catch {
      // ignore
    }
    return 'center';
  });

  const isDark = themeMode === 'dark' || (themeMode === 'system' && systemPrefersDark);
  const guardedAccent = useMemo(() => computeGuardedAccent(accentColor, isDark), [accentColor, isDark]);

  // Auth & sync state
  const isOnline = useOnlineStatus();
  const [user, setUser] = useState<UserAccount | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('local');
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [syncConflictCount, setSyncConflictCount] = useState(0);
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [stripeConfigured, setStripeConfigured] = useState(false);
  const [pendingMergeWorkspaces, setPendingMergeWorkspaces] = useState<Workspace[] | null>(null);
  const [pendingMutationCount, setPendingMutationCount] = useState(0);

  // Workspaces state (start blank until user creates or picks a workspace in onboarding)
  const [workspaces, setWorkspaces] = useState<Workspace[]>(() => [createBlankWorkspace('My Workspace')]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>('');

  // Overlays state
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register'>('login');
  const [runSetupOpen, setRunSetupOpen] = useState(false);
  const [runSetupSeed, setRunSetupSeed] = useState<Partial<StartRunOptions> | null>(null);
  const [calendarModalOpen, setCalendarModalOpen] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [citationTarget, setCitationTarget] = useState<SourceCitation | null>(null);
  const [pdfUploadOpen, setPdfUploadOpen] = useState(false);
  const [pdfUploadOnboardingMode, setPdfUploadOnboardingMode] = useState(false);
  const [cardsFilterLink, setCardsFilterLink] = useState<CardsFilterLink | null>(null);
  const [shares, setShares] = useState<ShareLinkInfo[]>([]);

  const syncTimersRef = useRef<Map<string, number>>(new Map());
  const pendingMutationsRef = useRef<SyncMutation[]>([]);
  const pendingWorkspaceIdsRef = useRef<Set<string>>(new Set());
  const flushingMutationsRef = useRef(false);
  const syncChannelRef = useRef<SyncChannel | null>(null);
  const workspacesRef = useRef<Workspace[]>(workspaces);
  workspacesRef.current = workspaces;
  const commitWorkspaces = useCallback((next: Workspace[]) => {
    workspacesRef.current = next;
    setWorkspaces(next);
  }, []);
  const userRef = useRef<UserAccount | null>(user);
  userRef.current = user;
  const activeWsIdRef = useRef<string>(activeWorkspaceId);
  activeWsIdRef.current = activeWorkspaceId;
  const viewRef = useRef<AppView>(view);
  viewRef.current = view;
  const activeDraftClearedRef = useRef(false);

  const setView = useCallback((nextView: AppView) => {
    const ws = workspacesRef.current.find((w) => w.id === activeWsIdRef.current) || workspacesRef.current[0];
    if (viewRef.current === 'study' && nextView !== 'study' && ws?.activeDraft && !activeDraftClearedRef.current) {
      setPendingLeaveView(nextView);
      return;
    }
    setRawView(nextView);
  }, []);

  // Listen to hash changes for #/share/:token
  useEffect(() => {
    const onHash = () => setShareToken(parseShareTokenFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Listen to OS color scheme changes
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const activeWorkspace = useMemo(() => {
    return workspaces.find((w) => w.id === activeWorkspaceId) || workspaces[0];
  }, [workspaces, activeWorkspaceId]);

  const effectiveAccentHex = activeWorkspace?.settings?.accentColor || accentColor;

  // Apply .dark class, data-theme attribute, meta theme-color, and logo-matched accent CSS vars
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', isDark);
    root.setAttribute('data-theme', isDark ? 'dark' : 'light');

    // Use the exact logo mid-ribbon (#64318F) in Warm Lab Paper when on the default accent
    const isDefaultAccent =
      effectiveAccentHex.toLowerCase() === DEFAULT_ACCENT_HEX.toLowerCase() ||
      effectiveAccentHex.toLowerCase() === LOGO_PALETTE.accentLight.toLowerCase();
    const resolvedAccent = isDefaultAccent
      ? computeGuardedAccent(isDark ? LOGO_PALETTE.accentDark : LOGO_PALETTE.accentLight, isDark)
      : computeGuardedAccent(effectiveAccentHex, isDark);

    root.style.setProperty('--stripe-accent', resolvedAccent.accent);
    root.style.setProperty('--accent', resolvedAccent.accent);
    root.style.setProperty(
      '--accent-hover',
      isDefaultAccent ? (isDark ? LOGO_PALETTE.ribbonPeak : '#532678') : resolvedAccent.accent
    );
    root.style.setProperty(
      '--accent-text',
      isDefaultAccent ? (isDark ? LOGO_PALETTE.ribbonPeak : LOGO_PALETTE.accentLight) : resolvedAccent.accentText
    );
    root.style.setProperty('--accent-fg', isDefaultAccent ? (isDark ? '#090B0E' : '#FFFFFF') : resolvedAccent.accentFg);
    root.style.setProperty('--accent-soft', hexToRgba(resolvedAccent.accent, isDark ? 0.14 : 0.095));
    root.style.setProperty('--accent-border', hexToRgba(resolvedAccent.accent, isDark ? 0.55 : 0.45));
    root.style.setProperty('--cta-bg', resolvedAccent.accent);
    root.style.setProperty(
      '--cta-bg-hover',
      isDefaultAccent ? (isDark ? LOGO_PALETTE.ribbonPeak : '#532678') : resolvedAccent.accent
    );
    root.style.setProperty('--cta-fg', isDefaultAccent ? (isDark ? '#090B0E' : '#FFFFFF') : resolvedAccent.accentFg);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', isDark ? '#090B0E' : '#F4F3EF');
  }, [isDark, effectiveAccentHex]);

  const refreshShares = useCallback(async () => {
    if (!userRef.current) {
      setShares([]);
      return;
    }
    try {
      const { shares: list } = await api.listShares();
      setShares(list);
    } catch {
      // ignore
    }
  }, []);

  const persistGuest = useCallback(
    async (nextWorkspaces: Workspace[], nextActiveId: string) => {
      if (userRef.current) return;
      const res = await saveGuestData(nextWorkspaces, nextActiveId);
      if (!res.ok && res.quotaError) {
        pushToast('Browser storage is full. Export a backup or sign in to sync.', 'warning', 6000);
      } else if (res.ok) {
        syncChannelRef.current?.broadcast({
          type: 'workspaces_updated',
          scope: 'guest',
          tabId: syncChannelRef.current.tabId,
          updatedAt: new Date().toISOString(),
        });
      }
    },
    [pushToast]
  );

  const markWorkspaceDirty = useCallback((wsId: string) => {
    if (!wsId) return;
    pendingWorkspaceIdsRef.current.add(wsId);
    void savePendingWorkspaceIds(Array.from(pendingWorkspaceIdsRef.current));
  }, []);

  const clearWorkspaceDirty = useCallback((wsId: string) => {
    if (!pendingWorkspaceIdsRef.current.has(wsId)) return;
    pendingWorkspaceIdsRef.current.delete(wsId);
    void savePendingWorkspaceIds(Array.from(pendingWorkspaceIdsRef.current));
  }, []);

  const markSyncedNow = useCallback(async (seq?: number) => {
    const nowIso = new Date().toISOString();
    setLastSyncedAt(nowIso);
    await saveLastSyncedAt(nowIso);
    if (typeof seq === 'number') await saveLastSyncSeq(seq);
    syncChannelRef.current?.broadcast({
      type: 'sync_completed',
      tabId: syncChannelRef.current.tabId,
      latestSeq: typeof seq === 'number' ? seq : 0,
      syncedAt: nowIso,
    });
  }, []);

  const flushPendingMutations = useCallback(async (opts?: { pullAfter?: boolean }) => {
    if (!userRef.current || flushingMutationsRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setSyncStatus('offline');
      return;
    }
    flushingMutationsRef.current = true;
    try {
      // Reload queued mutations from IDB so concurrent tabs do not clobber each other
      const storedQueued = await loadPendingMutations();
      const mergedById = new Map<string, SyncMutation>();
      for (const m of [...storedQueued, ...pendingMutationsRef.current]) {
        if (m?.mutationId) mergedById.set(m.mutationId, m);
      }
      pendingMutationsRef.current = Array.from(mergedById.values()).slice(-500);

      let latestSeq: number | undefined;
      let totalConflicts = 0;

      if (pendingMutationsRef.current.length > 0) {
        setSyncStatus('syncing');
        const batch = pendingMutationsRef.current.slice(0, 100);
        const res = await api.pushSync(batch);
        const sentIds = new Set(batch.map((m) => m.mutationId));
        pendingMutationsRef.current = pendingMutationsRef.current.filter((m) => !sentIds.has(m.mutationId));
        setPendingMutationCount(pendingMutationsRef.current.length);
        await savePendingMutations(pendingMutationsRef.current);
        syncChannelRef.current?.broadcast({
          type: 'mutations_updated',
          tabId: syncChannelRef.current.tabId,
          count: pendingMutationsRef.current.length,
        });
        if (typeof res.latestSeq === 'number') {
          latestSeq = res.latestSeq;
          await saveLastSyncSeq(res.latestSeq);
        }
      }

      // Push any workspaces marked dirty while offline
      const dirtyIds = Array.from(pendingWorkspaceIdsRef.current);
      if (dirtyIds.length > 0) {
        setSyncStatus('syncing');
        for (const wsId of dirtyIds) {
          const ws = workspacesRef.current.find((w) => w.id === wsId);
          if (!ws) {
            clearWorkspaceDirty(wsId);
            continue;
          }
          await api.putWorkspace(ws);
          clearWorkspaceDirty(wsId);
        }
      }

      if (opts?.pullAfter) {
        const since = await loadLastSyncSeq();
        const pulled = await api.pullSync(since);
        if (pulled.changes.length > 0) {
          const applied = applyRemoteDeltas(workspacesRef.current, pulled.changes);
          if (applied.appliedCount > 0) {
            commitWorkspaces(applied.workspaces);
            await saveCloudMirror(applied.workspaces);
            totalConflicts += applied.conflictsResolved;
          }
          latestSeq = pulled.latestSeq;
          await saveLastSyncSeq(pulled.latestSeq);
        } else if (typeof pulled.latestSeq === 'number') {
          latestSeq = pulled.latestSeq;
          await saveLastSyncSeq(pulled.latestSeq);
        }
      }

      if (totalConflicts > 0) {
        setSyncConflictCount((prev) => prev + totalConflicts);
      }

      if (syncTimersRef.current.size === 0 && pendingMutationsRef.current.length === 0 && pendingWorkspaceIdsRef.current.size === 0) {
        setSyncStatus('synced');
        await markSyncedNow(latestSeq);
      }
    } catch {
      setSyncStatus('offline');
    } finally {
      flushingMutationsRef.current = false;
    }
  }, [clearWorkspaceDirty, markSyncedNow]);

  const queueDeltaMutation = useCallback(
    (mutation: Omit<SyncMutation, 'mutationId' | 'updatedAt'> & { updatedAt?: string }) => {
      if (!userRef.current) return;
      const entry: SyncMutation = {
        ...mutation,
        mutationId: `mut-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        updatedAt: mutation.updatedAt || new Date().toISOString(),
      };
      pendingMutationsRef.current = [...pendingMutationsRef.current, entry].slice(-500);
      setPendingMutationCount(pendingMutationsRef.current.length);
      void savePendingMutations(pendingMutationsRef.current);
      syncChannelRef.current?.broadcast({
        type: 'mutations_updated',
        tabId: syncChannelRef.current.tabId,
        count: pendingMutationsRef.current.length,
      });
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSyncStatus('offline');
        return;
      }
      setSyncStatus('syncing');
      void flushPendingMutations();
    },
    [flushPendingMutations]
  );

  const queueCloudSync = useCallback(
    (ws: Workspace) => {
      if (!userRef.current) return;
      markWorkspaceDirty(ws.id);
      void saveCloudMirror(workspacesRef.current);
      syncChannelRef.current?.broadcast({
        type: 'workspaces_updated',
        scope: 'cloud',
        tabId: syncChannelRef.current.tabId,
        updatedAt: ws.updatedAt,
      });

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSyncStatus('offline');
        return;
      }

      setSyncStatus('syncing');
      const prevTimer = syncTimersRef.current.get(ws.id);
      if (prevTimer) window.clearTimeout(prevTimer);

      const timer = window.setTimeout(async () => {
        syncTimersRef.current.delete(ws.id);
        if (!userRef.current) return;
        try {
          await api.putWorkspace(ws);
          clearWorkspaceDirty(ws.id);
          await saveCloudMirror(workspacesRef.current);
          if (pendingMutationsRef.current.length > 0 || pendingWorkspaceIdsRef.current.size > 0) {
            await flushPendingMutations({ pullAfter: true });
          } else if (syncTimersRef.current.size === 0) {
            setSyncStatus('synced');
            await markSyncedNow();
          }
        } catch {
          setSyncStatus('offline');
        }
      }, 600);
      syncTimersRef.current.set(ws.id, timer);
    },
    [clearWorkspaceDirty, flushPendingMutations, markSyncedNow, markWorkspaceDirty]
  );

  const syncNow = useCallback(async () => {
    if (!userRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setSyncStatus('offline');
      pushToast('Still offline. Changes remain queued locally.', 'warning');
      return;
    }
    const prevQueued = pendingMutationsRef.current.length;
    await flushPendingMutations({ pullAfter: true });
    if (pendingMutationsRef.current.length === 0 && pendingWorkspaceIdsRef.current.size === 0) {
      pushToast(
        prevQueued > 0
          ? `Synced ${prevQueued} queued update${prevQueued === 1 ? '' : 's'} with the cloud.`
          : 'Everything is up to date.',
        'success'
      );
    }
  }, [flushPendingMutations, pushToast]);

  // Cross-tab BroadcastChannel sync with LWW conflict resolution
  useEffect(() => {
    const channel = new SyncChannel();
    syncChannelRef.current = channel;

    const unsubscribe = channel.subscribe(async (msg) => {
      if (msg.type === 'workspaces_updated') {
        if (msg.scope === 'guest' && !userRef.current) {
          const guest = await loadGuestData();
          const merged = mergeWorkspaceLists(workspacesRef.current, guest.workspaces, {
            activeWorkspaceId: activeWsIdRef.current,
            preserveActiveDraft: viewRef.current === 'study',
          });
          setWorkspaces(merged.workspaces);
          if (merged.conflictsResolved > 0) {
            setSyncConflictCount((c) => c + merged.conflictsResolved);
          }
        } else if (msg.scope === 'cloud' && userRef.current) {
          const mirror = await loadCloudMirror();
          if (mirror.length > 0) {
            const merged = mergeWorkspaceLists(workspacesRef.current, mirror, {
              activeWorkspaceId: activeWsIdRef.current,
              preserveActiveDraft: viewRef.current === 'study',
            });
            setWorkspaces(merged.workspaces);
            if (merged.conflictsResolved > 0) {
              setSyncConflictCount((c) => c + merged.conflictsResolved);
            }
          }
        }
      } else if (msg.type === 'mutations_updated' && userRef.current) {
        const queued = await loadPendingMutations();
        pendingMutationsRef.current = queued;
        setPendingMutationCount(queued.length);
      } else if (msg.type === 'sync_completed' && userRef.current) {
        setLastSyncedAt(msg.syncedAt);
        const queued = await loadPendingMutations();
        pendingMutationsRef.current = queued;
        setPendingMutationCount(queued.length);
        if (queued.length === 0) setSyncStatus('synced');
      }
    });

    return () => {
      unsubscribe();
      channel.close();
      syncChannelRef.current = null;
    };
  }, []);

  // Flush queued delta mutations & pull remote changes automatically on reconnect
  useEffect(() => {
    const onOnline = () => {
      if (!userRef.current) return;
      const hadQueued = pendingMutationsRef.current.length > 0 || pendingWorkspaceIdsRef.current.size > 0;
      void flushPendingMutations({ pullAfter: true }).then(() => {
        if (hadQueued && pendingMutationsRef.current.length === 0) {
          pushToast('Back online — queued changes synced.', 'success');
        }
      });
    };
    const onOffline = () => {
      if (userRef.current) setSyncStatus('offline');
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [flushPendingMutations, pushToast]);

  // Initial bootstrap: health + guest data + existing session / offline mirror fallback
  useEffect(() => {
    let cancelled = false;
    (async () => {
      api
        .health()
        .then((h) => {
          if (!cancelled) {
            setSmtpConfigured(Boolean(h.smtpConfigured));
            setGeminiConfigured(Boolean(h.geminiConfigured));
            setStripeConfigured(Boolean(h.stripeConfigured));
          }
        })
        .catch(() => {});

      const [guest, queued, dirtyWsIds, storedLastSynced] = await Promise.all([
        loadGuestData(),
        loadPendingMutations(),
        loadPendingWorkspaceIds(),
        loadLastSyncedAt(),
      ]);
      if (cancelled) return;
      pendingMutationsRef.current = queued;
      pendingWorkspaceIdsRef.current = new Set(dirtyWsIds);
      setPendingMutationCount(queued.length);
      if (storedLastSynced) setLastSyncedAt(storedLastSynced);

      const CONF_MIGRATION_KEY = 'osmosis:conf-default-off-v1';
      const shouldMigrateConfOff = (() => {
        try {
          return localStorage.getItem(CONF_MIGRATION_KEY) !== '1';
        } catch {
          return false;
        }
      })();
      const applyConfMigration = (list: Workspace[]): { list: Workspace[]; changed: boolean } => {
        if (!shouldMigrateConfOff) return { list, changed: false };
        let changed = false;
        const next = list.map((w) => {
          if (w.settings.confidenceEnabled) {
            changed = true;
            return {
              ...w,
              settings: { ...w.settings, confidenceEnabled: false },
              updatedAt: new Date().toISOString(),
            };
          }
          return w;
        });
        try {
          localStorage.setItem(CONF_MIGRATION_KEY, '1');
        } catch {
          // ignore storage errors
        }
        return { list: next, changed };
      };

      try {
        const { user: existing } = await api.me();
        if (cancelled) return;
        if (existing) {
          const boot = await api.bootstrapSync();
          if (cancelled) return;
          setUser(boot.user);
          await saveCachedUser(boot.user);
          if (typeof boot.latestSeq === 'number') await saveLastSyncSeq(boot.latestSeq);
          if (boot.user.themeMode) {
            setThemeModeState(boot.user.themeMode);
            try { localStorage.setItem(THEME_KEY, boot.user.themeMode); } catch { /* ignore */ }
          }
          if (boot.user.accentColor) {
            setAccentColorState(boot.user.accentColor);
            try { localStorage.setItem(ACCENT_KEY, boot.user.accentColor); } catch { /* ignore */ }
          }

          if (boot.workspaces.length > 0) {
            // Merge any offline local edits saved in mirror before network went down
            const mirror = await loadCloudMirror();
            const hasOfflineEdits = queued.length > 0 || dirtyWsIds.length > 0;
            const resolvedRaw =
              hasOfflineEdits && mirror.length > 0
                ? mergeWorkspaceLists(mirror, boot.workspaces).workspaces
                : boot.workspaces;
            const migrated = applyConfMigration(resolvedRaw);
            const resolvedWorkspaces = migrated.list;
            setWorkspaces(resolvedWorkspaces);
            setActiveWorkspaceId(resolvedWorkspaces[0].id);
            await saveCloudMirror(resolvedWorkspaces);
            if (migrated.changed) {
              for (const w of resolvedWorkspaces) {
                if (w.settings.confidenceEnabled === false) {
                  void api.putWorkspace(w).catch(() => {});
                }
              }
            }
          } else {
            const blank = createBlankWorkspace('My Workspace');
            setWorkspaces([blank]);
            setActiveWorkspaceId(blank.id);
            await saveCloudMirror([blank]);
          }

          if (queued.length > 0 || dirtyWsIds.length > 0) {
            void flushPendingMutations({ pullAfter: true });
          } else {
            setSyncStatus('synced');
            await markSyncedNow(boot.latestSeq);
          }
          api.listShares().then(({ shares: list }) => {
            if (!cancelled) setShares(list);
          }).catch(() => {});
          setReady(true);
          return;
        } else {
          // Confirmed signed-out online — ensure stale cloud cache is cleared
          await clearCloudCache();
        }
      } catch {
        // Offline reload: restore cached signed-in account and mirror even if queue is empty
        const [mirror, cachedUser] = await Promise.all([loadCloudMirror(), loadCachedUser()]);
        if (!cancelled && mirror.length > 0 && cachedUser) {
          const migrated = applyConfMigration(mirror);
          setUser(cachedUser);
          setWorkspaces(migrated.list);
          setActiveWorkspaceId(migrated.list[0].id);
          if (migrated.changed) await saveCloudMirror(migrated.list);
          setSyncStatus('offline');
          setReady(true);
          return;
        }
      }

      const migratedGuest = applyConfMigration(guest.workspaces);
      setWorkspaces(migratedGuest.list);
      setActiveWorkspaceId(guest.activeWorkspaceId);
      if (migratedGuest.changed) {
        void saveGuestData(migratedGuest.list, guest.activeWorkspaceId);
      }
      setSyncStatus('local');
      setReady(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [flushPendingMutations, markSyncedNow]);

  const setThemeMode = useCallback(
    (mode: ThemeMode) => {
      setThemeModeState(mode);
      try { localStorage.setItem(THEME_KEY, mode); } catch { /* ignore */ }
      if (userRef.current) {
        api.updateProfile({ themeMode: mode }).then(({ user: u }) => setUser(u)).catch(() => {});
      }
    },
    []
  );

  const setAccentColor = useCallback(
    (hex: string) => {
      setAccentColorState(hex);
      try { localStorage.setItem(ACCENT_KEY, hex); } catch { /* ignore */ }
      if (userRef.current) {
        api.updateProfile({ accentColor: hex }).then(({ user: u }) => setUser(u)).catch(() => {});
      }
    },
    []
  );

  const setTabletDockPosition = useCallback((pos: TabletDockPosition) => {
    setTabletDockPositionState(pos);
    try { localStorage.setItem(TABLET_DOCK_POS_KEY, pos); } catch { /* ignore */ }
  }, []);

  const mutateActiveWorkspace = useCallback(
    (updater: (ws: Workspace) => Workspace) => {
      const targetId = activeWsIdRef.current || workspacesRef.current[0]?.id;
      let updatedWs: Workspace | null = null;
      const next = workspacesRef.current.map((w) => {
        if (w.id !== targetId) return w;
        const mutated = updater(w);
        updatedWs = { ...mutated, updatedAt: new Date().toISOString() };
        return updatedWs;
      });
      commitWorkspaces(next);
      if (updatedWs) {
        if (userRef.current) queueCloudSync(updatedWs);
        else void persistGuest(next, targetId);
      }
    },
    [commitWorkspaces, persistGuest, queueCloudSync]
  );

  const updateWorkspaceSettings = useCallback(
    (patch: Partial<WorkspaceSettings>) => {
      mutateActiveWorkspace((ws) => ({
        ...ws,
        settings: { ...DEFAULT_WORKSPACE_SETTINGS, ...ws.settings, ...patch },
      }));
    },
    [mutateActiveWorkspace]
  );

  const switchWorkspace = useCallback(
    (id: string) => {
      if (!workspacesRef.current.some((w) => w.id === id)) return;
      activeWsIdRef.current = id;
      setActiveWorkspaceId(id);
      setRunSetupOpen(false);
      setShareModalOpen(false);
      if (!userRef.current) {
        void persistGuest(workspacesRef.current, id);
      }
      if (viewRef.current === 'study') setRawView('dashboard');
    },
    [persistGuest]
  );

  const createWorkspace = useCallback(
    (name: string, settingsPatch?: Partial<WorkspaceSettings>) => {
      const base = createBlankWorkspace(name.trim() || 'Untitled workspace');
      const ws: Workspace = {
        ...base,
        settings: {
          ...base.settings,
          ...(settingsPatch || {}),
          packOrigin: 'created',
        },
      };
      const next = [...workspacesRef.current, ws];
      commitWorkspaces(next);
      activeWsIdRef.current = ws.id;
      setActiveWorkspaceId(ws.id);
      if (userRef.current) queueCloudSync(ws);
      else void persistGuest(next, ws.id);
      pushToast(`Created workspace "${ws.name}"`, 'success');
    },
    [commitWorkspaces, persistGuest, pushToast, queueCloudSync]
  );

  const renameWorkspace = useCallback(
    (id: string, name: string) => {
      const clean = name.trim().slice(0, 80);
      if (!clean) return;
      const nowIso = new Date().toISOString();
      let updated: Workspace | null = null;
      const next = workspacesRef.current.map((w) => {
        if (w.id !== id) return w;
        updated = { ...w, name: clean, updatedAt: nowIso };
        return updated;
      });
      if (!updated) return;
      const targetWs: Workspace = updated;
      commitWorkspaces(next);
      if (userRef.current) {
        void saveCloudMirror(next);
        syncChannelRef.current?.broadcast({
          type: 'workspaces_updated',
          scope: 'cloud',
          tabId: syncChannelRef.current.tabId,
          updatedAt: nowIso,
        });
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          queueCloudSync(targetWs);
        } else {
          setSyncStatus('syncing');
          void api
            .patchWorkspaceMeta(id, { name: clean, updatedAt: nowIso })
            .then(() => {
              if (syncTimersRef.current.size === 0 && !pendingWorkspaceIdsRef.current.has(id)) {
                setSyncStatus('synced');
              }
            })
            .catch(() => {
              queueCloudSync(targetWs);
            });
        }
      } else {
        void persistGuest(next, activeWsIdRef.current || next[0]?.id || id);
      }
      pushToast(`Renamed to "${clean}"`, 'success');
    },
    [commitWorkspaces, persistGuest, pushToast, queueCloudSync]
  );

  const deleteWorkspace = useCallback(
    (id: string) => {
      if (workspacesRef.current.length <= 1) {
        pushToast('Keep at least one workspace.', 'warning');
        return;
      }
      const next = workspacesRef.current.filter((w) => w.id !== id);
      const nextActive = activeWsIdRef.current === id ? next[0].id : activeWsIdRef.current;
      commitWorkspaces(next);
      activeWsIdRef.current = nextActive;
      setActiveWorkspaceId(nextActive);
      if (userRef.current) {
        void saveCloudMirror(next);
        api.deleteWorkspace(id).catch(() => {});
      } else {
        void persistGuest(next, nextActive);
      }
      pushToast('Workspace deleted', 'info');
    },
    [commitWorkspaces, persistGuest, pushToast]
  );

  const importWorkspace = useCallback(
    (incoming: Workspace, opts?: { name?: string; includeProgress?: boolean }) => {
      const includeProgress = opts?.includeProgress !== false;
      const now = new Date().toISOString();
      const base = createStarterWorkspace(opts?.name?.trim() || incoming.name || 'Imported Workspace');
      const freshProgress = createStarterWorkspace().questions[0].progress;
      const incomingOrigin = incoming.settings?.packOrigin;
      const resolvedOrigin =
        incomingOrigin === 'library' || incomingOrigin === 'shared_link' || incomingOrigin === 'created'
          ? incomingOrigin
          : 'imported';
      const imported: Workspace = {
        ...base,
        ...incoming,
        id: base.id,
        name: base.name,
        settings: {
          ...base.settings,
          ...(incoming.settings || {}),
          packOrigin: resolvedOrigin,
        },
        questions: (incoming.questions || []).map((q) => ({
          ...q,
          progress: includeProgress && q.progress ? { ...q.progress } : { ...freshProgress },
          updatedAt: q.updatedAt || now,
        })),
        cards: (incoming.cards || []).map((c) => ({
          ...c,
          reviewedAt: includeProgress ? c.reviewedAt ?? null : null,
          updatedAt: c.updatedAt || now,
        })),
        frqPrompts: (incoming.frqPrompts || []).map((f) => ({
          ...f,
          attempts: includeProgress && Array.isArray(f.attempts) ? [...f.attempts] : [],
          updatedAt: f.updatedAt || now,
        })),
        presets: Array.isArray(incoming.presets) ? [...incoming.presets] : [],
        topicMeta: incoming.topicMeta && typeof incoming.topicMeta === 'object' ? { ...incoming.topicMeta } : {},
        sessions: includeProgress && Array.isArray(incoming.sessions) ? [...incoming.sessions] : [],
        checkpoints: includeProgress && Array.isArray(incoming.checkpoints) ? [...incoming.checkpoints] : [],
        recoveryEvents: includeProgress && Array.isArray(incoming.recoveryEvents) ? [...incoming.recoveryEvents] : [],
        achievements:
          includeProgress && incoming.achievements && !Array.isArray(incoming.achievements)
            ? { ...incoming.achievements }
            : {},
        conceptMastery:
          includeProgress && incoming.conceptMastery && !Array.isArray(incoming.conceptMastery)
            ? { ...incoming.conceptMastery }
            : {},
        questionOverrides: includeProgress && incoming.questionOverrides ? { ...incoming.questionOverrides } : {},
        activeDraft: null,
        updatedAt: now,
      };
      const next = [...workspacesRef.current, imported];
      commitWorkspaces(next);
      activeWsIdRef.current = imported.id;
      setActiveWorkspaceId(imported.id);
      if (userRef.current) queueCloudSync(imported);
      else void persistGuest(next, imported.id);
      setRawView('dashboard');
      pushToast(`Imported "${imported.name}" workspace`, 'success');
    },
    [commitWorkspaces, persistGuest, pushToast, queueCloudSync]
  );

  const cloneSharedWorkspace = useCallback(
    (snapshot: import('../core/types').SharedBankSnapshot) => {
      const now = new Date().toISOString();
      const base = createStarterWorkspace(snapshot.title);
      const freshProgress = createStarterWorkspace().questions[0].progress;
      const includeProgress = Boolean(snapshot.includeProgress);
      const meta = snapshot.workspaceMeta || null;
      const origin = snapshot.token?.startsWith('lib-') ? 'library' : 'shared_link';
      const cloned: Workspace = {
        ...base,
        name: snapshot.title,
        settings: {
          ...(meta?.settings ? { ...base.settings, ...meta.settings } : base.settings),
          packOrigin: origin,
        },
        topicMeta: meta?.topicMeta ? { ...meta.topicMeta } : base.topicMeta,
        questions: (snapshot.questions || []).map((q) => ({
          ...q,
          progress: includeProgress && q.progress ? { ...q.progress } : { ...freshProgress },
          updatedAt: now,
        })),
        cards: (snapshot.cards || []).map((c) => ({
          ...c,
          reviewedAt: includeProgress ? c.reviewedAt ?? null : null,
          updatedAt: now,
        })),
        frqPrompts: (snapshot.frqPrompts || []).map((f) => ({
          ...f,
          attempts: includeProgress && Array.isArray(f.attempts) ? [...f.attempts] : [],
          updatedAt: now,
        })),
        sessions: includeProgress && Array.isArray(meta?.sessions) ? [...meta.sessions] : [],
        checkpoints: includeProgress && Array.isArray(meta?.checkpoints) ? [...meta.checkpoints] : [],
        achievements:
          includeProgress && meta?.achievements && !Array.isArray(meta.achievements)
            ? { ...meta.achievements }
            : {},
      };
      const next = [...workspacesRef.current, cloned];
      commitWorkspaces(next);
      activeWsIdRef.current = cloned.id;
      setActiveWorkspaceId(cloned.id);
      if (userRef.current) queueCloudSync(cloned);
      else void persistGuest(next, cloned.id);
      window.location.hash = '';
      setShareToken(null);
      setRawView('dashboard');
      pushToast(`Cloned "${snapshot.title}" into your workspaces`, 'success');
    },
    [commitWorkspaces, persistGuest, pushToast, queueCloudSync]
  );

  // --- Scope Importance, Overrides, Leech Ack & FRQ Synthesis ---

  const setScopeImportance = useCallback(
    (scopeLevel: 'chapter' | 'topic', scopeKey: string, importance: ScopeImportance) => {
      const nowIso = new Date().toISOString();
      const entry = { scopeKey, scopeLevel, importance, updatedAt: nowIso };
      const wsId = activeWsIdRef.current;
      mutateActiveWorkspace((ws) => ({
        ...ws,
        topicMeta: { ...(ws.topicMeta || {}), [scopeKey]: entry },
      }));
      if (wsId) {
        queueDeltaMutation({
          workspaceId: wsId,
          entityType: 'topic_meta',
          entityId: scopeKey,
          op: 'upsert',
          payload: entry,
          updatedAt: nowIso,
        });
      }
    },
    [mutateActiveWorkspace, queueDeltaMutation]
  );

  const createChapter = useCallback(
    (name: string): boolean => {
      const clean = name.trim();
      if (!clean) return false;
      const ws = activeWorkspace;
      const existing = new Set<string>([
        ...(ws.settings.emptyChapters || []),
        ...ws.questions.map((q) => q.chapter || 'Unsorted'),
        ...ws.cards.map((c) => c.chapter || 'Unsorted'),
        ...(ws.frqPrompts || []).map((f) => f.chapter || 'Unsorted'),
      ]);
      if (existing.has(clean)) {
        pushToast(`Chapter "${clean}" already exists.`, 'info');
        return false;
      }
      const nextEmpty = [...(ws.settings.emptyChapters || []), clean];
      const nextOrder = [...(ws.settings.chapterOrder || []), clean];
      mutateActiveWorkspace((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          emptyChapters: Array.from(new Set(nextEmpty)),
          chapterOrder: Array.from(new Set(nextOrder)),
        },
      }));
      pushToast(`Created empty chapter "${clean}"`, 'success');
      return true;
    },
    [activeWorkspace, mutateActiveWorkspace, pushToast]
  );

  const renameChapter = useCallback(
    (oldName: string, newName: string, opts?: { order?: string[] }): boolean => {
      const from = oldName.trim();
      const to = newName.trim();
      if (!from || !to) return false;
      const didRename = from !== to;
      if (!didRename && !opts?.order) return false;
      const nowIso = new Date().toISOString();
      mutateActiveWorkspace((prev) => {
        const nextQuestions = didRename
          ? prev.questions.map((q) =>
              (q.chapter || 'Unsorted') === from ? { ...q, chapter: to, updatedAt: nowIso } : q
            )
          : prev.questions;
        const nextCards = didRename
          ? prev.cards.map((c) =>
              (c.chapter || 'Unsorted') === from ? { ...c, chapter: to, updatedAt: nowIso } : c
            )
          : prev.cards;
        const nextFrqs = didRename
          ? (prev.frqPrompts || []).map((f) =>
              (f.chapter || 'Unsorted') === from ? { ...f, chapter: to, updatedAt: nowIso } : f
            )
          : prev.frqPrompts;

        const nextTopicMeta: Record<string, TopicMetaEntry> = {};
        if (didRename) {
          for (const [k, v] of Object.entries(prev.topicMeta || {})) {
            if (v.scopeLevel === 'chapter' && k === from) {
              nextTopicMeta[to] = { ...v, scopeKey: to, updatedAt: nowIso };
            } else if (v.scopeLevel === 'topic' && k.startsWith(`${from}::`)) {
              const topicPart = k.slice(from.length + 2);
              const newKey = `${to}::${topicPart}`;
              nextTopicMeta[newKey] = { ...v, scopeKey: newKey, updatedAt: nowIso };
            } else {
              nextTopicMeta[k] = v;
            }
          }
        } else {
          Object.assign(nextTopicMeta, prev.topicMeta || {});
        }

        const nextPresets = didRename
          ? (prev.presets || []).map((preset) =>
              Array.isArray(preset.chapters) && preset.chapters.includes(from)
                ? {
                    ...preset,
                    chapters: Array.from(new Set(preset.chapters.map((c) => (c === from ? to : c)))),
                  }
                : preset
            )
          : prev.presets;

        const nextDraft =
          didRename && prev.activeDraft
            ? {
                ...prev.activeDraft,
                scope: prev.activeDraft.scope?.chapters
                  ? {
                      ...prev.activeDraft.scope,
                      chapters: Array.from(
                        new Set(prev.activeDraft.scope.chapters.map((c) => (c === from ? to : c)))
                      ),
                    }
                  : prev.activeDraft.scope,
                results: prev.activeDraft.results.map((r) =>
                  r.chapter === from ? { ...r, chapter: to } : r
                ),
              }
            : prev.activeDraft;

        const allKnownChapters = Array.from(
          new Set<string>([
            ...(prev.settings.chapterOrder || []),
            ...prev.questions.map((q) => q.chapter || 'Unsorted'),
            ...prev.cards.map((c) => c.chapter || 'Unsorted'),
            ...(prev.frqPrompts || []).map((f) => f.chapter || 'Unsorted'),
            ...(prev.settings.emptyChapters || []),
          ])
        );

        const baseOrder = opts?.order?.length
          ? opts.order.map((s) => s.trim()).filter(Boolean)
          : allKnownChapters;

        const nextOrder = Array.from(
          new Set(baseOrder.map((ch) => (didRename && ch === from ? to : ch)).filter(Boolean))
        );
        const nextEmpty = didRename
          ? Array.from(new Set((prev.settings.emptyChapters || []).map((ch) => (ch === from ? to : ch))))
          : prev.settings.emptyChapters;

        return {
          ...prev,
          questions: nextQuestions,
          cards: nextCards,
          frqPrompts: nextFrqs,
          topicMeta: nextTopicMeta,
          presets: nextPresets,
          activeDraft: nextDraft,
          settings: {
            ...prev.settings,
            chapterOrder: nextOrder,
            emptyChapters: nextEmpty,
          },
        };
      });
      if (didRename) {
        pushToast(`Renamed chapter to "${to}"`, 'success');
      } else if (opts?.order) {
        pushToast('Chapter order updated', 'success');
      }
      return true;
    },
    [mutateActiveWorkspace, pushToast]
  );

  const setChapterOrder = useCallback(
    (order: string[]) => {
      const clean = Array.from(new Set(order.map((s) => s.trim()).filter(Boolean)));
      mutateActiveWorkspace((prev) => ({
        ...prev,
        settings: {
          ...prev.settings,
          chapterOrder: clean,
        },
      }));
    },
    [mutateActiveWorkspace]
  );

  const saveQuestionOverride = useCallback(
    (override: Omit<QuestionOverride, 'updatedAt'>) => {
      const nowIso = new Date().toISOString();
      const key = overrideKey(override.questionId, override.variantIndex ?? -1);
      const entry: QuestionOverride = { ...override, updatedAt: nowIso };
      const wsId = activeWsIdRef.current;
      mutateActiveWorkspace((ws) => ({
        ...ws,
        questionOverrides: { ...(ws.questionOverrides || {}), [key]: entry },
      }));
      if (wsId) {
        queueDeltaMutation({
          workspaceId: wsId,
          entityType: 'override',
          entityId: key,
          op: 'upsert',
          payload: entry,
          updatedAt: nowIso,
        });
      }
      pushToast(entry.flagged ? 'Flagged for review.' : 'Removed review flag.', 'success');
    },
    [mutateActiveWorkspace, pushToast, queueDeltaMutation]
  );

  const clearQuestionOverride = useCallback(
    (questionId: string, variantIndex = -1) => {
      const key = overrideKey(questionId, variantIndex);
      const wsId = activeWsIdRef.current;
      mutateActiveWorkspace((ws) => {
        const nextOv = { ...(ws.questionOverrides || {}) };
        delete nextOv[key];
        return { ...ws, questionOverrides: nextOv };
      });
      if (wsId) {
        queueDeltaMutation({
          workspaceId: wsId,
          entityType: 'override',
          entityId: key,
          op: 'delete',
        });
      }
      pushToast('Reverted to original question.', 'info');
    },
    [mutateActiveWorkspace, pushToast, queueDeltaMutation]
  );

  const acknowledgeLeech = useCallback(
    (questionId: string) => {
      const nowIso = new Date().toISOString();
      const ws = workspacesRef.current.find((w) => w.id === activeWsIdRef.current) || workspacesRef.current[0];
      const target = ws?.questions.find((q) => q.id === questionId);
      const updatedQuestion = target
        ? { ...target, progress: { ...target.progress, leechAcknowledged: true }, updatedAt: nowIso }
        : null;
      mutateActiveWorkspace((prev) => ({
        ...prev,
        questions: prev.questions.map((q) => (q.id === questionId && updatedQuestion ? updatedQuestion : q)),
      }));
      if (ws && updatedQuestion) {
        queueDeltaMutation({
          workspaceId: ws.id,
          entityType: 'question',
          entityId: questionId,
          op: 'upsert',
          payload: updatedQuestion,
          updatedAt: nowIso,
        });
      }
      pushToast('Leech acknowledged. You can review its key-point card anytime.', 'info');
    },
    [mutateActiveWorkspace, pushToast, queueDeltaMutation]
  );

  const recordFrqAttempt = useCallback(
    (frqId: string, attempt: FrqAttempt) => {
      const ws = workspacesRef.current.find((w) => w.id === activeWsIdRef.current) || workspacesRef.current[0];
      const prompt = (ws?.frqPrompts || []).find((p) => p.id === frqId);
      if (!ws || !prompt) return;
      const nowDate = new Date();
      const nowIso = nowDate.toISOString();
      const config = resolveEffectiveConfig(ws.settings);
      const earnedRatio = computeFrqAttemptRatio(attempt);
      const importance = getScopeImportance(ws.topicMeta, prompt.chapter, prompt.topic);
      const updatedConcept = applyFrqConceptReview(ws.conceptMastery?.[prompt.conceptId], {
        conceptId: prompt.conceptId,
        chapter: prompt.chapter,
        topic: prompt.topic,
        earnedRatio,
        importance,
        config,
        nowDate,
      });
      const updatedPrompt: FrqPrompt = {
        ...prompt,
        attempts: [...(prompt.attempts || []), attempt],
        updatedAt: nowIso,
      };
      mutateActiveWorkspace((prev) => ({
        ...prev,
        frqPrompts: (prev.frqPrompts || []).map((p) => (p.id === frqId ? updatedPrompt : p)),
        conceptMastery: { ...(prev.conceptMastery || {}), [prompt.conceptId]: updatedConcept },
      }));
      queueDeltaMutation({
        workspaceId: ws.id,
        entityType: 'frq',
        entityId: frqId,
        op: 'upsert',
        payload: updatedPrompt,
        updatedAt: nowIso,
      });
      queueDeltaMutation({
        workspaceId: ws.id,
        entityType: 'concept',
        entityId: prompt.conceptId,
        op: 'upsert',
        payload: updatedConcept,
        updatedAt: nowIso,
      });
    },
    [mutateActiveWorkspace, queueDeltaMutation]
  );

  const upsertFrqPrompt = useCallback(
    (prompt: FrqPrompt) => {
      const nowIso = new Date().toISOString();
      const entry: FrqPrompt = { ...prompt, updatedAt: nowIso };
      const wsId = activeWsIdRef.current;
      mutateActiveWorkspace((ws) => {
        const list = ws.frqPrompts || [];
        const exists = list.some((p) => p.id === entry.id);
        return {
          ...ws,
          frqPrompts: exists ? list.map((p) => (p.id === entry.id ? entry : p)) : [entry, ...list],
        };
      });
      if (wsId) {
        queueDeltaMutation({
          workspaceId: wsId,
          entityType: 'frq',
          entityId: entry.id,
          op: 'upsert',
          payload: entry,
          updatedAt: nowIso,
        });
      }
    },
    [mutateActiveWorkspace, queueDeltaMutation]
  );

  const deleteFrqPrompt = useCallback(
    (frqId: string) => {
      const wsId = activeWsIdRef.current;
      mutateActiveWorkspace((ws) => ({
        ...ws,
        frqPrompts: (ws.frqPrompts || []).filter((p) => p.id !== frqId),
      }));
      if (wsId) {
        queueDeltaMutation({
          workspaceId: wsId,
          entityType: 'frq',
          entityId: frqId,
          op: 'delete',
        });
      }
      pushToast('FRQ prompt deleted.', 'info');
    },
    [mutateActiveWorkspace, pushToast, queueDeltaMutation]
  );

  // --- Auth & Guest-to-Cloud Merge ---

  const openAuthModal = useCallback((mode: 'login' | 'register' = 'login') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => setAuthModalOpen(false), []);

  const finalizeSignIn = useCallback(
    async (
      signedUser: UserAccount,
      token: string,
      isNewAccount: boolean,
      opts?: { keepAuthModalOpen?: boolean }
    ) => {
      setAuthToken(token);
      const guestSnapshot = workspacesRef.current;
      const guestHasData = workspaceHasMeaningfulGuestData(guestSnapshot);

      const boot = await api.bootstrapSync();
      setUser(signedUser);
      if (!opts?.keepAuthModalOpen) {
        setAuthModalOpen(false);
      }

      let finalWorkspaces: Workspace[] = boot.workspaces;
      if (isNewAccount) {
        if (guestHasData) {
          // Upload guest workspaces cleanly to brand-new account
          const merged = await api.mergeGuest('upload_new', guestSnapshot);
          finalWorkspaces = merged.workspaces;
          setWorkspaces(merged.workspaces);
          setActiveWorkspaceId(merged.workspaces[0]?.id || '');
          await clearGuestData();
          pushToast('Account created and local progress synced.', 'success');
        } else if (boot.workspaces.length > 0) {
          setWorkspaces(boot.workspaces);
          setActiveWorkspaceId(boot.workspaces[0].id);
        } else {
          const blank = createBlankWorkspace('My Workspace');
          finalWorkspaces = [blank];
          setWorkspaces([blank]);
          setActiveWorkspaceId(blank.id);
        }
      } else if (guestHasData && boot.workspaces.length > 0) {
        // Existing cloud account + meaningful guest progress → launch Merge Wizard
        setWorkspaces(boot.workspaces);
        setActiveWorkspaceId(boot.workspaces[0].id);
        setPendingMergeWorkspaces(guestSnapshot);
      } else if (boot.workspaces.length > 0) {
        setWorkspaces(boot.workspaces);
        setActiveWorkspaceId(boot.workspaces[0].id);
        pushToast(`Signed in as ${signedUser.displayName || signedUser.email}`, 'success');
      } else {
        const merged = await api.mergeGuest('upload_new', guestSnapshot);
        finalWorkspaces = merged.workspaces;
        setWorkspaces(merged.workspaces);
        setActiveWorkspaceId(merged.workspaces[0]?.id || '');
      }

      if (signedUser.themeMode) {
        setThemeModeState(signedUser.themeMode);
        try { localStorage.setItem(THEME_KEY, signedUser.themeMode); } catch { /* ignore */ }
      }
      if (signedUser.accentColor) {
        setAccentColorState(signedUser.accentColor);
        try { localStorage.setItem(ACCENT_KEY, signedUser.accentColor); } catch { /* ignore */ }
      }
      await saveCachedUser(signedUser);
      await saveCloudMirror(finalWorkspaces);
      if (typeof boot.latestSeq === 'number') await saveLastSyncSeq(boot.latestSeq);
      await markSyncedNow(boot.latestSeq);
      setSyncStatus('synced');
      void api.listShares().then(({ shares: list }) => setShares(list)).catch(() => {});
    },
    [markSyncedNow, pushToast]
  );

  const loginWithEmail = useCallback(
    async (email: string, password: string) => {
      const { user: u, token } = await api.login({ email, password });
      await finalizeSignIn(u, token, false);
    },
    [finalizeSignIn]
  );

  const registerWithEmail = useCallback(
    async (email: string, password: string, displayName?: string) => {
      const res = await api.register({ email, password, displayName });
      const requiresVerification = Boolean(!res.user.emailVerifiedAt);
      await finalizeSignIn(res.user, res.token, true, {
        keepAuthModalOpen: requiresVerification,
      });
      return {
        verificationRequired: requiresVerification,
        verificationCodeSent: Boolean(res.verificationCodeSent ?? res.eduCodeSent),
        devCode: res.devCode,
        eduVerificationRequired: Boolean(res.eduVerificationRequired),
        eduCodeSent: Boolean(res.eduCodeSent),
      };
    },
    [finalizeSignIn]
  );

  const executeGuestMerge = useCallback(
    async (strategy: 'keep_cloud' | 'upload_new' | 'smart_merge') => {
      if (!pendingMergeWorkspaces) return;
      const { workspaces: merged } = await api.mergeGuest(strategy, pendingMergeWorkspaces);
      setWorkspaces(merged);
      setActiveWorkspaceId(merged[0]?.id || '');
      setPendingMergeWorkspaces(null);
      await saveCloudMirror(merged);
      await clearGuestData();
      setSyncStatus('synced');
      pushToast(
        strategy === 'keep_cloud'
          ? 'Using your synced cloud workspaces.'
          : strategy === 'upload_new'
          ? 'Uploaded local data as new cloud workspace(s).'
          : 'Smart merge complete.',
        'success'
      );
    },
    [pendingMergeWorkspaces, pushToast]
  );

  const dismissMergeWizard = useCallback(() => {
    setPendingMergeWorkspaces(null);
  }, []);

  const logoutAccount = useCallback(async () => {
    // Flush pending sync timers first
    for (const timer of syncTimersRef.current.values()) window.clearTimeout(timer);
    syncTimersRef.current.clear();

    try { await api.logout(); } catch { /* ignore */ }
    setAuthToken(null);
    setUser(null);
    setShares([]);
    setPendingMergeWorkspaces(null);
    pendingMutationsRef.current = [];
    pendingWorkspaceIdsRef.current.clear();
    setPendingMutationCount(0);
    setLastSyncedAt(null);
    await clearCloudCache();
    const guest = await loadGuestData();
    setWorkspaces(guest.workspaces);
    setActiveWorkspaceId(guest.activeWorkspaceId);
    setSyncStatus('local');
    pushToast('Signed out. Switched back to local guest mode.', 'info');
  }, [pushToast]);

  const updateAccountProfile = useCallback(
    async (patch: { displayName?: string; themeMode?: ThemeMode; accentColor?: string }) => {
      const { user: updated } = await api.updateProfile(patch);
      setUser(updated);
      if (patch.themeMode) setThemeModeState(patch.themeMode);
      if (patch.accentColor) setAccentColorState(patch.accentColor);
    },
    []
  );

  const refreshAccount = useCallback(async () => {
    try {
      const { user: fresh } = await api.me();
      if (fresh) setUser(fresh);
    } catch {
      // ignore
    }
  }, []);

  // --- Study Runs ---

  const startRun = useCallback(
    (opts: StartRunOptions): boolean => {
      const ws = workspacesRef.current.find((w) => w.id === activeWsIdRef.current) || workspacesRef.current[0];
      if (!ws) return false;
      const selected = selectQuestionsForRun(ws.questions, ws.settings, {
        chapters: opts.chapters,
        topic: opts.topic,
        questionIds: opts.questionIds,
        prioritizeUnmastered: opts.prioritizeUnmastered,
        count: opts.count,
        mode: opts.mode,
        presetOverride: opts.presetOverride,
        avoidFirstId: opts.avoidFirstId,
        topicMeta: ws.topicMeta,
        conceptMastery: ws.conceptMastery,
      });

      if (!selected.length) {
        pushToast('No active questions match that scope. Check hidden chapters or widen scope.', 'warning');
        return false;
      }

      const built = selected.map((q) => buildRunItem(q, ws.settings, ws.questionOverrides));
      const variantMap = new Map(selected.map((q, i) => [q.id, built[i].nextVariantIndex]));
      const timeboxed = opts.mode === 'timeboxed';
      const timed = timeboxed || Boolean(opts.timed);
      const timeLimitMs = timed ? Math.max(1, opts.minutes || 10) * 60_000 : 0;

      const label =
        opts.label ||
        (opts.topic
          ? opts.topic
          : opts.chapters && opts.chapters.length === 1
          ? opts.chapters[0]
          : timeboxed
          ? `Timed session (${opts.minutes || 10} min)`
          : opts.mode === 'comprehensive'
          ? 'Missed & weakest'
          : 'Recommended');

      const draft: DraftSession = {
        id: `run-${Date.now().toString(36)}`,
        mode: opts.mode,
        label,
        scope: { chapters: opts.chapters || [], topic: opts.topic || '' },
        presetUsed: opts.presetOverride || ws.settings.strictnessPreset,
        timed,
        timeboxed,
        timeLimitMs,
        remainingMs: timeLimitMs,
        startedAt: new Date().toISOString(),
        cursor: 0,
        items: built.map((b) => b.item),
        results: [],
        activeDurationMs: 0,
        blindRecall: opts.blindRecall ?? Boolean(ws.settings.blindRecallDefault),
      };

      activeDraftClearedRef.current = false;
      mutateActiveWorkspace((prev) => ({
        ...prev,
        activeDraft: draft,
        questions: prev.questions.map((q) =>
          variantMap.has(q.id)
            ? { ...q, progress: { ...q.progress, lastVariantIndex: variantMap.get(q.id)! } }
            : q
        ),
      }));

      setRunSetupOpen(false);
      setRawView('study');
      return true;
    },
    [mutateActiveWorkspace, pushToast]
  );

  const resumeDraft = useCallback(() => {
    activeDraftClearedRef.current = false;
    setRawView('study');
  }, []);

  const discardDraft = useCallback(() => {
    activeDraftClearedRef.current = true;
    mutateActiveWorkspace((ws) => ({ ...ws, activeDraft: null }));
    if (viewRef.current === 'study') setRawView('dashboard');
    pushToast('Active session discarded.', 'info');
  }, [mutateActiveWorkspace, pushToast]);

  const confirmLeaveSession = useCallback(() => {
    const target = pendingLeaveView;
    activeDraftClearedRef.current = true;
    mutateActiveWorkspace((ws) => (ws.activeDraft ? { ...ws, activeDraft: null } : ws));
    setPendingLeaveView(null);
    if (target) {
      setRawView(target);
    }
  }, [mutateActiveWorkspace, pendingLeaveView]);

  const cancelLeaveSession = useCallback(() => {
    setPendingLeaveView(null);
  }, []);

  const toggleDraftBlindRecall = useCallback(() => {
    mutateActiveWorkspace((ws) =>
      ws.activeDraft
        ? { ...ws, activeDraft: { ...ws.activeDraft, blindRecall: !ws.activeDraft.blindRecall } }
        : ws
    );
  }, [mutateActiveWorkspace]);

  const submitAnswer = useCallback(
    (
      questionId: string,
      selectedIndex: number,
      activeSeconds: number,
      confidence: ConfidenceLevel | null,
      opts?: {
        usedBlindRecall?: boolean;
        latencyLogRatio?: number | null;
        firstSelectedIndex?: number;
        answerSwitches?: number;
        switchedAnswer?: boolean;
      }
    ) => {
      const ws = workspacesRef.current.find((w) => w.id === activeWsIdRef.current) || workspacesRef.current[0];
      const draft = ws?.activeDraft;
      if (!ws || !draft) return null;
      const item = draft.items.find((i) => i.questionId === questionId);
      const q = ws.questions.find((x) => x.id === questionId);
      if (!item || !q) return null;

      const correct = selectedIndex === item.answer;
      const config = resolveEffectiveConfig(ws.settings, draft.presetUsed);
      const wordCount = computeWordCount(item.question, item.options);
      const baselineWpm = ws.settings.baselineWpm ?? 220;
      const importance = getScopeImportance(ws.topicMeta, q.chapter, q.topic);
      const targetExamDate = ws.settings.targetExamDate || ws.settings.examDate || null;
      const nowDate = new Date();
      const nowIso = nowDate.toISOString();

      const outcome = applyReview(q.progress, correct, activeSeconds, confidence, config, nowDate, {
        wordCount,
        baselineWpm,
        importance,
        targetExamDate,
        usedBlindRecall: opts?.usedBlindRecall,
        switchedAnswer: opts?.switchedAnswer,
        answerSwitches: opts?.answerSwitches,
        confidenceEnabled: ws.settings.confidenceEnabled,
      });

      const nextBaselineWpm = updateBaselineWpm(baselineWpm, wordCount, activeSeconds, {
        correct,
        paused: false,
        latencyLogRatio: outcome.latencyLogRatio,
      });
      const conceptId = getQuestionConceptId(q);
      const nextConcept = applyConceptReview(ws.conceptMastery?.[conceptId], {
        conceptId,
        chapter: q.chapter || 'Unsorted',
        topic: q.topic || 'General',
        correct,
        confidence,
        latencyLogRatio: outcome.latencyLogRatio,
        usedBlindRecall: opts?.usedBlindRecall,
        switchedAnswer: opts?.switchedAnswer,
        importance,
        config,
        nowDate,
      });

      const resEntry: ActiveRunResult = {
        questionId,
        chapter: q.chapter || 'Unsorted',
        topic: q.topic || 'General',
        correct,
        activeSeconds,
        latencyLogRatio: outcome.latencyLogRatio ?? undefined,
        usedBlindRecall: opts?.usedBlindRecall,
        selectedIndex,
        firstSelectedIndex: opts?.firstSelectedIndex,
        answerSwitches: opts?.answerSwitches,
        switchedAnswer: opts?.switchedAnswer,
        confidence,
        triggeredLeech: outcome.triggeredLeech,
      };

      mutateActiveWorkspace((prev) => ({
        ...prev,
        settings: { ...prev.settings, baselineWpm: nextBaselineWpm },
        questions: prev.questions.map((x) =>
          x.id === questionId ? { ...x, progress: outcome.progress, updatedAt: nowIso } : x
        ),
        conceptMastery: { ...(prev.conceptMastery || {}), [conceptId]: nextConcept },
        activeDraft: prev.activeDraft
          ? {
              ...prev.activeDraft,
              results: [...prev.activeDraft.results, resEntry],
              activeDurationMs: prev.activeDraft.activeDurationMs + Math.round(activeSeconds * 1000),
            }
          : null,
      }));

      const updatedQuestion: Question = { ...q, progress: outcome.progress, updatedAt: nowIso };
      queueDeltaMutation({
        workspaceId: ws.id,
        entityType: 'question',
        entityId: questionId,
        op: 'upsert',
        payload: updatedQuestion,
        updatedAt: nowIso,
      });
      queueDeltaMutation({
        workspaceId: ws.id,
        entityType: 'concept',
        entityId: conceptId,
        op: 'upsert',
        payload: nextConcept,
        updatedAt: nowIso,
      });

      return {
        correct,
        triggeredLeech: outcome.triggeredLeech,
        promotedToMastered: outcome.promotedToMastered,
        latencyLogRatio: outcome.latencyLogRatio,
      };
    },
    [mutateActiveWorkspace, queueDeltaMutation]
  );

  const advanceRunCursor = useCallback(
    (deltaMs = 0) => {
      mutateActiveWorkspace((ws) => {
        if (!ws.activeDraft) return ws;
        return {
          ...ws,
          activeDraft: {
            ...ws.activeDraft,
            cursor: ws.activeDraft.cursor + 1,
            remainingMs: ws.activeDraft.timed
              ? Math.max(0, ws.activeDraft.remainingMs - deltaMs)
              : ws.activeDraft.remainingMs,
          },
        };
      });
    },
    [mutateActiveWorkspace]
  );

  const updateDraftRemaining = useCallback(
    (remainingMs: number, activeDurationMs: number) => {
      mutateActiveWorkspace((ws) => {
        if (!ws.activeDraft) return ws;
        return {
          ...ws,
          activeDraft: { ...ws.activeDraft, remainingMs, activeDurationMs },
        };
      });
    },
    [mutateActiveWorkspace]
  );

  const extendTimeboxedRun = useCallback((): boolean => {
    const ws = workspacesRef.current.find((w) => w.id === activeWsIdRef.current) || workspacesRef.current[0];
    const draft = ws?.activeDraft;
    if (!ws || !draft) return false;
    const lastId = draft.items[draft.items.length - 1]?.questionId;
    const pool = selectQuestionsForRun(ws.questions, ws.settings, {
      chapters: draft.scope.chapters,
      topic: draft.scope.topic,
      count: 'all',
      mode: 'timeboxed',
      presetOverride: draft.presetUsed,
      avoidFirstId: lastId,
      topicMeta: ws.topicMeta,
      conceptMastery: ws.conceptMastery,
    });
    if (!pool.length) return false;
    const built = pool.map((q) => buildRunItem(q, ws.settings, ws.questionOverrides));
    const variantMap = new Map(pool.map((q, i) => [q.id, built[i].nextVariantIndex]));
    mutateActiveWorkspace((prev) => {
      if (!prev.activeDraft) return prev;
      return {
        ...prev,
        questions: prev.questions.map((q) =>
          variantMap.has(q.id)
            ? { ...q, progress: { ...q.progress, lastVariantIndex: variantMap.get(q.id)! } }
            : q
        ),
        activeDraft: {
          ...prev.activeDraft,
          items: [...prev.activeDraft.items, ...built.map((b) => b.item)],
        },
      };
    });
    return true;
  }, [mutateActiveWorkspace]);

  const completeActiveRun = useCallback((): StudySession | null => {
    const ws = workspacesRef.current.find((w) => w.id === activeWsIdRef.current) || workspacesRef.current[0];
    const draft = ws?.activeDraft;
    if (!ws || !draft) return null;

    if (draft.results.length === 0) {
      activeDraftClearedRef.current = true;
      mutateActiveWorkspace((prev) => ({ ...prev, activeDraft: null }));
      return null;
    }

    const correctCount = draft.results.filter((r) => r.correct).length;
    const confidenceSummary: Partial<Record<ConfidenceLevel, number>> = {};
    for (const r of draft.results) {
      if (r.confidence) confidenceSummary[r.confidence] = (confidenceSummary[r.confidence] || 0) + 1;
    }

    const now = new Date();
    const session: StudySession = {
      id: `sess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      completedAt: now.toISOString(),
      localDateKey: localDateKey(now),
      mode: draft.label,
      scope: draft.scope,
      presetUsed: draft.presetUsed,
      totalCount: draft.results.length,
      correctCount,
      activeDurationMs: draft.activeDurationMs,
      confidenceSummary,
    };

    const tempWs: Workspace = {
      ...ws,
      sessions: [...ws.sessions, session],
      activeDraft: null,
    };

    const checkpoint = buildCheckpoint(tempWs, 'quiz', {
      focus: draft.label,
      totalCount: session.totalCount,
      correctCount: session.correctCount,
      activeDurationMs: session.activeDurationMs,
    });

    // Evaluate achievements strictly on real completion events (never during render)
    const earnedMap = { ...ws.achievements };
    const newlyEarned: string[] = [];
    for (const ach of computeAchievements(tempWs)) {
      if (ach.earned && !earnedMap[ach.id]) {
        earnedMap[ach.id] = now.toISOString();
        newlyEarned.push(ach.name);
      }
    }

    activeDraftClearedRef.current = true;
    mutateActiveWorkspace((prev) => ({
      ...prev,
      activeDraft: null,
      sessions: [...prev.sessions, session],
      checkpoints: [...prev.checkpoints, checkpoint].slice(-120),
      achievements: earnedMap,
    }));

    queueDeltaMutation({
      workspaceId: ws.id,
      entityType: 'session',
      entityId: session.id,
      op: 'upsert',
      payload: session,
      updatedAt: session.completedAt,
    });

    if (newlyEarned.length > 0) {
      pushToast(`Achievement unlocked: ${newlyEarned.join(', ')}`, 'success', 5000);
    }

    return session;
  }, [mutateActiveWorkspace, pushToast, queueDeltaMutation]);

  const saveRunPreset = useCallback(
    (preset: Omit<RunPreset, 'id'> & { id?: string }) => {
      const id = preset.id || `preset-${Date.now().toString(36)}`;
      const entry: RunPreset = { ...preset, id };
      mutateActiveWorkspace((ws) => {
        const exists = ws.presets.some((p) => p.id === id);
        return {
          ...ws,
          presets: exists ? ws.presets.map((p) => (p.id === id ? entry : p)) : [...ws.presets, entry],
        };
      });
      pushToast(`Saved preset "${entry.name}"`, 'success');
    },
    [mutateActiveWorkspace, pushToast]
  );

  const deleteRunPreset = useCallback(
    (id: string) => {
      mutateActiveWorkspace((ws) => ({
        ...ws,
        presets: ws.presets.filter((p) => p.id !== id),
      }));
      pushToast('Preset deleted', 'info');
    },
    [mutateActiveWorkspace, pushToast]
  );

  const logRecoveryEvent = useCallback(
    (event: RecoveryEvent, updatedQuestions: Question[]) => {
      mutateActiveWorkspace((ws) => ({
        ...ws,
        questions: updatedQuestions,
        recoveryEvents: [...ws.recoveryEvents, event],
      }));
      pushToast(`Logged recovery for ${event.recoveredCount} question(s) (isolated from stats).`, 'info');
    },
    [mutateActiveWorkspace, pushToast]
  );

  // --- Overlays & Cross-view Links ---

  const openRunSetup = useCallback((seed?: Partial<StartRunOptions>) => {
    setRunSetupSeed(seed || null);
    setRunSetupOpen(true);
  }, []);
  const closeRunSetup = useCallback(() => setRunSetupOpen(false), []);

  const openCalendarModal = useCallback(() => setCalendarModalOpen(true), []);
  const closeCalendarModal = useCallback(() => setCalendarModalOpen(false), []);

  const openShareModal = useCallback(() => setShareModalOpen(true), []);
  const closeShareModal = useCallback(() => setShareModalOpen(false), []);

  const openCitationViewer = useCallback((citation: SourceCitation) => setCitationTarget(citation), []);
  const closeCitationViewer = useCallback(() => setCitationTarget(null), []);

  const openPdfUpload = useCallback((opts?: { onboardingSingleChapter?: boolean }) => {
    setPdfUploadOnboardingMode(Boolean(opts?.onboardingSingleChapter));
    setPdfUploadOpen(true);
  }, []);
  const closePdfUpload = useCallback(() => {
    setPdfUploadOpen(false);
    setPdfUploadOnboardingMode(false);
  }, []);

  const openCardsForTopic = useCallback((chapter: string, topic: string) => {
    setCardsFilterLink({ chapter, topic });
    setView('flashcards');
  }, []);

  const consumeCardsFilterLink = useCallback(() => setCardsFilterLink(null), []);

  const clearShareRoute = useCallback(() => {
    window.location.hash = '';
    setShareToken(null);
  }, []);

  const createShareLink = useCallback(
    async (
      title: string,
      description: string,
      includeFigureCrops = false,
      includeProgress = false
    ): Promise<ShareLinkInfo | null> => {
      if (!userRef.current) {
        openAuthModal('login');
        return null;
      }
      const ws = workspacesRef.current.find((w) => w.id === activeWsIdRef.current) || workspacesRef.current[0];
      if (!ws) return null;
      if (!canShareWorkspace(ws)) {
        throw new Error('Only packs you created yourself can be shared.');
      }
      const { share } = await api.createShare({
        sourceWorkspaceId: ws.id,
        title,
        description,
        includeFigureCrops,
        includeProgress,
        questions: ws.questions,
        cards: ws.cards,
        frqPrompts: ws.frqPrompts || [],
        workspaceMeta: {
          settings: ws.settings,
          topicMeta: ws.topicMeta,
          ...(includeProgress
            ? {
                sessions: ws.sessions,
                checkpoints: ws.checkpoints,
                achievements: ws.achievements,
              }
            : {}),
        },
      });
      setShares((prev) => [share, ...prev]);
      return share;
    },
    [openAuthModal]
  );

  const revokeShareLink = useCallback(
    async (token: string) => {
      await api.revokeShare(token);
      setShares((prev) =>
        prev.map((s) => (s.token === token ? { ...s, revokedAt: new Date().toISOString() } : s))
      );
      pushToast('Share link revoked', 'info');
    },
    [pushToast]
  );

  const value: OsmosisContextValue = {
    ready,
    view,
    setView,
    pendingLeaveView,
    confirmLeaveSession,
    cancelLeaveSession,
    shareToken,
    clearShareRoute,
    themeMode,
    setThemeMode,
    isDark,
    accentColor,
    setAccentColor,
    guardedAccent,
    tabletDockPosition,
    setTabletDockPosition,
    user,
    isOnline,
    syncStatus,
    lastSyncedAt,
    syncConflictCount,
    smtpConfigured,
    geminiConfigured,
    stripeConfigured,
    pendingMergeWorkspaces,
    pendingMutationCount,
    syncNow,
    authModalOpen,
    authModalMode,
    openAuthModal,
    closeAuthModal,
    loginWithEmail,
    registerWithEmail,
    logoutAccount,
    updateAccountProfile,
    refreshAccount,
    executeGuestMerge,
    dismissMergeWizard,
    workspaces,
    activeWorkspace,
    switchWorkspace,
    createWorkspace,
    importWorkspace,
    renameWorkspace,
    deleteWorkspace,
    mutateActiveWorkspace,
    updateWorkspaceSettings,
    cloneSharedWorkspace,
    setScopeImportance,
    saveQuestionOverride,
    clearQuestionOverride,
    acknowledgeLeech,
    recordFrqAttempt,
    upsertFrqPrompt,
    deleteFrqPrompt,
    createChapter,
    renameChapter,
    setChapterOrder,
    startRun,
    resumeDraft,
    discardDraft,
    toggleDraftBlindRecall,
    submitAnswer,
    advanceRunCursor,
    updateDraftRemaining,
    extendTimeboxedRun,
    completeActiveRun,
    saveRunPreset,
    deleteRunPreset,
    logRecoveryEvent,
    runSetupOpen,
    runSetupSeed,
    openRunSetup,
    closeRunSetup,
    calendarModalOpen,
    openCalendarModal,
    closeCalendarModal,
    shareModalOpen,
    openShareModal,
    closeShareModal,
    citationTarget,
    openCitationViewer,
    closeCitationViewer,
    pdfUploadOpen,
    pdfUploadOnboardingMode,
    openPdfUpload,
    closePdfUpload,
    cardsFilterLink,
    openCardsForTopic,
    consumeCardsFilterLink,
    shares,
    refreshShares,
    createShareLink,
    revokeShareLink,
  };

  return <OsmosisContext.Provider value={value}>{children}</OsmosisContext.Provider>;
}
