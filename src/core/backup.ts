import type { FrqPrompt, KeyPointCard, Question, Workspace } from './types';
import { createInitialProgress } from './seed';
import { createStarterWorkspace } from './storage';

export interface WorkspaceBackupPayload {
  schemaVersion: number;
  exportedAt: string;
  includeProgress: boolean;
  workspace: Workspace;
}

export interface ParsedWorkspaceBackup {
  workspace: Workspace;
  hasProgress: boolean;
  questionCount: number;
  frqCount: number;
  cardCount: number;
  chapterCount: number;
}

function stripPrivateCitation<T extends { citation?: Record<string, unknown> | null }>(item: T): T {
  if (!item.citation || typeof item.citation !== 'object') return item;
  const { documentId: _docId, ...safeCit } = item.citation as Record<string, unknown>;
  return { ...item, citation: safeCit };
}

export function workspaceHasProgress(ws: Partial<Workspace>): boolean {
  if (Array.isArray(ws.sessions) && ws.sessions.length > 0) return true;
  if (Array.isArray(ws.checkpoints) && ws.checkpoints.length > 0) return true;
  if (
    Array.isArray(ws.questions) &&
    ws.questions.some(
      (q) =>
        q &&
        typeof q.progress === 'object' &&
        q.progress !== null &&
        ((q.progress.seen || 0) > 0 || (q.progress.attemptCount || 0) > 0 || Boolean(q.progress.lastReviewedAt))
    )
  ) {
    return true;
  }
  if (Array.isArray(ws.cards) && ws.cards.some((c) => Boolean(c?.reviewedAt))) return true;
  if (Array.isArray(ws.frqPrompts) && ws.frqPrompts.some((f) => Array.isArray(f?.attempts) && f.attempts.length > 0)) {
    return true;
  }
  if (ws.conceptMastery && typeof ws.conceptMastery === 'object' && Object.keys(ws.conceptMastery).length > 0) {
    return true;
  }
  return false;
}

export function buildWorkspaceBackup(
  ws: Workspace,
  includeProgress: boolean
): WorkspaceBackupPayload {
  const now = new Date().toISOString();
  const cleanQuestions: Question[] = (ws.questions || []).map((q) => {
    const base = stripPrivateCitation(q as unknown as Question & { citation?: Record<string, unknown> | null }) as unknown as Question;
    return {
      ...base,
      progress: includeProgress ? { ...q.progress } : createInitialProgress(),
    };
  });
  const cleanCards: KeyPointCard[] = (ws.cards || []).map((c) => ({
    ...c,
    reviewedAt: includeProgress ? c.reviewedAt ?? null : null,
  }));
  const cleanFrqs: FrqPrompt[] = (ws.frqPrompts || []).map((f) => {
    const base = stripPrivateCitation(f as unknown as FrqPrompt & { citation?: Record<string, unknown> | null }) as unknown as FrqPrompt;
    return {
      ...base,
      attempts: includeProgress ? [...(f.attempts || [])] : [],
    };
  });

  const cleanWorkspace: Workspace = {
    ...ws,
    questions: cleanQuestions,
    cards: cleanCards,
    frqPrompts: cleanFrqs,
    sessions: includeProgress ? [...(ws.sessions || [])] : [],
    activeDraft: null,
    checkpoints: includeProgress ? [...(ws.checkpoints || [])] : [],
    presets: Array.isArray(ws.presets) ? [...ws.presets] : [],
    recoveryEvents: includeProgress ? [...(ws.recoveryEvents || [])] : [],
    achievements: includeProgress ? { ...(ws.achievements || {}) } : {},
    conceptMastery: includeProgress ? { ...(ws.conceptMastery || {}) } : {},
    questionOverrides: includeProgress ? { ...(ws.questionOverrides || {}) } : {},
    updatedAt: now,
  };

  return {
    schemaVersion: 2,
    exportedAt: now,
    includeProgress,
    workspace: cleanWorkspace,
  };
}

export function downloadWorkspaceBackup(ws: Workspace, includeProgress: boolean): void {
  const payload = buildWorkspaceBackup(ws, includeProgress);
  const slug = (ws.name || 'workspace')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'workspace';
  const suffix = includeProgress ? 'backup' : 'clean';
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `osmosis-${slug}-${suffix}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function parseWorkspaceBackupFile(rawText: string): {
  parsed?: ParsedWorkspaceBackup;
  error?: string;
} {
  let json: unknown;
  try {
    json = JSON.parse(rawText);
  } catch {
    return { error: 'This file is not valid JSON.' };
  }
  if (!json || typeof json !== 'object') {
    return { error: 'Backup file does not match Osmosis workspace format.' };
  }
  const obj = json as Record<string, unknown>;
  const candidate = (obj.workspace && typeof obj.workspace === 'object'
    ? obj.workspace
    : obj) as Partial<Workspace>;

  if (!Array.isArray(candidate.questions) && !Array.isArray(candidate.cards) && !Array.isArray(candidate.frqPrompts)) {
    return { error: 'Backup file must contain workspace questions, cards, or free-response prompts.' };
  }

  const starter = createStarterWorkspace(
    typeof candidate.name === 'string' && candidate.name.trim()
      ? candidate.name.trim()
      : typeof (obj.workspaceName) === 'string' && obj.workspaceName.trim()
      ? obj.workspaceName.trim()
      : 'Imported Workspace'
  );

  const questions = Array.isArray(candidate.questions) ? candidate.questions : [];
  const cards = Array.isArray(candidate.cards) ? candidate.cards : [];
  const frqPrompts = Array.isArray(candidate.frqPrompts) ? candidate.frqPrompts : [];

  const workspace: Workspace = {
    ...starter,
    ...candidate,
    id: starter.id,
    name: starter.name,
    questions: questions.map((q) => ({
      ...q,
      progress: q && typeof q.progress === 'object' && q.progress ? q.progress : createInitialProgress(),
    })),
    cards: cards.map((c) => ({
      ...c,
      reviewedAt: c?.reviewedAt ?? null,
    })),
    frqPrompts: frqPrompts.map((f) => ({
      ...f,
      attempts: Array.isArray(f?.attempts) ? f.attempts : [],
    })),
    presets: Array.isArray(candidate.presets) ? candidate.presets : [],
    sessions: Array.isArray(candidate.sessions) ? candidate.sessions : [],
    checkpoints: Array.isArray(candidate.checkpoints) ? candidate.checkpoints : [],
    recoveryEvents: Array.isArray(candidate.recoveryEvents) ? candidate.recoveryEvents : [],
    achievements:
      candidate.achievements && typeof candidate.achievements === 'object' && !Array.isArray(candidate.achievements)
        ? candidate.achievements
        : {},
    conceptMastery:
      candidate.conceptMastery && typeof candidate.conceptMastery === 'object' && !Array.isArray(candidate.conceptMastery)
        ? candidate.conceptMastery
        : {},
    topicMeta: candidate.topicMeta && typeof candidate.topicMeta === 'object' ? candidate.topicMeta : {},
    questionOverrides:
      candidate.questionOverrides && typeof candidate.questionOverrides === 'object'
        ? candidate.questionOverrides
        : {},
    settings: {
      ...starter.settings,
      ...(candidate.settings && typeof candidate.settings === 'object' ? candidate.settings : {}),
    },
    activeDraft: null,
    updatedAt: new Date().toISOString(),
  };

  const normalizedFrqs = workspace.frqPrompts || [];
  const chapters = new Set<string>();
  for (const q of workspace.questions) if (q?.chapter) chapters.add(q.chapter);
  for (const f of normalizedFrqs) if (f?.chapter) chapters.add(f.chapter);
  for (const c of workspace.cards) if (c?.chapter) chapters.add(c.chapter);

  return {
    parsed: {
      workspace,
      hasProgress: workspaceHasProgress(workspace),
      questionCount: workspace.questions.length,
      frqCount: normalizedFrqs.length,
      cardCount: workspace.cards.length,
      chapterCount: chapters.size,
    },
  };
}
