import React, { useMemo, useRef, useState } from 'react';
import {
  Camera,
  Download,
  Maximize2,
  Minimize2,
  Play,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  buildCheckpoint,
  computeRetrievability,
  computeTopicStats,
  deriveConceptMasteryMap,
  formatDuration,
  getEffectiveStage,
  getQuestionConceptId,
  getScopeImportance,
  getStageLabel,
  resolveEffectiveConfig,
  topicCompositeKey,
} from '../core/engine';
import type { ConceptMasteryRecord, MasteryStage, Question, ScopeImportance } from '../core/types';
import { useOsmosis } from '../context/OsmosisContext';
import { useToast } from './ui/ToastProvider';
import { Portal, Z_FULLMAP } from './ui/Portal';

const STAGE_COLOR: Record<MasteryStage, string> = {
  mastered: 'var(--state-mastered)',
  consolidating: 'var(--state-consolidating)',
  learning: 'var(--state-learning)',
  due: 'var(--state-due)',
  unseen: 'var(--state-unseen)',
};

interface ConceptMapNode {
  conceptId: string;
  chapter: string;
  topic: string;
  importance: ScopeImportance;
  questions: Question[];
  frqCount: number;
  cardCount: number;
  record: ConceptMasteryRecord;
  stage: MasteryStage;
  r: number;
  warning: boolean;
  x: number;
  y: number;
  radius: number;
}

interface ClusterInfo {
  chapter: string;
  cx: number;
  cy: number;
  outerR: number;
  count: number;
  mastered: number;
}

function deterministicAngle(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

export function KnowledgeMapView() {
  const { activeWorkspace, mutateActiveWorkspace, startRun, openCardsForTopic } = useOsmosis();
  const { pushToast } = useToast();

  const [fullscreen, setFullscreen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [selectedNode, setSelectedNode] = useState<ConceptMapNode | null>(null);
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const config = useMemo(
    () => resolveEffectiveConfig(activeWorkspace.settings),
    [activeWorkspace.settings]
  );

  const topicRows = useMemo(() => computeTopicStats(activeWorkspace), [activeWorkspace]);
  const conceptMap = useMemo(() => deriveConceptMasteryMap(activeWorkspace), [activeWorkspace]);

  // Concept-level constellation layout capped at 150 nodes for visual clarity on 1,000+ Q banks
  const { nodes, clusters } = useMemo(() => {
    const byConcept = new Map<string, { chapter: string; topic: string; qs: Question[] }>();
    for (const q of activeWorkspace.questions) {
      const cid = getQuestionConceptId(q);
      if (!byConcept.has(cid)) {
        byConcept.set(cid, {
          chapter: q.chapter || 'Unsorted',
          topic: q.topic || 'General',
          qs: [],
        });
      }
      byConcept.get(cid)!.qs.push(q);
    }

    const byChapter = new Map<string, Array<{ cid: string; topic: string; qs: Question[] }>>();
    for (const [cid, entry] of Array.from(byConcept.entries()).slice(0, 150)) {
      if (!byChapter.has(entry.chapter)) byChapter.set(entry.chapter, []);
      byChapter.get(entry.chapter)!.push({ cid, topic: entry.topic, qs: entry.qs });
    }

    const chapterEntries = Array.from(byChapter.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    const chCount = Math.max(1, chapterEntries.length);
    const ringRadius = chCount === 1 ? 0 : chCount === 2 ? 185 : Math.min(270, 140 + chCount * 22);

    const outNodes: ConceptMapNode[] = [];
    const outClusters: ClusterInfo[] = [];

    chapterEntries.forEach(([chapter, concepts], ci) => {
      const baseAngle = (ci / chCount) * Math.PI * 2 - Math.PI / 2;
      const cx = 420 + Math.cos(baseAngle) * ringRadius;
      const cy = 280 + Math.sin(baseAngle) * ringRadius;
      const outerR = Math.max(66, Math.min(134, 48 + Math.sqrt(concepts.length) * 28));
      let mastered = 0;

      concepts.forEach(({ cid, topic, qs }, qi) => {
        const record = conceptMap[cid];
        const avgR = qs.length
          ? qs.reduce((n, q) => n + computeRetrievability(q.progress), 0) / qs.length
          : 0;
        const stages = qs.map((q) => getEffectiveStage(q.progress, config));
        const stage: MasteryStage = stages.every((s) => s === 'mastered')
          ? 'mastered'
          : stages.includes('due')
          ? 'due'
          : stages.includes('learning')
          ? 'learning'
          : stages.includes('consolidating')
          ? 'consolidating'
          : 'unseen';
        if (stage === 'mastered') mastered += 1;

        const importance = getScopeImportance(activeWorkspace.topicMeta, chapter, topic);
        const frqCount = (activeWorkspace.frqPrompts || []).filter((f) => f.conceptId === cid).length;
        const cardCount = activeWorkspace.cards.filter(
          (c) => topicCompositeKey(c.chapter, c.topic) === topicCompositeKey(chapter, topic)
        ).length;
        const highConfMisses =
          (record?.highConfMisses || 0) + qs.reduce((n, q) => n + (q.progress.highConfMisses || 0), 0);
        const warning = (record?.cueDependenceScore || 0) >= 0.35 || highConfMisses > 0;

        const angle = (qi / Math.max(1, concepts.length)) * Math.PI * 2 + deterministicAngle(cid) * 0.45;
        const distFactor = stage === 'unseen' ? 0.85 : 0.16 + (1 - avgR) * 0.72;
        const dist = outerR * distFactor;
        const impBoost = importance === 'core' ? 3 : importance === 'glue' ? 0 : -2;
        const nodeRadius = Math.max(7, Math.min(20, 8 + Math.sqrt(qs.length) * 3 + impBoost));

        outNodes.push({
          conceptId: cid,
          chapter,
          topic,
          importance,
          questions: qs,
          frqCount,
          cardCount,
          record,
          stage,
          r: avgR,
          warning,
          x: cx + Math.cos(angle) * dist,
          y: cy + Math.sin(angle) * dist,
          radius: nodeRadius,
        });
      });

      outClusters.push({ chapter, cx, cy, outerR, count: concepts.length, mastered });
    });

    return { nodes: outNodes, clusters: outClusters };
  }, [activeWorkspace.questions, activeWorkspace.frqPrompts, activeWorkspace.cards, activeWorkspace.topicMeta, conceptMap, config]);

  const handleWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 0.9 : 1.1;
    setZoom((z) => Math.max(0.55, Math.min(3.2, Number((z * factor).toFixed(2)))));
  };

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if ((e.target as Element).getAttribute('data-node') === 'true') return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: pan.x,
      origY: pan.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    setPan({ x: dragRef.current.origX + dx, y: dragRef.current.origY + dy });
  };

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    dragRef.current.active = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const saveManualCheckpoint = () => {
    const cp = buildCheckpoint(activeWorkspace, 'manual', null);
    mutateActiveWorkspace((ws) => ({
      ...ws,
      checkpoints: [...ws.checkpoints, cp].slice(-120),
    }));
    pushToast(`Checkpoint saved (${cp.masteryPct}% mastered)`, 'success');
  };

  const exportCheckpoints = () => {
    const blob = new Blob([JSON.stringify(activeWorkspace.checkpoints, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `osmosis-checkpoints-${activeWorkspace.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const mapCanvas = (isFs: boolean) => (
    <div
      className={`relative flex flex-col overflow-hidden ${
        isFs
          ? 'fixed inset-0 rounded-none border-0 bg-[var(--bg-canvas)]'
          : 'glass-panel rounded-2xl h-[480px]'
      }`}
      style={isFs ? { zIndex: Z_FULLMAP } : undefined}
    >
      {/* Map Toolbar */}
      <div className="glass-chrome flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-4 py-2.5 shrink-0">
        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-muted)]">
          <span className="font-semibold text-[var(--text-primary)]">Retention constellation</span>
          {(['mastered', 'consolidating', 'learning', 'due', 'unseen'] as MasteryStage[]).map((st) => (
            <span key={st} className="inline-flex items-center gap-1.5">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: STAGE_COLOR[st] }}
                aria-hidden="true"
              />
              {getStageLabel(st)}
            </span>
          ))}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            aria-label="Zoom out"
            onClick={() => setZoom((z) => Math.max(0.55, Number((z - 0.2).toFixed(2))))}
            className="btn-glass inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)]"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-11 text-center font-mono text-xs tabular-nums text-[var(--text-muted)]">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            aria-label="Zoom in"
            onClick={() => setZoom((z) => Math.min(3.2, Number((z + 0.2).toFixed(2))))}
            className="btn-glass inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)]"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setPan({ x: 0, y: 0 });
            }}
            className="btn-glass rounded-md px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)]"
          >
            Reset
          </button>
          <button
            type="button"
            aria-label={isFs ? 'Exit fullscreen map' : 'Fullscreen map'}
            onClick={() => setFullscreen((f) => !f)}
            className="btn-glass inline-flex h-7 w-7 items-center justify-center rounded-md text-[var(--text-secondary)]"
          >
            {isFs ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* SVG Canvas */}
      <div className="relative flex-1 bg-[var(--bg-canvas)]/90 overflow-hidden">
        <svg
          viewBox="0 0 840 560"
          className="h-full w-full cursor-grab active:cursor-grabbing touch-none"
          onWheel={handleWheel}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          role="img"
          aria-label="Interactive constellation map of questions grouped by chapter"
        >
          <defs>
            <filter id="node-glow" x="-80%" y="-80%" width="260%" height="260%">
              <feGaussianBlur stdDeviation="2.8" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          <g transform={`translate(${pan.x}, ${pan.y}) translate(420, 280) scale(${zoom}) translate(-420, -280)`}>
            {clusters.map((cl) => (
              <g key={cl.chapter}>
                <circle
                  cx={cl.cx}
                  cy={cl.cy}
                  r={cl.outerR}
                  fill="var(--bg-elevated)"
                  fillOpacity="0.45"
                  stroke="var(--glass-line-hover)"
                  strokeDasharray="3 5"
                  strokeWidth="1"
                />
                <circle
                  cx={cl.cx}
                  cy={cl.cy}
                  r={cl.outerR * 0.45}
                  fill="none"
                  stroke="var(--glass-line)"
                  strokeOpacity="0.7"
                  strokeWidth="1"
                />
                <text
                  x={cl.cx}
                  y={cl.cy + cl.outerR + 18}
                  textAnchor="middle"
                  fill="var(--text-secondary)"
                  fontSize="12"
                  fontWeight="500"
                >
                  {cl.chapter} ({cl.mastered}/{cl.count})
                </text>
              </g>
            ))}

            {nodes.map((node) => {
              const isSelected = selectedNode?.conceptId === node.conceptId;
              const opacity = node.stage === 'unseen' ? 0.55 : Math.max(0.45, Math.min(0.98, 0.42 + node.r * 0.58));
              return (
                <g key={node.conceptId}>
                  {node.warning && (
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r={node.radius + 5}
                      fill="none"
                      stroke="var(--state-due)"
                      strokeWidth="1.5"
                      strokeDasharray="3 2"
                    />
                  )}
                  <circle
                    data-node="true"
                    cx={node.x}
                    cy={node.y}
                    r={isSelected ? node.radius + 3 : node.radius}
                    fill={STAGE_COLOR[node.stage]}
                    fillOpacity={opacity}
                    stroke={isSelected ? 'var(--text-primary)' : 'var(--bg-canvas)'}
                    strokeWidth={isSelected ? 2 : 1.25}
                    filter={node.stage !== 'unseen' ? 'url(#node-glow)' : undefined}
                    className="cursor-pointer transition-opacity hover:opacity-90"
                    onClick={() => setSelectedNode(node)}
                  >
                    <title>{`${node.topic} (${node.questions.length} Q · ${Math.round(node.r * 100)}% recall${node.warning ? ' · warning' : ''})`}</title>
                  </circle>
                </g>
              );
            })}
          </g>
        </svg>

        {/* Smoked-glass concept drilldown drawer */}
        {selectedNode && (
          <div className="glass-overlay absolute bottom-3 left-3 w-[340px] max-w-[calc(100%-24px)] rounded-2xl p-4 text-sm">
            <div className="flex items-start justify-between gap-2">
              <div className="text-xs text-[var(--text-muted)]">
                {selectedNode.chapter} · <span className="capitalize">{selectedNode.importance}</span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedNode(null)}
                className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                Close
              </button>
            </div>
            <div className="mt-1 text-sm font-semibold text-[var(--text-primary)]">
              {selectedNode.topic}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--text-secondary)] tabular-nums">
              <span>{getStageLabel(selectedNode.stage)}</span>
              <span className="font-mono">{Math.round(selectedNode.r * 100)}% recall</span>
              <span>{selectedNode.questions.length} MCQ</span>
              {selectedNode.frqCount > 0 && <span>{selectedNode.frqCount} FRQ</span>}
              {selectedNode.cardCount > 0 && <span>{selectedNode.cardCount} cards</span>}
            </div>
            {selectedNode.warning && (
              <p className="mt-2 text-[11.5px] text-[var(--state-due)]">
                Watchlist: elevated high-confidence misses or blind-recall cue dependence.
              </p>
            )}
            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setFullscreen(false);
                  startRun({
                    mode: 'targeted',
                    count: 'all',
                    chapters: [selectedNode.chapter],
                    topic: selectedNode.topic,
                    label: selectedNode.topic,
                  });
                }}
                className="btn-primary inline-flex flex-1 items-center justify-center gap-1.5 px-3 py-2 text-xs"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                Drill concept
              </button>
              {selectedNode.cardCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setFullscreen(false);
                    openCardsForTopic(selectedNode.chapter, selectedNode.topic);
                  }}
                  className="btn-glass px-3 py-2 text-xs font-medium text-[var(--text-secondary)]"
                >
                  Open briefs
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  const recentCheckpoints = [...activeWorkspace.checkpoints].reverse().slice(0, 12);

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">Knowledge map</h2>
          <p className="text-xs text-[var(--text-muted)]">
            Questions pull closer to each chapter center as FSRS retrievability climbs toward mastery.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={saveManualCheckpoint}
            className="btn-glass inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)]"
          >
            <Camera className="h-3.5 w-3.5" />
            Save checkpoint
          </button>
          {activeWorkspace.checkpoints.length > 0 && (
            <button
              type="button"
              onClick={exportCheckpoints}
              className="btn-glass inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)]"
            >
              <Download className="h-3.5 w-3.5" />
              Export
            </button>
          )}
        </div>
      </div>

      {fullscreen ? <Portal>{mapCanvas(true)}</Portal> : mapCanvas(false)}

      {/* Topic progress table */}
      <section className="glass-panel overflow-hidden rounded-2xl">
        <div className="border-b border-[var(--border-hairline)] px-4 py-3">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Topic readiness</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-muted)]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Chapter</th>
                <th className="px-4 py-2.5 font-medium">Topic</th>
                <th className="px-4 py-2.5 font-medium text-right">Mastered</th>
                <th className="px-4 py-2.5 font-medium text-right">Due</th>
                <th className="px-4 py-2.5 font-medium text-right">Recall</th>
                <th className="px-4 py-2.5 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {topicRows.map((row) => (
                <tr key={topicCompositeKey(row.chapter, row.topic)} className="transition-colors hover:bg-[var(--bg-hover)]/40">
                  <td className="px-4 py-2.5 text-xs text-[var(--text-muted)]">{row.chapter}</td>
                  <td className="px-4 py-2.5 font-medium text-[var(--text-primary)]">{row.topic}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                    {row.mastered}/{row.total}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-[var(--state-due)]">
                    {row.due}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                    {Math.round(row.avgRetrievability * 100)}%
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() =>
                        startRun({
                          mode: 'targeted',
                          count: 'all',
                          chapters: [row.chapter],
                          topic: row.topic,
                          label: row.topic,
                        })
                      }
                      className="text-xs font-medium text-[var(--accent-text)] hover:underline"
                    >
                      Practice
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Checkpoint history + methodology */}
      <section className="glass-panel overflow-hidden rounded-2xl">
        <div className="border-b border-[var(--border-hairline)] px-4 py-3">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">Checkpoint history</h3>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            Snapshots are recorded after every completed study session or manual save.
          </p>
        </div>
        {recentCheckpoints.length === 0 ? (
          <div className="p-6 text-center text-sm text-[var(--text-muted)]">
            No checkpoints recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[var(--border-hairline)] text-xs text-[var(--text-muted)]">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Timestamp</th>
                  <th className="px-4 py-2.5 font-medium">Source</th>
                  <th className="px-4 py-2.5 font-medium text-right">Mastered</th>
                  <th className="px-4 py-2.5 font-medium text-right">Delta</th>
                  <th className="px-4 py-2.5 font-medium text-right">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {recentCheckpoints.map((cp) => (
                  <tr key={cp.id}>
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-xs tabular-nums text-[var(--text-muted)]">
                      {new Date(cp.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 capitalize text-xs text-[var(--text-secondary)]">
                      {cp.kind}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-xs tabular-nums text-[var(--text-primary)]">
                      {cp.mastered}/{cp.total} ({cp.masteryPct}%)
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-xs tabular-nums text-[var(--text-secondary)]">
                      {cp.masteredDelta === null
                        ? '—'
                        : cp.masteredDelta > 0
                        ? `+${cp.masteredDelta}`
                        : String(cp.masteredDelta)}
                    </td>
                    <td className="px-4 py-2.5 text-right text-xs text-[var(--text-muted)] tabular-nums">
                      {cp.sessionSummary
                        ? `${cp.sessionSummary.correctCount}/${cp.sessionSummary.totalCount} · ${formatDuration(cp.sessionSummary.activeDurationMs)}`
                        : 'Manual snapshot'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
