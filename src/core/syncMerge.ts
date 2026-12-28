import type {
  Checkpoint,
  ConceptMasteryRecord,
  FrqAttempt,
  FrqPrompt,
  KeyPointCard,
  Question,
  QuestionOverride,
  QuestionProgress,
  RecoveryEvent,
  StudySession,
  SyncMutation,
  TopicMetaEntry,
  Workspace,
} from './types';

function tsMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

function maxIso(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return tsMs(a) >= tsMs(b) ? a : b;
}

function mergeQuestionProgress(local: QuestionProgress, remote: QuestionProgress, localNewer: boolean): QuestionProgress {
  const winner = localNewer ? local : remote;
  const loser = localNewer ? remote : local;
  return {
    ...winner,
    reps: Math.max(local.reps || 0, remote.reps || 0),
    lapses: Math.max(local.lapses || 0, remote.lapses || 0),
    seen: Math.max(local.seen || 0, remote.seen || 0),
    correctCount: Math.max(local.correctCount || 0, remote.correctCount || 0),
    attemptCount: Math.max(local.attemptCount || 0, remote.attemptCount || 0),
    highConfMisses: Math.max(local.highConfMisses || 0, remote.highConfMisses || 0),
    totalActiveSeconds: Math.max(local.totalActiveSeconds || 0, remote.totalActiveSeconds || 0),
    firstSeenAt:
      local.firstSeenAt && remote.firstSeenAt
        ? tsMs(local.firstSeenAt) <= tsMs(remote.firstSeenAt)
          ? local.firstSeenAt
          : remote.firstSeenAt
        : local.firstSeenAt || remote.firstSeenAt || null,
    firstMasteredAt:
      local.firstMasteredAt && remote.firstMasteredAt
        ? tsMs(local.firstMasteredAt) <= tsMs(remote.firstMasteredAt)
          ? local.firstMasteredAt
          : remote.firstMasteredAt
        : local.firstMasteredAt || remote.firstMasteredAt || null,
    lastReviewedAt: maxIso(local.lastReviewedAt, remote.lastReviewedAt),
    leechAcknowledged: Boolean(local.leechAcknowledged || remote.leechAcknowledged) && winner.leechFlag === loser.leechFlag ? true : winner.leechAcknowledged,
  };
}

function mergeQuestion(local: Question, remote: Question): Question {
  const localNewer = tsMs(local.updatedAt) >= tsMs(remote.updatedAt);
  const winner = localNewer ? local : remote;
  return {
    ...winner,
    progress: mergeQuestionProgress(local.progress, remote.progress, localNewer),
    updatedAt: maxIso(local.updatedAt, remote.updatedAt) || winner.updatedAt,
  };
}

function mergeCard(local: KeyPointCard, remote: KeyPointCard): KeyPointCard {
  const localNewer = tsMs(local.updatedAt) >= tsMs(remote.updatedAt);
  const winner = localNewer ? local : remote;
  return {
    ...winner,
    reviewedAt: maxIso(local.reviewedAt, remote.reviewedAt),
    updatedAt: maxIso(local.updatedAt, remote.updatedAt) || winner.updatedAt,
  };
}

function mergeConcept(local: ConceptMasteryRecord, remote: ConceptMasteryRecord): ConceptMasteryRecord {
  const localNewer = tsMs(local.updatedAt) >= tsMs(remote.updatedAt);
  const winner = localNewer ? local : remote;
  return {
    ...winner,
    reps: Math.max(local.reps || 0, remote.reps || 0),
    lapses: Math.max(local.lapses || 0, remote.lapses || 0),
    highConfMisses: Math.max(local.highConfMisses || 0, remote.highConfMisses || 0),
    lastReviewedAt: maxIso(local.lastReviewedAt, remote.lastReviewedAt),
    dueAt: winner.dueAt || (localNewer ? remote.dueAt : local.dueAt) || null,
    updatedAt: maxIso(local.updatedAt, remote.updatedAt) || winner.updatedAt,
  };
}

function mergeFrqPrompt(local: FrqPrompt, remote: FrqPrompt): FrqPrompt {
  const localNewer = tsMs(local.updatedAt) >= tsMs(remote.updatedAt);
  const winner = localNewer ? local : remote;
  const attemptMap = new Map<string, FrqAttempt>();
  for (const a of [...(local.attempts || []), ...(remote.attempts || [])]) {
    if (a?.id && !attemptMap.has(a.id)) attemptMap.set(a.id, a);
  }
  const attempts = Array.from(attemptMap.values()).sort((a, b) => tsMs(a.createdAt) - tsMs(b.createdAt));
  return {
    ...winner,
    attempts,
    updatedAt: maxIso(local.updatedAt, remote.updatedAt) || winner.updatedAt,
  };
}

function unionById<T extends { id: string }>(
  localList: T[],
  remoteList: T[],
  sortKey?: (item: T) => number
): T[] {
  const map = new Map<string, T>();
  for (const item of localList) {
    if (item?.id) map.set(item.id, item);
  }
  for (const item of remoteList) {
    if (item?.id && !map.has(item.id)) map.set(item.id, item);
  }
  const out = Array.from(map.values());
  if (sortKey) out.sort((a, b) => sortKey(a) - sortKey(b));
  return out;
}

function mergeLwwRecord<T extends { updatedAt: string }>(
  local: Record<string, T> | undefined,
  remote: Record<string, T> | undefined
): Record<string, T> {
  const out: Record<string, T> = { ...(local || {}) };
  for (const [k, rv] of Object.entries(remote || {})) {
    const lv = out[k];
    if (!lv || tsMs(rv.updatedAt) > tsMs(lv.updatedAt)) {
      out[k] = rv;
    }
  }
  return out;
}

export interface MergeResult {
  workspace: Workspace;
  conflictsResolved: number;
}

/**
 * Conflict-free LWW + monotonic counter merge for two snapshots of the same workspace
 * (e.g., across browser tabs or after an offline session reconnects).
 */
export function mergeWorkspacesLWW(
  local: Workspace,
  remote: Workspace,
  opts?: { preserveLocalDraft?: boolean }
): MergeResult {
  let conflictsResolved = 0;
  const localNewer = tsMs(local.updatedAt) >= tsMs(remote.updatedAt);

  // Questions
  const qMap = new Map<string, Question>();
  for (const q of local.questions) qMap.set(q.id, q);
  for (const rq of remote.questions) {
    const lq = qMap.get(rq.id);
    if (!lq) {
      qMap.set(rq.id, rq);
    } else {
      if (lq.updatedAt !== rq.updatedAt) conflictsResolved++;
      qMap.set(rq.id, mergeQuestion(lq, rq));
    }
  }

  // Key-point cards
  const cMap = new Map<string, KeyPointCard>();
  for (const c of local.cards) cMap.set(c.id, c);
  for (const rc of remote.cards) {
    const lc = cMap.get(rc.id);
    if (!lc) {
      cMap.set(rc.id, rc);
    } else {
      if (lc.updatedAt !== rc.updatedAt) conflictsResolved++;
      cMap.set(rc.id, mergeCard(lc, rc));
    }
  }

  // Concept mastery
  const conceptMastery: Record<string, ConceptMasteryRecord> = { ...(local.conceptMastery || {}) };
  for (const [id, rc] of Object.entries(remote.conceptMastery || {})) {
    const lc = conceptMastery[id];
    if (!lc) {
      conceptMastery[id] = rc;
    } else {
      if (lc.updatedAt !== rc.updatedAt) conflictsResolved++;
      conceptMastery[id] = mergeConcept(lc, rc);
    }
  }

  // FRQ prompts
  const frqMap = new Map<string, FrqPrompt>();
  for (const f of local.frqPrompts || []) frqMap.set(f.id, f);
  for (const rf of remote.frqPrompts || []) {
    const lf = frqMap.get(rf.id);
    if (!lf) {
      frqMap.set(rf.id, rf);
    } else {
      if (lf.updatedAt !== rf.updatedAt) conflictsResolved++;
      frqMap.set(rf.id, mergeFrqPrompt(lf, rf));
    }
  }

  // Append-only logs (union by id)
  const sessions = unionById<StudySession>(
    local.sessions || [],
    remote.sessions || [],
    (s) => tsMs(s.completedAt)
  );
  const checkpoints = unionById<Checkpoint>(
    local.checkpoints || [],
    remote.checkpoints || [],
    (c) => tsMs(c.createdAt)
  ).slice(-120);
  const recoveryEvents = unionById<RecoveryEvent>(
    local.recoveryEvents || [],
    remote.recoveryEvents || [],
    (r) => tsMs(r.createdAt)
  );

  // LWW metadata records
  const topicMeta = mergeLwwRecord<TopicMetaEntry>(local.topicMeta, remote.topicMeta);
  const questionOverrides = mergeLwwRecord<QuestionOverride>(
    local.questionOverrides,
    remote.questionOverrides
  );

  // Achievements: earliest unlock timestamp wins
  const achievements: Record<string, string> = { ...(local.achievements || {}) };
  for (const [k, v] of Object.entries(remote.achievements || {})) {
    if (!achievements[k] || tsMs(v) < tsMs(achievements[k])) {
      achievements[k] = v;
    }
  }

  // Active draft: avoid hijacking a user actively inside Study view in the current tab
  const activeDraft = opts?.preserveLocalDraft
    ? local.activeDraft
    : localNewer
    ? local.activeDraft ?? remote.activeDraft
    : remote.activeDraft ?? local.activeDraft;

  const base = localNewer ? local : remote;
  const workspace: Workspace = {
    ...base,
    id: local.id,
    name: base.name,
    settings: base.settings,
    presets: unionById(local.presets || [], remote.presets || []),
    activeDraft,
    achievements,
    questions: Array.from(qMap.values()),
    cards: Array.from(cMap.values()),
    sessions,
    checkpoints,
    recoveryEvents,
    conceptMastery,
    topicMeta,
    questionOverrides,
    frqPrompts: Array.from(frqMap.values()),
    updatedAt: maxIso(local.updatedAt, remote.updatedAt) || new Date().toISOString(),
  };

  return { workspace, conflictsResolved };
}

export function mergeWorkspaceLists(
  localList: Workspace[],
  remoteList: Workspace[],
  opts?: { activeWorkspaceId?: string; preserveActiveDraft?: boolean }
): { workspaces: Workspace[]; conflictsResolved: number } {
  const byId = new Map<string, Workspace>();
  for (const ws of localList) byId.set(ws.id, ws);
  let conflictsResolved = 0;

  for (const rws of remoteList) {
    const lws = byId.get(rws.id);
    if (!lws) {
      byId.set(rws.id, rws);
    } else {
      const merged = mergeWorkspacesLWW(lws, rws, {
        preserveLocalDraft: Boolean(opts?.preserveActiveDraft && lws.id === opts.activeWorkspaceId),
      });
      byId.set(rws.id, merged.workspace);
      conflictsResolved += merged.conflictsResolved;
    }
  }

  return { workspaces: Array.from(byId.values()), conflictsResolved };
}

/**
 * Applies pulled changelog deltas from GET /api/v1/sync/pull to local workspaces
 * using the same LWW + monotonic counter rules as the server.
 */
export function applyRemoteDeltas(
  workspaces: Workspace[],
  deltas: Array<SyncMutation & { seq?: number }>
): { workspaces: Workspace[]; appliedCount: number; conflictsResolved: number } {
  if (!deltas.length) {
    return { workspaces, appliedCount: 0, conflictsResolved: 0 };
  }

  let appliedCount = 0;
  let conflictsResolved = 0;
  const next = workspaces.map((ws) => ({ ...ws }));
  const indexById = new Map(next.map((w, i) => [w.id, i]));

  for (const delta of deltas) {
    const idx = indexById.get(delta.workspaceId);
    if (idx === undefined) continue;
    const ws = next[idx];
    const payload = delta.payload as Record<string, unknown> | undefined;

    if (delta.entityType === 'concept' && delta.op === 'upsert' && payload) {
      const incoming = { ...(payload as unknown as ConceptMasteryRecord), conceptId: delta.entityId, updatedAt: delta.updatedAt };
      const existing = ws.conceptMastery?.[delta.entityId];
      if (existing) conflictsResolved++;
      ws.conceptMastery = {
        ...(ws.conceptMastery || {}),
        [delta.entityId]: existing ? mergeConcept(existing, incoming) : incoming,
      };
      appliedCount++;
    } else if (delta.entityType === 'question') {
      if (delta.op === 'delete') {
        const before = ws.questions.length;
        ws.questions = ws.questions.filter((q) => q.id !== delta.entityId);
        if (ws.questions.length !== before) appliedCount++;
      } else if (payload) {
        const incoming = { ...(payload as unknown as Question), id: delta.entityId, updatedAt: delta.updatedAt };
        const qIdx = ws.questions.findIndex((q) => q.id === delta.entityId);
        if (qIdx >= 0) {
          conflictsResolved++;
          ws.questions = ws.questions.map((q, i) => (i === qIdx ? mergeQuestion(q, incoming) : q));
        } else {
          ws.questions = [...ws.questions, incoming];
        }
        appliedCount++;
      }
    } else if (delta.entityType === 'card') {
      if (delta.op === 'delete') {
        const before = ws.cards.length;
        ws.cards = ws.cards.filter((c) => c.id !== delta.entityId);
        if (ws.cards.length !== before) appliedCount++;
      } else if (payload) {
        const incoming = { ...(payload as unknown as KeyPointCard), id: delta.entityId, updatedAt: delta.updatedAt };
        const cIdx = ws.cards.findIndex((c) => c.id === delta.entityId);
        if (cIdx >= 0) {
          conflictsResolved++;
          ws.cards = ws.cards.map((c, i) => (i === cIdx ? mergeCard(c, incoming) : c));
        } else {
          ws.cards = [...ws.cards, incoming];
        }
        appliedCount++;
      }
    } else if (delta.entityType === 'topic_meta') {
      const meta = { ...(ws.topicMeta || {}) };
      if (delta.op === 'delete') {
        if (meta[delta.entityId]) {
          delete meta[delta.entityId];
          ws.topicMeta = meta;
          appliedCount++;
        }
      } else if (payload) {
        const existing = meta[delta.entityId];
        if (!existing || tsMs(delta.updatedAt) >= tsMs(existing.updatedAt)) {
          if (existing) conflictsResolved++;
          meta[delta.entityId] = {
            ...(payload as unknown as TopicMetaEntry),
            scopeKey: delta.entityId,
            updatedAt: delta.updatedAt,
          };
          ws.topicMeta = meta;
          appliedCount++;
        }
      }
    } else if (delta.entityType === 'override') {
      const overrides = { ...(ws.questionOverrides || {}) };
      if (delta.op === 'delete') {
        if (overrides[delta.entityId]) {
          delete overrides[delta.entityId];
          ws.questionOverrides = overrides;
          appliedCount++;
        }
      } else if (payload) {
        const existing = overrides[delta.entityId];
        if (!existing || tsMs(delta.updatedAt) >= tsMs(existing.updatedAt)) {
          if (existing) conflictsResolved++;
          overrides[delta.entityId] = {
            ...(payload as unknown as QuestionOverride),
            updatedAt: delta.updatedAt,
          };
          ws.questionOverrides = overrides;
          appliedCount++;
        }
      }
    } else if (delta.entityType === 'frq') {
      const list = ws.frqPrompts || [];
      if (delta.op === 'delete') {
        ws.frqPrompts = list.filter((p) => p.id !== delta.entityId);
        appliedCount++;
      } else if (payload) {
        const incoming = { ...(payload as unknown as FrqPrompt), id: delta.entityId, updatedAt: delta.updatedAt };
        const existing = list.find((p) => p.id === delta.entityId);
        if (existing) {
          conflictsResolved++;
          ws.frqPrompts = list.map((p) => (p.id === delta.entityId ? mergeFrqPrompt(p, incoming) : p));
        } else {
          ws.frqPrompts = [incoming, ...list];
        }
        appliedCount++;
      }
    } else if (delta.entityType === 'session' && delta.op === 'upsert' && payload) {
      const incoming = payload as unknown as StudySession;
      if (incoming.id && !ws.sessions.some((s) => s.id === incoming.id)) {
        ws.sessions = [...ws.sessions, incoming].sort((a, b) => tsMs(a.completedAt) - tsMs(b.completedAt));
        appliedCount++;
      }
    }
  }

  return { workspaces: next, appliedCount, conflictsResolved };
}
