import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createStarterWorkspace } from '../src/core/storage';
import { applyRemoteDeltas, mergeWorkspacesLWW } from '../src/core/syncMerge';
import type { SyncMutation, Workspace } from '../src/core/types';

describe('Offline Sync & Conflict Resolution (mergeWorkspacesLWW & applyRemoteDeltas)', () => {
  it('merges concurrent question reviews without regressing monotonic counters', () => {
    const base = createStarterWorkspace('Bio Sync');
    const q0 = base.questions[0];

    const tabA: Workspace = {
      ...base,
      updatedAt: '2026-05-01T10:05:00.000Z',
      questions: [
        {
          ...q0,
          question: 'Updated stem from Tab A',
          updatedAt: '2026-05-01T10:05:00.000Z',
          progress: {
            ...q0.progress,
            reps: 3,
            lapses: 1,
            seen: 4,
            correctCount: 3,
            attemptCount: 4,
            lastReviewedAt: '2026-05-01T10:05:00.000Z',
          },
        },
        ...base.questions.slice(1),
      ],
    };

    const tabB: Workspace = {
      ...base,
      updatedAt: '2026-05-01T10:04:00.000Z',
      questions: [
        {
          ...q0,
          question: 'Older stem from Tab B',
          updatedAt: '2026-05-01T10:04:00.000Z',
          progress: {
            ...q0.progress,
            reps: 2,
            lapses: 3,
            seen: 5,
            correctCount: 2,
            attemptCount: 5,
            lastReviewedAt: '2026-05-01T10:04:00.000Z',
          },
        },
        ...base.questions.slice(1),
      ],
    };

    const { workspace, conflictsResolved } = mergeWorkspacesLWW(tabB, tabA);
    const mergedQ = workspace.questions.find((q) => q.id === q0.id)!;
    assert.ok(conflictsResolved >= 1);
    assert.equal(mergedQ.question, 'Updated stem from Tab A');
    assert.equal(mergedQ.progress.reps, 3);
    assert.equal(mergedQ.progress.lapses, 3);
    assert.equal(mergedQ.progress.seen, 5);
    assert.equal(mergedQ.progress.correctCount, 3);
    assert.equal(mergedQ.progress.attemptCount, 5);
  });

  it('unions study sessions and FRQ attempts by id and preserves local activeDraft when requested', () => {
    const base = createStarterWorkspace('Multi-tab');
    const localDraft = {
      id: 'draft-local',
      mode: 'targeted' as const,
      label: 'Active local run',
      scope: { chapters: [], topic: '' },
      presetUsed: 'standard' as const,
      timed: false,
      timeboxed: false,
      timeLimitMs: 0,
      remainingMs: 0,
      startedAt: '2026-05-01T10:00:00.000Z',
      cursor: 1,
      items: [],
      results: [],
      activeDurationMs: 12000,
    };

    const local: Workspace = {
      ...base,
      activeDraft: localDraft,
      updatedAt: '2026-05-01T10:01:00.000Z',
      sessions: [
        {
          id: 'sess-1',
          completedAt: '2026-05-01T09:00:00.000Z',
          localDateKey: '2026-05-01',
          mode: 'Targeted',
          scope: { chapters: [], topic: '' },
          presetUsed: 'standard',
          totalCount: 5,
          correctCount: 4,
          activeDurationMs: 30000,
          confidenceSummary: {},
        },
      ],
      frqPrompts: [
        {
          id: 'frq-1',
          conceptId: 'ch1:mito',
          chapter: 'Ch 1',
          topic: 'Mito',
          prompt: 'Describe ATP synthesis.',
          rubricClaims: [],
          sampleAnswer: 'Proton gradient.',
          updatedAt: '2026-05-01T10:00:00.000Z',
          attempts: [
            {
              id: 'att-1',
              createdAt: '2026-05-01T09:30:00.000Z',
              responseText: 'Local attempt',
              mode: 'self',
              earnedWeight: 1,
              totalWeight: 1,
              claimResults: [],
            },
          ],
        },
      ],
    };

    const remote: Workspace = {
      ...base,
      activeDraft: null,
      updatedAt: '2026-05-01T10:05:00.000Z',
      sessions: [
        local.sessions[0],
        {
          id: 'sess-2',
          completedAt: '2026-05-01T10:05:00.000Z',
          localDateKey: '2026-05-01',
          mode: 'Comprehensive',
          scope: { chapters: [], topic: '' },
          presetUsed: 'strict',
          totalCount: 10,
          correctCount: 8,
          activeDurationMs: 60000,
          confidenceSummary: {},
        },
      ],
      frqPrompts: [
        {
          ...local.frqPrompts![0],
          updatedAt: '2026-05-01T10:05:00.000Z',
          attempts: [
            {
              id: 'att-2',
              createdAt: '2026-05-01T10:04:00.000Z',
              responseText: 'Remote attempt',
              mode: 'self',
              earnedWeight: 1,
              totalWeight: 2,
              claimResults: [],
            },
          ],
        },
      ],
    };

    const { workspace } = mergeWorkspacesLWW(local, remote, { preserveLocalDraft: true });
    assert.equal(workspace.sessions.length, 2);
    assert.equal(workspace.activeDraft?.id, 'draft-local');
    assert.equal(workspace.frqPrompts?.[0].attempts.length, 2);
  });

  it('applies remote deltas for card, topic_meta, override, session, and question deletes', () => {
    const base = createStarterWorkspace('Delta WS');
    const card0 = base.cards[0];
    const q0 = base.questions[0];

    const deltas: SyncMutation[] = [
      {
        mutationId: 'm1',
        workspaceId: base.id,
        entityType: 'card',
        entityId: card0.id,
        op: 'upsert',
        updatedAt: '2099-01-01T00:00:00.000Z',
        payload: { ...card0, point: 'Remote card update', reviewedAt: '2099-01-01T00:00:00.000Z' },
      },
      {
        mutationId: 'm2',
        workspaceId: base.id,
        entityType: 'topic_meta',
        entityId: 'Cell biology',
        op: 'upsert',
        updatedAt: '2099-01-01T00:00:00.000Z',
        payload: { scopeLevel: 'chapter', importance: 'core' },
      },
      {
        mutationId: 'm3',
        workspaceId: base.id,
        entityType: 'session',
        entityId: 'sess-remote',
        op: 'upsert',
        updatedAt: '2099-01-01T00:00:00.000Z',
        payload: {
          id: 'sess-remote',
          completedAt: '2099-01-01T00:00:00.000Z',
          localDateKey: '2099-01-01',
          mode: 'Remote',
          scope: { chapters: [], topic: '' },
          presetUsed: 'standard',
          totalCount: 3,
          correctCount: 3,
          activeDurationMs: 15000,
          confidenceSummary: {},
        },
      },
      {
        mutationId: 'm4',
        workspaceId: base.id,
        entityType: 'question',
        entityId: q0.id,
        op: 'delete',
        updatedAt: '2099-01-01T00:00:00.000Z',
      },
    ];

    const res = applyRemoteDeltas([base], deltas);
    assert.equal(res.appliedCount, 4);
    assert.equal(res.workspaces[0].cards[0].point, 'Remote card update');
    assert.equal(res.workspaces[0].topicMeta?.['Cell biology']?.importance, 'core');
    assert.equal(res.workspaces[0].sessions.length, 1);
    assert.equal(res.workspaces[0].questions.some((q) => q.id === q0.id), false);
  });
});
