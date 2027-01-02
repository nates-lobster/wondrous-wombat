import type {
  BetaFeedbackCategory,
  BetaFeedbackContext,
  BetaFeedbackItem,
  ShareLinkInfo,
  SharedBankSnapshot,
  ThemeMode,
  UserAccount,
  Workspace,
} from './types';
import { buildSeedCards, buildSeedFrqs, buildSeedQuestions } from './seed';
import { DEFAULT_WORKSPACE_SETTINGS } from './engine';

const IDB_NAME = 'osmosis_guest_v2';
const IDB_VERSION = 1;
const IDB_STORE = 'kv';
const WORKSPACES_KEY = 'workspaces';
const ACTIVE_WS_KEY = 'active_workspace_id';
const LS_FALLBACK_KEY = 'osmosis_guest_fallback_v2';

export function createStarterWorkspace(name = 'Osmosis Basics'): Workspace {
  const ts = new Date().toISOString();
  return {
    id: `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    settings: { ...DEFAULT_WORKSPACE_SETTINGS },
    presets: [],
    activeDraft: null,
    achievements: {},
    questions: buildSeedQuestions(),
    cards: buildSeedCards(),
    frqPrompts: buildSeedFrqs(),
    sessions: [],
    checkpoints: [],
    recoveryEvents: [],
    updatedAt: ts,
  };
}

export function createBlankWorkspace(name = 'Untitled workspace'): Workspace {
  const ts = new Date().toISOString();
  return {
    id: `ws-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name,
    settings: { ...DEFAULT_WORKSPACE_SETTINGS },
    presets: [],
    activeDraft: null,
    achievements: {},
    questions: [],
    cards: [],
    frqPrompts: [],
    questionOverrides: {},
    sessions: [],
    checkpoints: [],
    recoveryEvents: [],
    updatedAt: ts,
  };
}

// --- IndexedDB with localStorage fallback ---

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB open failed'));
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(key);
    req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet<T>(key: string, value: T): Promise<void> {
  const db = await openIdb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
  });
}

export async function loadGuestData(): Promise<{
  workspaces: Workspace[];
  activeWorkspaceId: string;
  storageEngine: 'indexeddb' | 'localstorage';
}> {
  try {
    const ws = await idbGet<Workspace[]>(WORKSPACES_KEY);
    const activeId = await idbGet<string>(ACTIVE_WS_KEY);
    if (Array.isArray(ws) && ws.length > 0) {
      return {
        workspaces: ws,
        activeWorkspaceId: ws.some((w) => w.id === activeId) ? String(activeId) : ws[0].id,
        storageEngine: 'indexeddb',
      };
    }
  } catch {
    // Fall back to localStorage below
  }

  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { workspaces?: Workspace[]; activeWorkspaceId?: string };
      if (Array.isArray(parsed.workspaces) && parsed.workspaces.length > 0) {
        return {
          workspaces: parsed.workspaces,
          activeWorkspaceId: parsed.workspaces.some((w) => w.id === parsed.activeWorkspaceId)
            ? String(parsed.activeWorkspaceId)
            : parsed.workspaces[0].id,
          storageEngine: 'localstorage',
        };
      }
    }
  } catch {
    // Ignore parse error and create starter
  }

  const blank = createBlankWorkspace('My Workspace');
  return {
    workspaces: [blank],
    activeWorkspaceId: blank.id,
    storageEngine: typeof indexedDB !== 'undefined' ? 'indexeddb' : 'localstorage',
  };
}

export async function saveGuestData(
  workspaces: Workspace[],
  activeWorkspaceId: string
): Promise<{ ok: boolean; quotaError?: boolean }> {
  try {
    await idbSet(WORKSPACES_KEY, workspaces);
    await idbSet(ACTIVE_WS_KEY, activeWorkspaceId);
    return { ok: true };
  } catch {
    try {
      localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify({ workspaces, activeWorkspaceId }));
      return { ok: true };
    } catch (err) {
      const name = (err as Error)?.name || '';
      return { ok: false, quotaError: name === 'QuotaExceededError' };
    }
  }
}

export async function clearGuestData(): Promise<void> {
  try {
    await idbSet(WORKSPACES_KEY, []);
  } catch {
    // ignore
  }
  try {
    localStorage.removeItem(LS_FALLBACK_KEY);
  } catch {
    // ignore
  }
}

// --- Signed-in Mirror & Offline Delta Retry Queue ---

const MIRROR_WS_KEY = 'signed_in_workspaces_mirror';
const CACHED_USER_KEY = 'signed_in_user_cache';
const PENDING_MUTATIONS_KEY = 'pending_sync_mutations';
const PENDING_WS_IDS_KEY = 'pending_workspace_ids';
const LAST_SYNC_SEQ_KEY = 'last_sync_seq';
const LAST_SYNCED_AT_KEY = 'last_synced_at';

export async function saveCloudMirror(workspaces: Workspace[]): Promise<void> {
  try {
    await idbSet(MIRROR_WS_KEY, workspaces);
  } catch {
    // ignore quota errors on mirror
  }
}

export async function loadCloudMirror(): Promise<Workspace[]> {
  try {
    const ws = await idbGet<Workspace[]>(MIRROR_WS_KEY);
    return Array.isArray(ws) ? ws : [];
  } catch {
    return [];
  }
}

export async function saveCachedUser(user: UserAccount | null): Promise<void> {
  try {
    await idbSet(CACHED_USER_KEY, user);
  } catch {
    // ignore
  }
}

export async function loadCachedUser(): Promise<UserAccount | null> {
  try {
    return (await idbGet<UserAccount | null>(CACHED_USER_KEY)) ?? null;
  } catch {
    return null;
  }
}

export async function loadPendingMutations(): Promise<import('./types').SyncMutation[]> {
  try {
    const list = await idbGet<import('./types').SyncMutation[]>(PENDING_MUTATIONS_KEY);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function savePendingMutations(list: import('./types').SyncMutation[]): Promise<void> {
  try {
    await idbSet(PENDING_MUTATIONS_KEY, list.slice(-500));
  } catch {
    // ignore
  }
}

export async function loadPendingWorkspaceIds(): Promise<string[]> {
  try {
    const list = await idbGet<string[]>(PENDING_WS_IDS_KEY);
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function savePendingWorkspaceIds(ids: string[]): Promise<void> {
  try {
    await idbSet(PENDING_WS_IDS_KEY, Array.from(new Set(ids)));
  } catch {
    // ignore
  }
}

export async function loadLastSyncSeq(): Promise<number> {
  try {
    return Number((await idbGet<number>(LAST_SYNC_SEQ_KEY)) || 0);
  } catch {
    return 0;
  }
}

export async function saveLastSyncSeq(seq: number): Promise<void> {
  try {
    await idbSet(LAST_SYNC_SEQ_KEY, Math.max(0, Math.floor(seq)));
  } catch {
    // ignore
  }
}

export async function loadLastSyncedAt(): Promise<string | null> {
  try {
    const val = await idbGet<string>(LAST_SYNCED_AT_KEY);
    return typeof val === 'string' && val ? val : null;
  } catch {
    return null;
  }
}

export async function saveLastSyncedAt(iso: string | null): Promise<void> {
  try {
    await idbSet(LAST_SYNCED_AT_KEY, iso);
  } catch {
    // ignore
  }
}

export async function clearCloudCache(): Promise<void> {
  await Promise.all([
    saveCloudMirror([]),
    saveCachedUser(null),
    savePendingMutations([]),
    savePendingWorkspaceIds([]),
    saveLastSyncSeq(0),
    saveLastSyncedAt(null),
  ]);
}

// --- Typed API Client (in-memory Bearer + HttpOnly SameSite=None cookie) ---

let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

async function apiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'Osmosis',
    ...(init.headers as Record<string, string> | undefined),
  };
  if (init.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (memoryToken) {
    headers['Authorization'] = `Bearer ${memoryToken}`;
  }
  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'include',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error((data as { error?: string }).error || `Request failed (${res.status})`);
    (err as Error & { status?: number }).status = res.status;
    throw err;
  }
  return data as T;
}

export const api = {
  health: () =>
    apiFetch<{
      ok: boolean;
      smtpConfigured: boolean;
      geminiConfigured: boolean;
      stripeConfigured: boolean;
      storageBackend: string;
    }>('/api/v1/health'),
  me: () => apiFetch<{ user: UserAccount | null }>('/api/v1/auth/me'),
  register: (payload: { email: string; password: string; displayName?: string }) =>
    apiFetch<{
      user: UserAccount;
      token: string;
      verificationRequired?: boolean;
      verificationCodeSent?: boolean;
      devCode?: string;
      eduVerificationRequired?: boolean;
      eduCodeSent?: boolean;
    }>('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  login: (payload: { email: string; password: string }) =>
    apiFetch<{ user: UserAccount; token: string }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logout: () => apiFetch<{ ok: boolean }>('/api/v1/auth/logout', { method: 'POST' }),
  updateProfile: (payload: { displayName?: string; themeMode?: ThemeMode; accentColor?: string }) =>
    apiFetch<{ user: UserAccount }>('/api/v1/auth/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    apiFetch<{ ok: boolean }>('/api/v1/auth/change-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  requestReset: (email: string) =>
    apiFetch<{ ok: boolean; message: string }>('/api/v1/auth/request-reset', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  confirmReset: (
    payload: { token?: string; email?: string; code?: string; newPassword: string } | string,
    maybeNewPassword?: string
  ) => {
    const body =
      typeof payload === 'string' ? { token: payload, newPassword: maybeNewPassword || '' } : payload;
    return apiFetch<{ ok: boolean }>('/api/v1/auth/confirm-reset', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  requestVerification: (email?: string) =>
    apiFetch<{
      ok: boolean;
      alreadyVerified?: boolean;
      email?: string;
      expiresInMinutes?: number;
      verificationCodeSent?: boolean;
      devCode?: string;
    }>('/api/v1/auth/request-verification', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  requestEduVerification: (eduEmail?: string) =>
    apiFetch<{ ok: boolean; alreadyVerified?: boolean; eduEmail?: string; expiresInMinutes?: number }>(
      '/api/v1/auth/request-edu-verification',
      {
        method: 'POST',
        body: JSON.stringify({ eduEmail }),
      }
    ),
  verifyCode: (code: string, email?: string) =>
    apiFetch<{
      ok: boolean;
      email?: string;
      emailVerified?: boolean;
      eduBonusGranted?: boolean;
      creditsGranted?: number;
      user?: UserAccount;
      token?: string;
    }>('/api/v1/auth/verify-code', {
      method: 'POST',
      body: JSON.stringify({ code, email }),
    }),
  verifyEduCode: (code: string, eduEmail?: string) =>
    apiFetch<{
      ok: boolean;
      alreadyVerified?: boolean;
      eduEmail?: string;
      eduBonusGranted?: boolean;
      creditsGranted?: number;
      user?: UserAccount;
    }>('/api/v1/auth/verify-edu-code', {
      method: 'POST',
      body: JSON.stringify({ code, eduEmail }),
    }),
  confirmVerification: (token: string) =>
    apiFetch<{ ok: boolean; eduBonusGranted?: boolean; creditsGranted?: number }>(
      '/api/v1/auth/confirm-verification',
      {
        method: 'POST',
        body: JSON.stringify({ token }),
      }
    ),
  bootstrapSync: () =>
    apiFetch<{ user: UserAccount; workspaces: Workspace[]; latestSeq: number }>('/api/v1/sync/bootstrap'),
  pushSync: (changes: import('./types').SyncMutation[]) =>
    apiFetch<{ ok: boolean; applied: string[]; skipped: string[]; latestSeq: number }>('/api/v1/sync/push', {
      method: 'POST',
      body: JSON.stringify({ changes }),
    }),
  pullSync: (since: number) =>
    apiFetch<{ latestSeq: number; changes: Array<import('./types').SyncMutation & { seq: number }> }>(
      `/api/v1/sync/pull?since=${encodeURIComponent(String(since))}`
    ),
  putWorkspace: (ws: Workspace) =>
    apiFetch<{ ok: boolean; updatedAt: string }>(`/api/v1/sync/workspace/${encodeURIComponent(ws.id)}`, {
      method: 'PUT',
      body: JSON.stringify(ws),
    }),
  patchWorkspaceMeta: (
    wsId: string,
    patch: {
      name?: string;
      settings?: Workspace['settings'];
      presets?: Workspace['presets'];
      updatedAt?: string;
    }
  ) =>
    apiFetch<{ ok: boolean; name: string; updatedAt: string }>(
      `/api/v1/sync/workspace/${encodeURIComponent(wsId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }
    ),
  deleteWorkspace: (wsId: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/sync/workspace/${encodeURIComponent(wsId)}`, {
      method: 'DELETE',
    }),
  mergeGuest: (strategy: 'keep_cloud' | 'upload_new' | 'smart_merge', guestWorkspaces: Workspace[]) =>
    apiFetch<{ workspaces: Workspace[] }>('/api/v1/sync/merge', {
      method: 'POST',
      body: JSON.stringify({ strategy, guestWorkspaces }),
    }),
  listShares: () => apiFetch<{ shares: ShareLinkInfo[] }>('/api/v1/shares'),
  createShare: (payload: {
    sourceWorkspaceId?: string;
    title: string;
    description: string;
    includeFigureCrops?: boolean;
    includeProgress?: boolean;
    questions: Workspace['questions'];
    cards: Workspace['cards'];
    frqPrompts?: Workspace['frqPrompts'];
    workspaceMeta?: import('./types').SharedWorkspaceMeta;
  }) =>
    apiFetch<{ share: ShareLinkInfo }>('/api/v1/shares', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  revokeShare: (token: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/shares/${encodeURIComponent(token)}`, {
      method: 'DELETE',
    }),
  getSharedSnapshot: (token: string) =>
    apiFetch<{ snapshot: SharedBankSnapshot }>(`/api/v1/shares/${encodeURIComponent(token)}`),
  submitFeedback: (payload: {
    category: BetaFeedbackCategory;
    message: string;
    email?: string;
    screenshotDataUrl?: string | null;
    context: BetaFeedbackContext;
  }) =>
    apiFetch<{ ok: boolean; feedback: BetaFeedbackItem }>('/api/v1/feedback', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listFeedback: () => apiFetch<{ items: BetaFeedbackItem[] }>('/api/v1/feedback'),
  deleteFeedback: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/feedback/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  adminListFeedback: (params?: { status?: string; category?: string; q?: string }) => {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.category) qs.set('category', params.category);
    if (params?.q) qs.set('q', params.q);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiFetch<{ items: BetaFeedbackItem[] }>(`/api/v1/admin/feedback${suffix}`);
  },
  adminUpdateFeedback: (id: string, patch: { status?: string; adminNote?: string }) =>
    apiFetch<{ ok: boolean }>(`/api/v1/admin/feedback/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  adminDeleteFeedback: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/admin/feedback/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  adminGetTelemetry: () =>
    apiFetch<import('./types').AdminTelemetryResponse>('/api/v1/admin/telemetry'),
  adminUpdateUser: (
    userId: string,
    payload: {
      displayName?: string;
      role?: import('./types').UserRole;
      status?: import('./types').UserAccountStatus;
      statusReason?: string;
      newPassword?: string;
    }
  ) =>
    apiFetch<{
      ok: boolean;
      user: UserAccount;
      statusReason: string;
      passwordReset: boolean;
    }>(`/api/v1/admin/users/${encodeURIComponent(userId)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  adminAdjustUserCredits: (
    userId: string,
    payload: { deltaCredits?: number; balanceCredits?: number; note?: string }
  ) =>
    apiFetch<{ ok: boolean; balanceCredits: number; deltaCredits: number }>(
      `/api/v1/admin/users/${encodeURIComponent(userId)}/credits`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),
  adminDeleteUser: (userId: string) =>
    apiFetch<{ ok: boolean; id: string }>(`/api/v1/admin/users/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    }),
  getBillingPacks: () =>
    apiFetch<{
      packs: import('./types').CreditPack[];
      balanceMicros: number;
      balanceCredits: number;
      trialCh1UsedAt: string | null;
      trialEligible: boolean;
      trialReason: string | null;
      trialPageCap: number;
      signupBonusCredits?: number;
      eduBonusCredits?: number;
      eduEmail?: string | null;
      eduEmailVerifiedAt?: string | null;
      smtpConfigured?: boolean;
      frqAiGradeCostCredits: number;
      mcqExplainCostCredits?: number;
      variantPackCostCredits: number;
      stripeConfigured: boolean;
    }>('/api/v1/billing/packs'),
  getBillingLedger: () =>
    apiFetch<{ entries: import('./types').CreditLedgerEntry[] }>('/api/v1/billing/ledger'),
  createCheckout: (packId: string) =>
    apiFetch<{ url: string; sessionId: string }>('/api/v1/billing/checkout', {
      method: 'POST',
      body: JSON.stringify({ packId }),
    }),
  generateVariantPack: (workspaceId: string, questionId: string) =>
    apiFetch<{ ok: boolean; variants: import('./types').QuestionVariant[] }>('/api/v1/billing/variant-pack', {
      method: 'POST',
      body: JSON.stringify({ workspaceId, questionId }),
    }),
  quotePdf: (payload: { workspaceId: string; title: string; pdfBase64: string; mcqDensity?: number }) =>
    apiFetch<import('./types').PdfQuoteResponse>('/api/v1/ingest/quote', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  quotePdfFile: (
    file: File,
    opts: {
      workspaceId: string;
      title: string;
      mcqDensity?: number;
      onProgress?: (pct: number) => void;
    }
  ): Promise<import('./types').PdfQuoteResponse> =>
    new Promise((resolve, reject) => {
      const params = new URLSearchParams({
        workspaceId: opts.workspaceId,
        title: opts.title,
        density: String(opts.mcqDensity ?? 100),
      });
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/v1/ingest/quote?${params.toString()}`, true);
      xhr.withCredentials = true;
      xhr.setRequestHeader('Content-Type', 'application/pdf');
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && opts.onProgress) {
          opts.onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
        }
      };
      xhr.onload = () => {
        try {
          const data = JSON.parse(xhr.responseText || '{}');
          if (xhr.status >= 200 && xhr.status < 300) {
            opts.onProgress?.(100);
            resolve(data as import('./types').PdfQuoteResponse);
          } else {
            reject(new Error(data?.error || `Upload failed (${xhr.status}).`));
          }
        } catch {
          reject(new Error(`Upload failed (${xhr.status}).`));
        }
      };
      xhr.onerror = () => reject(new Error('Network error while uploading PDF.'));
      xhr.send(file);
    }),
  updateDocumentToc: (
    documentId: string,
    payload: {
      entries: import('./types').ManualTocEntry[];
      pageOffset: number;
      pagesPerSheet?: 1 | 2;
      anchorPdfPage?: number | null;
      anchorPrintedPage?: number | null;
      anchorSide?: 'left' | 'right';
      mcqDensity?: number;
    }
  ) =>
    apiFetch<{
      documentId: string;
      tocSource: string;
      tocConfirmed?: boolean;
      pageOffset: number;
      pagesPerSheet?: 1 | 2;
      anchorPdfPage?: number | null;
      anchorPrintedPage?: number | null;
      anchorSide?: 'left' | 'right';
      offsetVerification?: import('./types').OffsetVerificationSummary;
      chapters: Array<{
        index: number;
        chapterId?: string;
        title: string;
        pageStart: number;
        pageEnd: number;
        printedPage?: number | null;
        included?: boolean;
      }>;
      billablePages: number;
      densityQuotes: Record<import('./types').McqDensityOption, number>;
      generationConfig?: import('./types').GenerationConfig;
      tokenPricing?: import('./types').TokenPricingParams;
      itemizedQuote?: import('./types').ItemizedQuoteBreakdown;
      estimatedMcqs: number;
      creditsRequired: number;
    }>(`/api/v1/ingest/documents/${encodeURIComponent(documentId)}/toc`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  saveDocumentConfig: (documentId: string, generationConfig: import('./types').GenerationConfig) =>
    apiFetch<{
      ok: boolean;
      documentId: string;
      generationConfig: import('./types').GenerationConfig;
      tokenPricing: import('./types').TokenPricingParams;
      itemizedQuote: import('./types').ItemizedQuoteBreakdown;
    }>(`/api/v1/ingest/documents/${encodeURIComponent(documentId)}/config`, {
      method: 'POST',
      body: JSON.stringify({ generationConfig }),
    }),
  deleteDocument: (documentId: string) =>
    apiFetch<{ ok: boolean; documentId: string }>(
      `/api/v1/ingest/documents/${encodeURIComponent(documentId)}`,
      { method: 'DELETE' }
    ),
  reoffsetDocument: (documentId: string, delta: number) =>
    apiFetch<{
      ok: boolean;
      documentId: string;
      delta: number;
      creditsCharged: number;
      chapters: Array<{ index: number; chapterId?: string; title: string; pageStart: number; pageEnd: number }>;
      citationsUpdated: number;
      citationsVerified: number;
    }>(`/api/v1/ingest/documents/${encodeURIComponent(documentId)}/reoffset`, {
      method: 'POST',
      body: JSON.stringify({ delta }),
    }),
  startIngestion: (payload: {
    documentId: string;
    mcqDensity?: number;
    generationConfig?: import('./types').GenerationConfig;
    bypassPhrase?: string;
    useTrial?: boolean;
    useFreeCredits?: boolean;
    onlyChapter1?: boolean;
  }) =>
    apiFetch<{
      ok: boolean;
      documentId: string;
      mcqDensity?: number;
      generationConfig?: import('./types').GenerationConfig;
      creditsReserved?: number;
      creditsBypassed?: boolean;
      trialGrantedPages: number;
      queuedChapters: number;
    }>('/api/v1/ingest/start', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  retryChapter: (documentId: string, jobId: string) =>
    apiFetch<{ ok: boolean; jobId: string; documentId: string; reReservedCredits: number }>(
      `/api/v1/ingest/documents/${encodeURIComponent(documentId)}/retry-chapter/${encodeURIComponent(jobId)}`,
      { method: 'POST' }
    ),
  retryFailedChapters: (documentId: string) =>
    apiFetch<{ ok: boolean; documentId?: string; retriedCount: number }>(
      `/api/v1/ingest/documents/${encodeURIComponent(documentId)}/retry-failed`,
      { method: 'POST' }
    ),
  exportDocumentProgress: async (documentId: string, fallbackName = 'textbook'): Promise<void> => {
    const res = await fetch(`/api/v1/ingest/documents/${encodeURIComponent(documentId)}/export`, {
      credentials: 'include',
      headers: memoryToken ? { Authorization: `Bearer ${memoryToken}` } : undefined,
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error((err as { error?: string }).error || 'Could not export progress.');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safe = fallbackName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'textbook';
    a.download = `${safe}-progress.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
  importDocumentStageRuns: (documentId: string, stageRuns: unknown[]) =>
    apiFetch<{ ok: boolean; documentId: string; imported: number }>(
      `/api/v1/ingest/documents/${encodeURIComponent(documentId)}/import-stage-runs`,
      { method: 'POST', body: JSON.stringify({ stageRuns }) }
    ),
  listDocuments: () =>
    apiFetch<{ documents: import('./types').SourceDocumentSummary[] }>('/api/v1/ingest/documents'),
  getCitationPage: (documentId: string, pageNum: number) =>
    apiFetch<{
      documentId: string;
      title: string;
      pdfUrl: string;
      webpUrl?: string | null;
      pageWidth?: number | null;
      pageHeight?: number | null;
      pageNum: number;
      excerpt: string;
      figures: Array<{ figureId?: string; assetId?: string; caption?: string }>;
    }>(`/api/v1/ingest/documents/${encodeURIComponent(documentId)}/citations/${pageNum}`),
  aiGradeFrq: (frqId: string, payload: { workspaceId: string; responseText: string }) =>
    apiFetch<{
      ok: boolean;
      attemptId: string;
      earnedWeight: number;
      totalWeight: number;
      claimResults: Array<{ claimId: string; met: boolean; probability: number; confidence: number }>;
      costCredits: number;
      balanceCredits?: number;
    }>(`/api/v1/frq/${encodeURIComponent(frqId)}/ai-grade`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  explainQuestion: (
    questionId: string,
    payload: { workspaceId: string; selectedIndex?: number | null; followUp?: string }
  ) =>
    apiFetch<{
      ok: boolean;
      explainId: string;
      explanation: string;
      optionNotes: string[];
      costCredits: number;
      balanceCredits: number;
    }>(`/api/v1/questions/${encodeURIComponent(questionId)}/ai-explain`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getRewardStatus: () =>
    apiFetch<import('./rewards').RewardStatus>('/api/v1/rewards/status'),
  rollReward: (payload: {
    trigger: 'perfect_run' | 'chapter_complete';
    claimKey: string;
    scorePct?: number;
    questionCount?: number;
    totalItems?: number;
  }) =>
    apiFetch<{
      alreadyClaimed: boolean;
      prize: import('./rewards').RewardPrize;
      status: import('./rewards').RewardStatus;
    }>('/api/v1/rewards/roll', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listLibrarySets: () =>
    apiFetch<{ sets: import('./rewards').SharedLibrarySetSummary[] }>('/api/v1/library'),
  claimLibrarySet: (id: string, useFreeUnlock = false) =>
    apiFetch<{
      paymentMethod: 'free' | 'free_token' | 'credits';
      snapshot: import('./types').SharedBankSnapshot;
      rewardStatus: import('./rewards').RewardStatus | null;
    }>(`/api/v1/library/${encodeURIComponent(id)}/claim`, {
      method: 'POST',
      body: JSON.stringify({ useFreeUnlock }),
    }),
  publishLibrarySet: (payload: {
    title: string;
    description: string;
    subject: string;
    creditPrice: number;
    questions: unknown[];
    cards: unknown[];
    frqPrompts: unknown[];
    settings?: unknown;
    topicMeta?: unknown;
  }) =>
    apiFetch<{ set: import('./rewards').SharedLibrarySetSummary }>('/api/v1/library', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteLibrarySet: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/v1/library/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
};

