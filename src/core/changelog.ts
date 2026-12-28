import rawChangelog from '../../CHANGELOG.md?raw';
import type { AppView } from './types';

export type ChangelogCategory = 'Added' | 'Changed' | 'Moved' | 'Fixed' | 'Removed';

export interface ChangelogBullet {
  lead: string;
  body: string;
}

export interface ChangelogSection {
  category: ChangelogCategory;
  items: ChangelogBullet[];
}

export interface ChangelogRelease {
  version: string;
  date: string;
  title: string;
  sections: ChangelogSection[];
}

export interface UpdateTourStep {
  id: string;
  title: string;
  body: string;
  selector?: string;
  placement?: 'right' | 'bottom' | 'top-left' | 'center';
  hint?: string;
  badge?: string;
  navigateTo?: AppView;
}

function parseBullet(line: string): ChangelogBullet {
  const cleaned = line.replace(/^[-*]\s+/, '').trim();
  const boldMatch = cleaned.match(/^\*\*(.+?)\*\*\s*[:—-]?\s*(.*)$/);
  if (boldMatch) {
    return { lead: boldMatch[1].trim(), body: boldMatch[2].trim() };
  }
  return { lead: '', body: cleaned };
}

export function parseChangelogMarkdown(markdown: string): {
  note: string;
  releases: ChangelogRelease[];
} {
  const lines = markdown.split(/\r?\n/);
  const releases: ChangelogRelease[] = [];
  const noteLines: string[] = [];

  let currentRelease: ChangelogRelease | null = null;
  let currentSection: ChangelogSection | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('## ')) {
      const m = line.match(/^##\s+\[?([^\]\s]+)\]?\s*(?:-\s*(\d{4}-\d{2}-\d{2}))?/);
      if (m) {
        currentRelease = {
          version: m[1].trim(),
          date: m[2]?.trim() || '',
          title: '',
          sections: [],
        };
        releases.push(currentRelease);
        currentSection = null;
      }
      continue;
    }

    if (!currentRelease) {
      if (line.startsWith('>')) {
        noteLines.push(line.replace(/^>\s*/, '').replace(/\*\*/g, ''));
      }
      continue;
    }

    if (line.startsWith('Title:')) {
      currentRelease.title = line.slice('Title:'.length).trim();
      continue;
    }

    if (line.startsWith('### ')) {
      const catRaw = line.slice(4).trim();
      const category = (['Added', 'Changed', 'Moved', 'Fixed', 'Removed'].find(
        (c) => c.toLowerCase() === catRaw.toLowerCase()
      ) || 'Changed') as ChangelogCategory;
      currentSection = { category, items: [] };
      currentRelease.sections.push(currentSection);
      continue;
    }

    if ((line.startsWith('- ') || line.startsWith('* ')) && currentSection) {
      currentSection.items.push(parseBullet(line));
    }
  }

  return {
    note: noteLines.join(' ').trim(),
    releases,
  };
}

export const PARSED_CHANGELOG = parseChangelogMarkdown(rawChangelog);
export const LATEST_RELEASE =
  PARSED_CHANGELOG.releases.find((r) => r.version.toLowerCase() !== 'unreleased') || null;

/**
 * Spotlight walkthrough specifically for returning users after v0.2.0-alpha.
 * Points out major new capabilities and places where existing controls moved.
 */
export const UPDATE_TOUR_STEPS: UpdateTourStep[] = [
  {
    id: 'upd-version',
    title: 'Version & Changelog live here',
    body: 'Click the version number in the sidebar anytime to read release notes, replay the full onboarding, or open "Show me what’s new". You can also hide the version number in Settings.',
    selector: '[data-tour="version-trigger"]',
    placement: 'right',
    badge: 'Moved',
    navigateTo: 'dashboard',
  },
  {
    id: 'upd-feedback',
    title: 'Feedback moved inside Changelog',
    body: 'The floating Feedback button is gone so the screen stays calmer. Open the version badge (or Settings -> Release & Changelog), then switch to Feedback or Submitted feedback. It now includes a mini Osmosis window picker.',
    selector: '[data-tour="version-trigger"]',
    placement: 'right',
    badge: 'Moved',
    navigateTo: 'dashboard',
  },
  {
    id: 'upd-daily-deck',
    title: 'Daily key points replaced Diffusion field',
    body: 'Your Overview hero now cycles straight through your daily key points as a flashcard stack. Hover over it to navigate directly with ←, →, and Space—just like the full deck.',
    selector: '[data-tour="daily-deck"]',
    placement: 'bottom',
    hint: 'Hover deck and press ← / → / Space to cycle cards',
    badge: 'Changed',
    navigateTo: 'dashboard',
  },
  {
    id: 'upd-cards',
    title: 'Key-Point Cards are now tabletop decks',
    body: 'Each chapter appears as a stacked deck of cards. Pick a chapter, select topics in the menu, and study one-sided cards that slide fully off the screen as you sort them.',
    selector: '[data-tour="nav-flashcards"]',
    placement: 'right',
    hint: '← Still learning · Space Cycle · → Learned',
    badge: 'Changed',
    navigateTo: 'flashcards',
  },
  {
    id: 'upd-library-grid',
    title: 'Fullscreen Spreadsheet for MCQs & FRQs',
    body: 'Keep the collapsible grouped view when browsing, or open Spreadsheet mode for a full-window database with a compact fx bar, opaque row column, arrow/Tab/Enter navigation, MCQ | FRQ switching, and CSV export.',
    selector: '[data-tour="library-view-toggle"]',
    placement: 'bottom',
    hint: 'Arrows / Tab jump cells · Enter or double-click edits',
    badge: 'New',
    navigateTo: 'library',
  },
  {
    id: 'upd-settings',
    title: 'Unified review settings & Guided setup',
    body: 'Settings -> Review schedule & defaults now uses one consistent tactile layout plus a Guided setup wizard with a timed reading passage to measure your natural WPM.',
    selector: '[data-tour="nav-settings"]',
    placement: 'right',
    badge: 'New',
    navigateTo: 'settings',
  },
];
