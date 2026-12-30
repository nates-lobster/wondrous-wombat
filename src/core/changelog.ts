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
 * Spotlight walkthrough specifically for returning users after v0.3.0-alpha.
 * Points out major new capabilities and places where existing controls moved.
 */
export const UPDATE_TOUR_STEPS: UpdateTourStep[] = [
  {
    id: 'upd-start-session',
    title: 'One Start session button for everything',
    body: 'Start session now opens a unified setup modal with a Multiple choice | Free Response | Cards switcher. Clicking Practice on any chapter still starts immediately without extra menus.',
    selector: '[data-tour="start-review"]',
    placement: 'bottom',
    hint: '2 correct passes mark a question mastered · Confidence prompts are now off by default',
    badge: 'Changed',
    navigateTo: 'dashboard',
  },
  {
    id: 'upd-frq',
    title: 'Free Response is now a card-by-card runner',
    body: 'Work through fill-in-the-blank, short-answer, and multi-step prompts sequentially. Grade with AI is the default; Self-grade is always available. Source, Ask AI, and Card(s) open in place as pop-ups.',
    selector: '[data-tour="nav-frq"]',
    placement: 'right',
    badge: 'Changed',
    navigateTo: 'frq',
  },
  {
    id: 'upd-library-central',
    title: 'All Add / Import / Export live in Question Bank',
    body: 'Question Bank now manages Multiple Choice, Free Response, and Key-Point Cards in one spot—including the free prompt guide (now tuned for broad 10–20+ question topics), JSON imports, and PDF upload.',
    selector: '[data-tour="library-add"]',
    placement: 'top-left',
    badge: 'Moved',
    navigateTo: 'library',
  },
  {
    id: 'upd-stats-recent',
    title: 'Recent sessions moved to Statistics',
    body: 'Overview stays focused on starting your next run, while Recent sessions now live in Statistics alongside streaks, 14-day activity, and hardest questions.',
    selector: '[data-tour="nav-statistics"]',
    placement: 'right',
    badge: 'Moved',
    navigateTo: 'statistics',
  },
  {
    id: 'upd-tour-replay',
    title: 'Updated onboarding & Knowledge Map removed',
    body: 'Knowledge Map has been removed to keep navigation lean. Click the version number anytime to replay the new full walkthrough, read release notes, or send feedback.',
    selector: '[data-tour="version-trigger"]',
    placement: 'right',
    badge: 'Changed',
    navigateTo: 'dashboard',
  },
];
