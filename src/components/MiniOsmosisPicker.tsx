import React, { useMemo, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Camera,
  Check,
  ChevronRight,
  Compass,
  FileText,
  Layers,
  LayoutDashboard,
  Play,
  Settings,
} from 'lucide-react';
import type { AppView } from '../core/types';
import { useOsmosis } from '../context/OsmosisContext';
import { OsmosisLogo } from './ui/OsmosisLogo';

export interface OsmosisPageNode {
  id: string;
  label: string;
  view: AppView;
  section?: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  children?: Array<{ id: string; label: string; section: string; description: string }>;
}

const PAGE_TREE: OsmosisPageNode[] = [
  {
    id: 'dashboard',
    label: 'Overview',
    view: 'dashboard',
    description: 'Hero review launcher, daily key points deck, metrics ribbon, deck structure, and study rhythm.',
    icon: LayoutDashboard,
    children: [
      { id: 'dashboard-hero', label: 'Daily key points deck', section: 'Daily key points deck', description: 'Flashcard stack cycling today’s key points in the hero.' },
      { id: 'dashboard-structure', label: 'Deck structure', section: 'Deck structure', description: 'Chapter and topic accordions with Focus / Light / Skip toggles.' },
      { id: 'dashboard-calendar', label: 'Study rhythm', section: 'Study rhythm', description: 'Calendar heatmap and recent sessions table.' },
    ],
  },
  {
    id: 'study',
    label: 'Active session',
    view: 'study',
    description: 'Keyboard-first MCQ study runner with options, confidence rating, and answer reveal.',
    icon: Play,
  },
  {
    id: 'frq',
    label: 'FRQ Practice',
    view: 'frq',
    description: 'Written free-response prompts with atomic self-graded rubric claims.',
    icon: FileText,
  },
  {
    id: 'flashcards',
    label: 'Key-Point Cards',
    view: 'flashcards',
    description: 'Tabletop chapter decks, topic selection menu, and one-sided Quizlet-style review.',
    icon: Layers,
    children: [
      { id: 'flashcards-table', label: 'Chapter decks', section: 'Chapter decks', description: 'Stacked decks representing each chapter on the table.' },
      { id: 'flashcards-topics', label: 'Topic menu', section: 'Topic menu', description: 'Pick which topics to include before starting.' },
      { id: 'flashcards-study', label: 'Card review', section: 'Card review', description: 'Left = still learning, Space = cycle, Right = learned.' },
    ],
  },
  {
    id: 'library',
    label: 'Question Bank',
    view: 'library',
    description: 'Manage MCQs and FRQs via collapsible groups or the Excel-style spreadsheet.',
    icon: BookOpen,
    children: [
      { id: 'library-grouped', label: 'Grouped view', section: 'Grouped view', description: 'Collapsible topic cards with bulk selection.' },
      { id: 'library-grid', label: 'Spreadsheet view', section: 'Spreadsheet view', description: 'Inline mass-editing database grid with CSV export.' },
      { id: 'library-import', label: 'Add / JSON import', section: 'Add / JSON import', description: 'Import JSON, copy prompt guides, or upload PDFs.' },
    ],
  },
  {
    id: 'insights',
    label: 'Knowledge Map',
    view: 'insights',
    description: 'Visual concept graph showing mastery and overdue clusters across chapters.',
    icon: Compass,
  },
  {
    id: 'statistics',
    label: 'Statistics',
    view: 'statistics',
    description: 'Retention trends, session history, streaks, and reading speed fluency.',
    icon: BarChart3,
  },
  {
    id: 'settings',
    label: 'Settings',
    view: 'settings',
    description: 'Appearance, review strictness, backups, sync, credits, and changelog controls.',
    icon: Settings,
    children: [
      { id: 'settings-theme', label: 'Appearance & accent', section: 'Appearance & accent', description: 'Dark slate / Warm lab paper and custom WCAG accents.' },
      { id: 'settings-release', label: 'Release & changelog', section: 'Release & changelog', description: 'Hide version label, replay tours, and open feedback.' },
    ],
  },
];

export interface MiniPickerSelection {
  view: AppView;
  viewLabel: string;
  section?: string;
}

interface MiniOsmosisPickerProps {
  selectedView: AppView;
  selectedSection?: string;
  onSelect: (sel: MiniPickerSelection) => void;
  onJumpAndCapture: (sel: MiniPickerSelection) => void;
  capturing?: boolean;
}

/**
 * Miniature interactive wireframe of the Osmosis shell paired with a page tree.
 * Lets users point out the exact screen/section for feedback without fragile
 * browser screen-share permission dialogs.
 */
export function MiniOsmosisPicker({
  selectedView,
  selectedSection,
  onSelect,
  onJumpAndCapture,
  capturing = false,
}: MiniOsmosisPickerProps) {
  const { activeWorkspace } = useOsmosis();
  const [expandedId, setExpandedId] = useState<string>(selectedView);

  const activeNode = useMemo(
    () => PAGE_TREE.find((n) => n.view === selectedView) || PAGE_TREE[0],
    [selectedView]
  );

  const currentSelection: MiniPickerSelection = {
    view: activeNode.view,
    viewLabel: activeNode.label,
    section: selectedSection,
  };

  return (
    <div className="tactile-track space-y-3 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-medium text-[var(--text-primary)]">
          Mini Osmosis navigator
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
          <span>Target:</span>
          <span className="font-mono text-[var(--accent-text)]">
            {activeNode.label}
            {selectedSection ? ` / ${selectedSection}` : ''}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-[200px_minmax(0,1fr)]">
        {/* Page tree */}
        <div className="max-h-56 overflow-y-auto border border-[var(--border-base)] bg-[var(--bg-surface)] p-1.5 space-y-0.5">
          {PAGE_TREE.map((node) => {
            const Icon = node.icon;
            const isSelected = selectedView === node.view && !selectedSection;
            const isActiveView = selectedView === node.view;
            const hasChildren = Boolean(node.children?.length);
            const isExpanded = expandedId === node.id || isActiveView;

            return (
              <div key={node.id}>
                <div className="flex items-center">
                  {hasChildren ? (
                    <button
                      type="button"
                      onClick={() => setExpandedId((cur) => (cur === node.id ? '' : node.id))}
                      aria-label={`Toggle ${node.label} sections`}
                      className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    >
                      <ChevronRight
                        className={`h-3 w-3 transition-transform ${isExpanded ? 'rotate-90' : ''}`}
                      />
                    </button>
                  ) : (
                    <span className="w-5 shrink-0" aria-hidden="true" />
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onSelect({ view: node.view, viewLabel: node.label });
                      setExpandedId(node.id);
                    }}
                    className={`flex min-w-0 flex-1 items-center gap-1.5 px-1.5 py-1 text-left text-xs transition-colors ${
                      isSelected
                        ? 'bg-[var(--accent-soft)] font-medium text-[var(--text-primary)]'
                        : isActiveView
                        ? 'text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]'
                        : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    <Icon className={`h-3 w-3 shrink-0 ${isActiveView ? 'text-[var(--accent-text)]' : ''}`} />
                    <span className="truncate">{node.label}</span>
                  </button>
                </div>

                {hasChildren && isExpanded && (
                  <div className="ml-5 border-l border-[var(--border-hairline)] pl-1.5 py-0.5 space-y-0.5">
                    {node.children!.map((child) => {
                      const childSelected =
                        selectedView === node.view && selectedSection === child.section;
                      return (
                        <button
                          key={child.id}
                          type="button"
                          onClick={() =>
                            onSelect({
                              view: node.view,
                              viewLabel: node.label,
                              section: child.section,
                            })
                          }
                          className={`flex w-full items-center justify-between gap-1 px-1.5 py-1 text-left text-[11px] transition-colors ${
                            childSelected
                              ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent-text)]'
                              : 'text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]'
                          }`}
                        >
                          <span className="truncate">{child.label}</span>
                          {childSelected && <Check className="h-3 w-3 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Mini interactive Osmosis window preview */}
        <div className="flex flex-col justify-between gap-2.5 border border-[var(--border-base)] bg-[var(--bg-canvas)] p-2.5">
          <div className="flex min-h-[156px] overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            {/* Mini Sidebar */}
            <div className="flex w-[64px] shrink-0 flex-col border-r border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-1.5">
              <div className="mb-2 flex items-center gap-1 px-0.5">
                <OsmosisLogo size={12} />
                <span className="truncate text-[8px] font-semibold text-[var(--text-primary)]">
                  Osmosis
                </span>
              </div>
              <div className="space-y-0.5">
                {PAGE_TREE.slice(0, 7).map((item) => {
                  const active = item.view === selectedView;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelect({ view: item.view, viewLabel: item.label })}
                      title={`Preview ${item.label}`}
                      className={`block w-full truncate px-1 py-0.5 text-left text-[7.5px] transition-colors ${
                        active
                          ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent-text)]'
                          : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      {item.label.split(' ')[0]}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Mini Main Viewport */}
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex h-6 items-center justify-between border-b border-[var(--border-hairline)] px-2 text-[8px]">
                <span className="truncate text-[var(--text-muted)]">
                  {activeWorkspace.name} /{' '}
                  <span className="font-semibold text-[var(--text-primary)]">{activeNode.label}</span>
                </span>
                <span className="font-mono text-[7px] text-[var(--accent-text)]">preview</span>
              </div>

              <div className="flex-1 p-2 space-y-1.5">
                <MiniViewportWireframe
                  view={activeNode.view}
                  selectedSection={selectedSection}
                  onPickSection={(section) =>
                    onSelect({ view: activeNode.view, viewLabel: activeNode.label, section })
                  }
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 flex-1 text-[11px] leading-snug text-[var(--text-muted)]">
              {selectedSection
                ? activeNode.children?.find((c) => c.section === selectedSection)?.description ||
                  activeNode.description
                : activeNode.description}
            </p>
            <button
              type="button"
              disabled={capturing}
              onClick={() => onJumpAndCapture(currentSelection)}
              className="btn-primary inline-flex h-8 shrink-0 items-center gap-1.5 px-3 text-[11px] font-medium disabled:opacity-50"
            >
              <Camera className="h-3.5 w-3.5" />
              <span>{capturing ? 'Capturing...' : 'Jump & capture'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function MiniViewportWireframe({
  view,
  selectedSection,
  onPickSection,
}: {
  view: AppView;
  selectedSection?: string;
  onPickSection: (section: string) => void;
}) {
  const boxCls = (name: string) =>
    `border p-1.5 text-left transition-colors ${
      selectedSection === name
        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--text-primary)]'
        : 'border-[var(--border-hairline)] bg-[var(--bg-elevated)]/60 text-[var(--text-muted)] hover:border-[var(--border-strong)] hover:text-[var(--text-secondary)]'
    }`;

  if (view === 'dashboard') {
    return (
      <div className="space-y-1.5">
        <div className="grid grid-cols-[1.3fr_1fr] gap-1.5">
          <div className="border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/40 p-1.5">
            <div className="h-1.5 w-16 bg-[var(--text-primary)]/40" />
            <div className="mt-1 h-1 w-24 bg-[var(--text-muted)]/30" />
            <div className="mt-2 h-2.5 w-12 bg-[var(--accent)]/70" />
          </div>
          <button
            type="button"
            onClick={() => onPickSection('Daily key points deck')}
            className={boxCls('Daily key points deck')}
          >
            <div className="text-[7px] font-medium">Daily key points</div>
            <div className="mt-1 h-1 w-full bg-[var(--text-muted)]/35" />
            <div className="mt-0.5 h-1 w-3/4 bg-[var(--text-muted)]/25" />
          </button>
        </div>
        <div className="grid grid-cols-[1.5fr_0.8fr] gap-1.5">
          <button
            type="button"
            onClick={() => onPickSection('Deck structure')}
            className={boxCls('Deck structure')}
          >
            <div className="text-[7px] font-medium">Deck structure</div>
            <div className="mt-1 space-y-0.5">
              <div className="h-1.5 w-full bg-[var(--text-muted)]/25" />
              <div className="h-1.5 w-full bg-[var(--text-muted)]/20" />
              <div className="h-1.5 w-4/5 bg-[var(--text-muted)]/20" />
            </div>
          </button>
          <button
            type="button"
            onClick={() => onPickSection('Study rhythm')}
            className={boxCls('Study rhythm')}
          >
            <div className="text-[7px] font-medium">Study rhythm</div>
            <div className="mt-1 grid grid-cols-5 gap-0.5">
              {Array.from({ length: 10 }).map((_, i) => (
                <div
                  key={i}
                  className={`h-1.5 ${i % 3 === 0 ? 'bg-[var(--state-mastered)]/60' : 'bg-[var(--border-base)]'}`}
                />
              ))}
            </div>
          </button>
        </div>
      </div>
    );
  }

  if (view === 'flashcards') {
    return (
      <div className="space-y-1.5">
        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => onPickSection('Chapter decks')}
            className={boxCls('Chapter decks')}
          >
            <div className="text-[7px] font-medium">Chapter deck</div>
            <div className="mt-1 h-4 w-full border border-[var(--border-base)] bg-[var(--bg-surface)]" />
          </button>
          <button
            type="button"
            onClick={() => onPickSection('Topic menu')}
            className={boxCls('Topic menu')}
          >
            <div className="text-[7px] font-medium">Topic menu</div>
            <div className="mt-1 space-y-0.5">
              <div className="h-1 w-full bg-[var(--text-muted)]/35" />
              <div className="h-1 w-2/3 bg-[var(--text-muted)]/25" />
            </div>
          </button>
          <button
            type="button"
            onClick={() => onPickSection('Card review')}
            className={boxCls('Card review')}
          >
            <div className="text-[7px] font-medium">Card review</div>
            <div className="mt-1 flex justify-between gap-0.5 text-[6px]">
              <span className="border border-[var(--state-due)]/50 px-0.5">←</span>
              <span className="border border-[var(--border-base)] px-0.5">␣</span>
              <span className="border border-[var(--state-mastered)]/50 px-0.5">→</span>
            </div>
          </button>
        </div>
        <div className="border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/30 p-2 text-center text-[7px] text-[var(--text-muted)]">
          Click a stage above to attach it to your feedback note
        </div>
      </div>
    );
  }

  if (view === 'library') {
    return (
      <div className="space-y-1.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onPickSection('Grouped view')}
            className={boxCls('Grouped view')}
          >
            <span className="text-[7px] font-medium">Grouped</span>
          </button>
          <button
            type="button"
            onClick={() => onPickSection('Spreadsheet view')}
            className={boxCls('Spreadsheet view')}
          >
            <span className="text-[7px] font-medium">Spreadsheet</span>
          </button>
          <button
            type="button"
            onClick={() => onPickSection('Add / JSON import')}
            className={boxCls('Add / JSON import')}
          >
            <span className="text-[7px] font-medium">Add / Import</span>
          </button>
        </div>
        <div className="grid grid-cols-4 gap-px border border-[var(--border-hairline)] bg-[var(--border-hairline)]">
          {Array.from({ length: 12 }).map((_, i) => (
            <div
              key={i}
              className={`h-3 px-1 ${i < 4 ? 'bg-[var(--bg-elevated)]' : 'bg-[var(--bg-surface)]'}`}
            />
          ))}
        </div>
      </div>
    );
  }

  if (view === 'settings') {
    return (
      <div className="space-y-1.5">
        <button
          type="button"
          onClick={() => onPickSection('Appearance & accent')}
          className={`${boxCls('Appearance & accent')} w-full`}
        >
          <div className="text-[7px] font-medium">Appearance &amp; accent</div>
          <div className="mt-1 flex gap-1">
            <div className="h-2 w-6 bg-[var(--accent)]/70" />
            <div className="h-2 w-6 bg-[var(--bg-canvas)] border border-[var(--border-base)]" />
          </div>
        </button>
        <button
          type="button"
          onClick={() => onPickSection('Release & changelog')}
          className={`${boxCls('Release & changelog')} w-full`}
        >
          <div className="text-[7px] font-medium">Release, version toggle &amp; changelog</div>
          <div className="mt-1 h-1 w-24 bg-[var(--text-muted)]/30" />
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-1.5">
      <div className="border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/40 p-2">
        <div className="h-2 w-24 bg-[var(--text-primary)]/35" />
        <div className="mt-1.5 h-1.5 w-full bg-[var(--text-muted)]/25" />
        <div className="mt-1 h-1.5 w-5/6 bg-[var(--text-muted)]/20" />
        <div className="mt-2 h-3 w-16 bg-[var(--accent)]/60" />
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        <div className="h-8 border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/30" />
        <div className="h-8 border border-[var(--border-hairline)] bg-[var(--bg-elevated)]/30" />
      </div>
    </div>
  );
}
