import * as mupdf from 'mupdf';
import sharp from 'sharp';
import type { ObjectStore } from './objectStore';

export const PDF_MAGIC_BYTES = Buffer.from('%PDF-');
export const MAX_PDF_BYTES =
  Math.max(10, Number(process.env.INGEST_MAX_PDF_MB || process.env.MAX_PDF_MB) || 150) * 1024 * 1024;
export const MAX_PDF_PAGES = Math.max(50, Number(process.env.INGEST_MAX_PDF_PAGES || process.env.MAX_PDF_PAGES) || 850);
export const WEBP_MAX_WIDTH = Math.max(640, Math.min(2048, Number(process.env.INGEST_WEBP_MAX_WIDTH) || 1152));
export const WEBP_QUALITY = Math.max(50, Math.min(95, Number(process.env.INGEST_WEBP_QUALITY) || 78));

export type TocSource =
  | 'bookmarks'
  | 'llm_composed'
  | 'llm_fallback'
  | 'draft_heuristic'
  | 'chunk_fallback'
  | 'manual';

export interface ChapterStartInput {
  title: string;
  pageStart: number; // 1-indexed inclusive
  pageEnd?: number;  // optional explicit 1-indexed inclusive end page
  printedPage?: number | null;
  included?: boolean;
  source?: 'bookmark' | 'toc' | 'llm' | 'manual';
}

export interface ManualTocEntry {
  chapter?: string;
  title?: string;
  tocStart?: number | null;
  tocEnd?: number | null;
  pageStart?: number | null;
  pageEnd?: number | null;
  printedPage?: number | null;
  included?: boolean;
}

export interface ParsedChapterSpan {
  index: number;
  chapterId: string;
  title: string;
  pageStart: number; // 1-indexed inclusive PDF page
  pageEnd: number;   // 1-indexed inclusive PDF page
  printedPage?: number | null;
  included?: boolean;
  source?: 'bookmark' | 'toc' | 'llm' | 'manual';
}

export interface RawBookmarkEntry {
  title: string;
  pdfPage: number; // 1-indexed PDF page
  depth: number;
  hasChildren: boolean;
}

export interface TocCandidatePage {
  pageNum: number; // 1-indexed PDF page
  score: number;
  text: string;
  lines: string[];
  isHeadingPage: boolean;
}

export interface DraftTocEntry {
  title: string;
  printedPage: number;
  tocPdfPage: number; // 1-indexed PDF page where this TOC line appeared
}

export interface ComposedTocEntry {
  title: string;
  printedPage: number | null;
  pdfPage: number | null;
  pageEnd?: number | null;
  source?: 'bookmark' | 'toc' | 'llm' | 'manual';
  included?: boolean;
}

export interface OffsetMatchEvidence {
  title: string;
  printedPage: number;
  expectedPdfPage: number;
  matchedPdfPage: number;
  score: number;
}

export interface OffsetVerificationResult {
  offset: number;
  confidence: 'high' | 'medium' | 'low' | 'unverified';
  labelPrior: number | null;
  matchedEntries: OffsetMatchEvidence[];
}

/**
 * Compact reading-order word entry stored on disk inside `index/*.json`:
 * [text, x0, y0, x1, y1] normalized to 0..1 page dimensions.
 */
export type NormalizedWordBox = [string, number, number, number, number];

export interface PageWordIndex {
  pageNum: number;
  width: number;
  height: number;
  words: NormalizedWordBox[];
}

export interface PdfInspectionResult {
  pageCount: number;
  estimatedVisionPages: number;
  isScannedLikely: boolean;
  tocSource: TocSource;
  needsTocFallback: boolean;
  needsTocComposition: boolean;
  detectedPageOffset: number; // pdfPage = printedTocPage + detectedPageOffset
  labelOffsetPrior: number | null; // weak hint from /PageLabels only (never authoritative)
  offsetVerification: OffsetVerificationResult;
  bookmarks: RawBookmarkEntry[];
  tocCandidates: TocCandidatePage[];
  draftToc: DraftTocEntry[];
  chapters: ParsedChapterSpan[];
  pageTexts: string[];
}

export interface RenderedChapterPage {
  pageNum: number;
  width: number;
  height: number;
  webpBuffer: Buffer;
  wordIndex: PageWordIndex;
  textContent: string;
  needsVision: boolean;
}

export interface CitationVerificationResult {
  pageNum: number;
  bbox?: [number, number, number, number]; // normalized [x, y, w, h] 0..1
  excerpt: string;
  verified: boolean;
}

export function isValidPdfMagic(buffer: Buffer): boolean {
  return buffer.byteLength >= 5 && buffer.subarray(0, 5).equals(PDF_MAGIC_BYTES);
}

export function slugifyChapterId(index: number, title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `ch${String(index + 1).padStart(2, '0')}-${base || 'section'}`;
}

export function normalizeTextToken(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/[\u2018\u2019\u02BC']/g, '')
    .replace(/[\u201C\u201D"]/g, '')
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

export function tokenizeForMatching(text: string): string[] {
  // Rejoin words split across PDF line breaks (e.g. "phospho-\nlipids")
  const rejoined = String(text || '').replace(/([a-zA-Z])-\s+([a-zA-Z])/g, '$1$2');
  return rejoined
    .split(/\s+/)
    .map(normalizeTextToken)
    .filter(Boolean);
}

interface OutlineNode {
  title?: string;
  page?: number;
  uri?: string;
  down?: OutlineNode[];
}

const FRONT_BACK_NOISE_RE =
  /^(cover|half\s*title|title\s*page|copyright|dedication|brief\s+contents|detailed\s+contents|table\s+of\s+contents|contents|preface|foreword|acknowledgm?ents?|about\s+the\s+authors?|meet\s+the\s+authors?|to\s+the\s+(?:student|instructor|reader)|how\s+to\s+use|list\s+of\s+(?:figures|tables|boxes|illustrations)|index|subject\s+index|author\s+index|name\s+index|key\s+terms|glossary|references|bibliography|further\s+reading|suggested\s+reading|works\s+cited|answers?(?:\s+to\b|\s+key\b|\s+section\b|\s+appendix\b)?|solutions?|appendices|appendix\b|credits|photo\s+credits|image\s+credits|colophon|epilogue|afterword|notes|endnotes|formulas?|constants?|periodic\s+table)\b/i;

const BACK_MATTER_RE =
  /^(appendices|appendix\b|glossary\b|index\b|subject\s+index\b|author\s+index\b|name\s+index\b|references\b|bibliography\b|works\s+cited\b|further\s+reading\b|answers?(?:\s+to\b|\s+key\b|\s+section\b)?$|solutions?\b|credits\b|photo\s+credits\b|image\s+credits\b|colophon\b|endnotes\b|epilogue\b|afterword\b)/i;

const UNIT_WRAPPER_RE = /^(?:part|unit|module|book|section)\s+(?:\d+|[IVXLCDM]+)\b/i;
const CHAPTER_HEADING_RE = /^(?:chapter|ch\.?)\s*\d+\b/i;
const NUMBERED_CHAPTER_RE = /^\d{1,2}(?:[.:]\s+|\s+)[A-Za-z]/;
const SUBSECTION_RE = /^\d+\.\d+/;

interface FlattenedOutlineNode {
  title: string;
  pageStart: number; // 1-indexed PDF page
  depth: number;
  hasChildren: boolean;
}

function resolveOutlinePageNumber(doc: mupdf.Document, node: OutlineNode, pageCount: number): number | null {
  if (typeof node?.page === 'number' && Number.isInteger(node.page) && node.page >= 0 && node.page < pageCount) {
    return node.page + 1;
  }
  if (typeof node?.uri === 'string' && node.uri.trim()) {
    try {
      const resolved = doc.resolveLink(node.uri);
      if (typeof resolved === 'number' && Number.isInteger(resolved) && resolved >= 0 && resolved < pageCount) {
        return resolved + 1;
      }
    } catch {
      // ignore unresolvable external URI
    }
    const pageHashMatch = node.uri.match(/#page=(\d+)/i);
    if (pageHashMatch) {
      const p = Number(pageHashMatch[1]);
      if (Number.isInteger(p) && p >= 1 && p <= pageCount) return p;
    }
  }
  return null;
}

function flattenOutlineTree(
  doc: mupdf.Document,
  nodes: OutlineNode[],
  pageCount: number,
  depth = 0,
  out: FlattenedOutlineNode[] = []
): FlattenedOutlineNode[] {
  for (const n of nodes) {
    const title = String(n?.title || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    const hasChildren = Array.isArray(n?.down) && n.down.length > 0;
    const pageStart = resolveOutlinePageNumber(doc, n, pageCount);
    if (title && pageStart !== null) {
      out.push({ title, pageStart, depth, hasChildren });
    }
    if (hasChildren) {
      flattenOutlineTree(doc, n.down!, pageCount, depth + 1, out);
    }
  }
  return out;
}

function dedupeAndSortStarts(items: Array<{ title: string; pageStart: number }>): Array<{ title: string; pageStart: number }> {
  const byPage = new Map<number, string>();
  for (const c of [...items].sort((a, b) => a.pageStart - b.pageStart)) {
    if (!byPage.has(c.pageStart)) {
      byPage.set(c.pageStart, c.title);
    }
  }
  return Array.from(byPage.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([pageStart, title]) => ({ title, pageStart }));
}

export interface BookmarkExtractionResult {
  starts: Array<{ title: string; pageStart: number }>;
  stopBeforePage?: number;
}

/**
 * Extracts chapter spans from MuPDF's native bookmark outline:
 * - Resolves both node.page and URI links (doc.resolveLink)
 * - Descends past single book-title wrappers and Part/Unit containers
 * - Prefers the shallowest depth containing actual Chapter N entries
 * - Filters front/back matter while recording the first back-matter page so the
 *   last chapter does not swallow appendices, glossaries, references, or indexes.
 */
function extractBookmarkSpans(doc: mupdf.Document, pageCount: number): BookmarkExtractionResult {
  const rawOutline = doc.loadOutline() as OutlineNode[] | null;
  if (!Array.isArray(rawOutline) || rawOutline.length === 0) return { starts: [] };

  const flat = flattenOutlineTree(doc, rawOutline, pageCount);
  if (flat.length === 0) return { starts: [] };

  // Helper to find earliest back-matter bookmark strictly after the last kept chapter
  const findStopBeforePage = (starts: Array<{ pageStart: number }>): number | undefined => {
    if (!starts.length) return undefined;
    const lastChapterStart = starts[starts.length - 1].pageStart;
    const minBackMatterPage = Math.max(lastChapterStart + 1, Math.floor(pageCount * 0.45));
    let earliest: number | undefined;
    for (const node of flat) {
      if (node.pageStart >= minBackMatterPage && BACK_MATTER_RE.test(node.title)) {
        if (earliest === undefined || node.pageStart < earliest) {
          earliest = node.pageStart;
        }
      }
    }
    return earliest;
  };

  // Strategy 1: Explicit "Chapter N" bookmarks at their shallowest matching depth
  const chapterNodes = flat.filter(
    (n) => CHAPTER_HEADING_RE.test(n.title) && !FRONT_BACK_NOISE_RE.test(n.title) && !/\b(summary|review|problems|exercises|quiz)\s*$/i.test(n.title)
  );
  if (chapterNodes.length >= 2) {
    const countsByDepth = new Map<number, number>();
    for (const cn of chapterNodes) countsByDepth.set(cn.depth, (countsByDepth.get(cn.depth) || 0) + 1);
    // Pick shallowest depth that holds at least 2 chapter headings (usually all chapters live at one depth)
    const chosenDepth = Array.from(countsByDepth.entries())
      .filter(([, count]) => count >= 2)
      .sort((a, b) => a[0] - b[0])[0]?.[0];
    if (chosenDepth !== undefined) {
      const starts = dedupeAndSortStarts(chapterNodes.filter((n) => n.depth === chosenDepth));
      if (starts.length >= 2) {
        return { starts, stopBeforePage: findStopBeforePage(starts) };
      }
    }
  }

  // Strategy 2: Walk down past root wrapper or Unit/Part containers
  const pickLevel = (nodes: OutlineNode[]): OutlineNode[] => {
    const valid = nodes.filter((n) => {
      const t = String(n?.title || '').trim();
      return t && resolveOutlinePageNumber(doc, n, pageCount) !== null;
    });
    const withKids = valid.filter((n) => Array.isArray(n.down) && n.down.length >= 2);
    if (valid.length <= 2 && withKids.length >= 1) {
      const next: OutlineNode[] = [];
      for (const n of nodes) {
        if (Array.isArray(n.down) && n.down.length >= 2) next.push(...n.down);
        else next.push(n);
      }
      return pickLevel(next);
    }
    const unitRatio =
      valid.length > 0 ? valid.filter((n) => UNIT_WRAPPER_RE.test(String(n.title || '').trim())).length / valid.length : 0;
    if (unitRatio >= 0.4 && withKids.length >= 2) {
      const next: OutlineNode[] = [];
      for (const n of nodes) {
        const title = String(n?.title || '').trim();
        if (UNIT_WRAPPER_RE.test(title) && Array.isArray(n.down) && n.down.length >= 1) {
          next.push(...n.down);
        } else if (!FRONT_BACK_NOISE_RE.test(title) && !UNIT_WRAPPER_RE.test(title)) {
          next.push(n);
        }
      }
      if (next.length >= 2) return next;
    }
    return nodes;
  };

  const levelNodes = pickLevel(rawOutline);
  const levelEntries: Array<{ title: string; pageStart: number }> = [];
  for (const n of levelNodes) {
    const title = String(n?.title || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!title) continue;
    const p = resolveOutlinePageNumber(doc, n, pageCount);
    if (p === null) continue;
    levelEntries.push({ title, pageStart: p });
  }

  // Prefer numbered chapters if present at this level, otherwise drop front/back matter noise
  const numbered = levelEntries.filter(
    (e) => NUMBERED_CHAPTER_RE.test(e.title) && !SUBSECTION_RE.test(e.title) && !FRONT_BACK_NOISE_RE.test(e.title)
  );
  const filtered = levelEntries.filter((e) => !FRONT_BACK_NOISE_RE.test(e.title) && !SUBSECTION_RE.test(e.title));
  const chosen = numbered.length >= 2 ? numbered : filtered.length >= 2 ? filtered : levelEntries;
  const starts = dedupeAndSortStarts(chosen);
  return { starts, stopBeforePage: findStopBeforePage(starts) };
}

/**
 * Fold 1: Extract raw embedded PDF bookmarks/outline (preserving depth and highest granularity).
 */
export function extractBookmarkFold(doc: mupdf.Document, pageCount: number): RawBookmarkEntry[] {
  const rawOutline = doc.loadOutline() as OutlineNode[] | null;
  if (!Array.isArray(rawOutline) || rawOutline.length === 0) return [];
  const flat = flattenOutlineTree(doc, rawOutline, pageCount);
  return flat.map((n) => ({
    title: n.title,
    pdfPage: n.pageStart,
    depth: n.depth,
    hasChildren: n.hasChildren,
  }));
}

/**
 * Fold 2: Hard-filter front matter (first ~35 pages) to collect contiguous Table of Contents page(s)
 * using line reconstruction, TOC scoring (headings, dot leaders, trailing page numbers, chapter keywords,
 * prose penalty), a continuation threshold, and a consecutive non-TOC stop streak.
 */
export function scanTocCandidatePages(pageTexts: string[], maxFrontPages = 35): TocCandidatePage[] {
  const scanLimit = Math.min(pageTexts.length, Math.max(1, maxFrontPages));
  const START_THRESHOLD = 5.5;
  const CONTINUATION_THRESHOLD = 3.0;
  const MAX_STOP_STREAK = 2;

  const reconstructLines = (raw: string): string[] => {
    const rawLines = String(raw || '')
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .map((l) => l.replace(/[ \t]+/g, ' ').trim())
      .filter(Boolean);
    return rawLines;
  };

  const scorePage = (lines: string[], fullText: string): { score: number; isHeadingPage: boolean } => {
    if (lines.length === 0 || fullText.length < 30) return { score: 0, isHeadingPage: false };

    const headBlock = lines.slice(0, 6).join('\n');
    const hasStrongHeading = /\b(?:table\s+of\s+contents|detailed\s+contents|brief\s+contents)\b/i.test(headBlock);
    const hasContentsHeading =
      hasStrongHeading || lines.slice(0, 4).some((l) => /^(?:\d+\s+|i+\s+)?contents\b/i.test(l) && l.length <= 42);

    let dotLeaders = 0;
    let trailingPageNums = 0;
    let chapterKeywords = 0;
    let proseLines = 0;

    for (const line of lines) {
      if (/(?:\.{2,}|[\u00B7\u2022_]{3,})\s*\d{1,4}\s*$/.test(line)) {
        dotLeaders += 1;
      }
      const hasTrailingNum = /\s\d{1,4}\s*$/.test(line) && !/^\d{1,4}$/.test(line);
      if (hasTrailingNum && line.length >= 6 && line.length <= 130) {
        trailingPageNums += 1;
      }
      if (/\b(?:chapter|ch\.|unit|part|section|appendix|glossary|index|preface|references)\b/i.test(line)) {
        chapterKeywords += 1;
      }
      // Prose penalty: long sentence-like lines ending in punctuation without a trailing page number
      const words = line.split(/\s+/).length;
      if (!hasTrailingNum && words >= 11 && /[.!?;:]$/.test(line)) {
        proseLines += 1;
      }
    }

    const nonEmptyCount = Math.max(1, lines.length);
    const trailingRatio = trailingPageNums / nonEmptyCount;
    const proseRatio = proseLines / nonEmptyCount;

    let score = 0;
    if (hasStrongHeading) score += 7.0;
    else if (hasContentsHeading) score += 5.0;

    score += Math.min(dotLeaders, 12) * 1.4;
    score += Math.min(trailingPageNums, 16) * 0.55;
    if (trailingRatio >= 0.45 && trailingPageNums >= 4) score += 3.5;
    else if (trailingRatio >= 0.25 && trailingPageNums >= 3) score += 1.5;

    score += Math.min(chapterKeywords, 10) * 0.65;

    // Penalize prose-heavy pages (e.g., preface paragraphs or Chapter 1 opening body text)
    if (proseLines >= 4 && proseRatio >= 0.35 && dotLeaders < 2) {
      score -= 4.5;
    } else if (proseRatio >= 0.55 && dotLeaders < 2) {
      score -= 6.0;
    }

    // Avoid counting pure copyright/ISBN pages that happen to have numbers
    if (/\b(?:isbn|all rights reserved|library of congress|printed in the)\b/i.test(fullText) && !hasContentsHeading) {
      score -= 4.0;
    }

    return { score: Number(score.toFixed(2)), isHeadingPage: hasContentsHeading };
  };

  const collected: TocCandidatePage[] = [];
  let inToc = false;
  let stopStreak = 0;

  for (let i = 0; i < scanLimit; i++) {
    const text = String(pageTexts[i] || '').trim();
    const lines = reconstructLines(text);
    const { score, isHeadingPage } = scorePage(lines, text);

    if (!inToc) {
      if (score >= START_THRESHOLD) {
        inToc = true;
        stopStreak = 0;
        collected.push({ pageNum: i + 1, score, text: text.slice(0, 6000), lines, isHeadingPage });
      }
      continue;
    }

    if (score >= CONTINUATION_THRESHOLD) {
      stopStreak = 0;
      collected.push({ pageNum: i + 1, score, text: text.slice(0, 6000), lines, isHeadingPage });
    } else {
      stopStreak += 1;
      if (stopStreak >= MAX_STOP_STREAK) {
        break;
      }
    }
  }

  return collected;
}

const TOC_NOISE_LINE_RE =
  /^(?:table\s+of\s+contents|brief\s+contents|detailed\s+contents|contents|page|continued|on\s+the\s+cover|isbn\b|\d{1,4})$/i;

/**
 * Fold 3: Lightweight heuristic draft TOC parser over detected TOC pages.
 * Produces best-effort `{ title, printedPage, tocPdfPage }[]` for the existing LLM to compose cleanly.
 */
export function extractDraftTocEntries(tocPages: TocCandidatePage[]): DraftTocEntry[] {
  const rawEntries: DraftTocEntry[] = [];
  const seen = new Set<string>();

  const pushEntry = (titleRaw: string, pageRaw: number, tocPdfPage: number) => {
    const title = titleRaw
      .replace(/[\s.·•_]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 140);
    if (!title || title.length < 2) return;
    if (TOC_NOISE_LINE_RE.test(title)) return;
    if (!Number.isInteger(pageRaw) || pageRaw < 1 || pageRaw > 2000) return;
    // Skip likely copyright years appearing on standalone lines
    if (pageRaw >= 1900 && pageRaw <= 2099 && /\b(?:copyright|edition|©|press|published)\b/i.test(title)) return;
    const key = `${normalizeTextToken(title)}:${pageRaw}`;
    if (!key || seen.has(key)) return;
    seen.add(key);
    rawEntries.push({ title, printedPage: pageRaw, tocPdfPage });
  };

  for (const page of tocPages) {
    let pendingTitle = '';
    for (let i = 0; i < page.lines.length; i++) {
      const line = page.lines[i].replace(/\s+/g, ' ').trim();
      if (!line || TOC_NOISE_LINE_RE.test(line)) continue;

      // Pattern A: "Title ... 24" or "Chapter 1: Cell Biology    1"
      const mTrailing = line.match(/^(.*?)(?:(?:\.{2,}|[\u00B7\u2022_]{2,}|\s{1,}))(\d{1,4})\s*$/);
      if (mTrailing && mTrailing[1].trim().length >= 2) {
        const candidateTitle = mTrailing[1].trim();
        const pageNum = Number(mTrailing[2]);
        // Avoid treating "Chapter 1" (with no title or trailing number) as printed page 1
        const isBareChapterHeader = /^(?:chapter|ch\.?|unit|part|section)\s+\d+$/i.test(line);
        if (!isBareChapterHeader && /[A-Za-z]/.test(candidateTitle)) {
          const combined = pendingTitle && !/^(?:chapter|ch\.?|unit|part)\b/i.test(candidateTitle)
            ? `${pendingTitle} ${candidateTitle}`
            : candidateTitle;
          pushEntry(combined, pageNum, page.pageNum);
          pendingTitle = '';
          continue;
        }
      }

      // Pattern B: bare page number finishing a wrapped title line
      if (/^\d{1,4}$/.test(line) && pendingTitle) {
        pushEntry(pendingTitle, Number(line), page.pageNum);
        pendingTitle = '';
        continue;
      }

      // Keep short candidate line as potential wrapped title prefix
      if (/^(?:chapter|ch\.?|unit|part|section|appendix|glossary|index|\d{1,2}[.:]?\s+[A-Za-z])/i.test(line) && line.length <= 100) {
        pendingTitle = pendingTitle ? `${pendingTitle} ${line}`.slice(0, 140) : line;
      } else if (pendingTitle && line.length <= 80 && !/[.!]$/.test(line)) {
        pendingTitle = `${pendingTitle} ${line}`.slice(0, 140);
      } else {
        pendingTitle = '';
      }
    }
  }

  return rawEntries.slice(0, 250);
}

/**
 * Extracts a WEAK offset prior from PDF `/PageLabels` (if embedded).
 * Never trusted on its own: handles prefixed front matter like `C1, C2, C3, C4`
 * resetting to `1, 2, 3, 4`, returning `null` if no numeric `"1"` label is found.
 */
export function getPageLabelPrior(doc: mupdf.Document, pageCount: number): number | null {
  const scanLimit = Math.min(pageCount, 80);
  const labels: Array<{ idx: number; label: string }> = [];
  for (let i = 0; i < scanLimit; i++) {
    const page = doc.loadPage(i);
    try {
      const label = typeof page.getLabel === 'function' ? String(page.getLabel() || '').trim() : '';
      labels.push({ idx: i, label });
    } catch {
      labels.push({ idx: i, label: '' });
    } finally {
      page.destroy();
    }
  }

  // Prefer the transition into plain Arabic "1" (especially after prefixed labels like C1..C4 or roman i..xxiv)
  for (let i = 0; i < labels.length; i++) {
    const cur = labels[i].label;
    if (cur !== '1') continue;
    const prev = i > 0 ? labels[i - 1].label : '';
    const next = i + 1 < labels.length ? labels[i + 1].label : '';
    const looksSequential = next === '' || next === '2';
    if (looksSequential && (i === 0 || prev !== '1')) {
      return i; // pdfPage (1-indexed) = printedPage + i
    }
  }
  return null;
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'into', 'over', 'under',
  'about', 'chapter', 'unit', 'part', 'section', 'introduction', 'overview', 'of', 'in', 'to', 'a', 'an', 'on', 'at', 'by', 'or', 'as', 'is',
]);

function extractEntryMatchSignals(title: string): { chapterNum: number | null; keywords: string[]; corePhrase: string } {
  const cleaned = String(title || '').replace(/\s+/g, ' ').trim();
  const chMatch = cleaned.match(/^(?:chapter|ch\.?)\s*(\d+)\b[:.\s-]*(.*)$/i) || cleaned.match(/^(\d{1,2})(?:[.:]\s+|\s+)(.*)$/);
  const chapterNum = chMatch ? Number(chMatch[1]) : null;
  const remainder = chMatch && chMatch[2] ? chMatch[2].trim() : cleaned;
  const tokens = tokenizeForMatching(remainder);
  const keywords = Array.from(new Set(tokens.filter((t) => t.length >= 3 && !STOPWORDS.has(t)))).slice(0, 8);
  return {
    chapterNum: Number.isFinite(chapterNum) ? chapterNum : null,
    keywords,
    corePhrase: remainder.toLowerCase().replace(/[^a-z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim(),
  };
}

/**
 * Verifies `offset = actualPdfPageIndex - printedPage` (1-indexed: `pdfPage = printedPage + offset`)
 * by matching 2–4 composed/draft TOC entries against actual page headings/text.
 * `/PageLabels` (`labelPrior`) is strictly a weak tie-breaker and never overrides content consensus.
 */
export function verifyOffsetFromContent(
  entries: Array<{ title: string; printedPage: number }>,
  pageTexts: string[],
  labelPrior: number | null = null,
  opts?: { searchWindow?: number; tocPageNums?: number[] }
): OffsetVerificationResult {
  const pageCount = pageTexts.length;
  const tocSet = new Set<number>(opts?.tocPageNums || []);

  // Pick up to 4 clean non-back-matter entries spread near the beginning of the book
  const candidates = entries
    .filter(
      (e) =>
        e &&
        typeof e.title === 'string' &&
        e.title.trim().length >= 2 &&
        Number.isFinite(Number(e.printedPage)) &&
        Number(e.printedPage) >= 1 &&
        !BACK_MATTER_RE.test(e.title.trim()) &&
        !/^(?:contents|table of contents|preface|copyright|dedication|cover)/i.test(e.title.trim())
    )
    .slice(0, 4);

  if (candidates.length === 0 || pageCount === 0) {
    return {
      offset: labelPrior ?? 0,
      confidence: 'unverified',
      labelPrior,
      matchedEntries: [],
    };
  }

  const maxWindow = opts?.searchWindow ?? Math.min(120, Math.max(40, Math.floor(pageCount * 0.6)));
  const minOffset = -10;
  const maxOffset = Math.min(maxWindow, Math.max(20, pageCount - 1));

  // Precompute heading & top-body normalized strings per page once
  const pageMeta = pageTexts.map((raw, i) => {
    const text = String(raw || '');
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.replace(/\s+/g, ' ').trim())
      .filter(Boolean);
    const headingText = lines.slice(0, 10).join(' ').toLowerCase();
    const topBody = text.slice(0, 1600).toLowerCase();
    const headingTokens = new Set(tokenizeForMatching(headingText));
    const bodyTokens = new Set(tokenizeForMatching(topBody));
    const looksLikeToc =
      tocSet.has(i + 1) ||
      (/\btable\s+of\s+contents\b|\bbrief\s+contents\b|\bdetailed\s+contents\b/i.test(headingText) &&
        (text.match(/\.{2,}\s*\d{1,4}/g)?.length || 0) >= 2) ||
      (lines.filter((l) => /(?:\.{2,}|\s{2,})\d{1,4}\s*$/.test(l)).length >= 5);
    return { pageNum: i + 1, lines, headingText, topBody, headingTokens, bodyTokens, looksLikeToc };
  });

  const scoreEntryOnPage = (
    sig: ReturnType<typeof extractEntryMatchSignals>,
    page: (typeof pageMeta)[number]
  ): number => {
    if (page.looksLikeToc) return 0; // Never let a TOC page match its own chapter heading!
    if (page.topBody.length < 10) return 0;

    let score = 0;
    const headNorm = page.headingText.replace(/[^a-z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim();
    const bodyNorm = page.topBody.replace(/[^a-z0-9\s]+/g, ' ').replace(/\s+/g, ' ').trim();

    // Explicit "Chapter N" heading line check
    if (sig.chapterNum !== null) {
      const chRe = new RegExp(`\\b(?:chapter|ch\\.?)\\s*${sig.chapterNum}\\b`, 'i');
      const numLeadRe = new RegExp(`^\\s*${sig.chapterNum}\\s*(?:[.:]|$)`, 'i');
      if (page.lines.slice(0, 8).some((l) => chRe.test(l))) {
        score += 3.5;
      } else if (page.lines.slice(0, 4).some((l) => numLeadRe.test(l))) {
        score += 1.5;
      }
    }

    // Core phrase match
    if (sig.corePhrase.length >= 5) {
      if (headNorm.includes(sig.corePhrase)) score += 4.5;
      else if (bodyNorm.includes(sig.corePhrase)) score += 2.2;
    }

    // Keyword overlap in headings (weighted stronger) and top body
    if (sig.keywords.length > 0) {
      let headHits = 0;
      let bodyHits = 0;
      for (const kw of sig.keywords) {
        if (page.headingTokens.has(kw)) headHits += 1;
        else if (page.bodyTokens.has(kw)) bodyHits += 1;
      }
      score += (headHits / sig.keywords.length) * 3.0;
      score += (bodyHits / sig.keywords.length) * 1.2;
    }

    return Number(score.toFixed(3));
  };

  // Tally content score per candidate offset
  const offsetTotals = new Map<
    number,
    { totalScore: number; strongHits: number; evidence: OffsetMatchEvidence[] }
  >();

  for (const entry of candidates) {
    const sig = extractEntryMatchSignals(entry.title);
    const printedPage = Math.floor(Number(entry.printedPage));
    const perOffsetScores: Array<{ offset: number; pdfPage: number; score: number }> = [];

    for (let delta = minOffset; delta <= maxOffset; delta++) {
      const pdfPage = printedPage + delta;
      if (pdfPage < 1 || pdfPage > pageCount) continue;
      const sc = scoreEntryOnPage(sig, pageMeta[pdfPage - 1]);
      if (sc >= 2.0) {
        perOffsetScores.push({ offset: delta, pdfPage, score: sc });
      }
    }

    for (const hit of perOffsetScores) {
      const cur = offsetTotals.get(hit.offset) || { totalScore: 0, strongHits: 0, evidence: [] };
      cur.totalScore += hit.score;
      if (hit.score >= 3.0) cur.strongHits += 1;
      cur.evidence.push({
        title: entry.title,
        printedPage,
        expectedPdfPage: printedPage + hit.offset,
        matchedPdfPage: hit.pdfPage,
        score: hit.score,
      });
      offsetTotals.set(hit.offset, cur);
    }
  }

  let bestOffset: number | null = null;
  let bestScore = -1;
  let bestStrongHits = 0;
  let bestEvidence: OffsetMatchEvidence[] = [];

  for (const [offset, info] of offsetTotals.entries()) {
    const adjusted = info.totalScore + (labelPrior !== null && offset === labelPrior ? 0.05 : 0);
    if (adjusted > bestScore) {
      bestScore = adjusted;
      bestOffset = offset;
      bestStrongHits = info.strongHits;
      bestEvidence = info.evidence;
    }
  }

  // Prevent running headers on chapter continuation pages (start + 1) from beating the true chapter opener page:
  // If `bestOffset - 1` also has solid multi-entry heading consensus, prefer the earlier opener page.
  if (bestOffset !== null) {
    const prevInfo = offsetTotals.get(bestOffset - 1);
    if (
      prevInfo &&
      prevInfo.strongHits >= 2 &&
      prevInfo.evidence.length >= bestEvidence.length - 1 &&
      bestScore - prevInfo.totalScore <= 2.2
    ) {
      bestOffset = bestOffset - 1;
      bestScore = prevInfo.totalScore;
      bestStrongHits = prevInfo.strongHits;
      bestEvidence = prevInfo.evidence;
    }
  }

  // If the PDF's own /PageLabels prior itself has strong multi-entry heading consensus,
  // only override it when another offset wins decisively (and not via a +1 running-header bump).
  if (bestOffset !== null && labelPrior !== null && bestOffset !== labelPrior) {
    const labelInfo = offsetTotals.get(labelPrior);
    if (labelInfo && labelInfo.strongHits >= 2 && labelInfo.evidence.length >= 2) {
      const margin = bestScore - labelInfo.totalScore;
      const isNextPageHeader = bestOffset === labelPrior + 1;
      if (margin <= (isNextPageHeader ? 3.5 : 2.0)) {
        bestOffset = labelPrior;
        bestScore = labelInfo.totalScore;
        bestStrongHits = labelInfo.strongHits;
        bestEvidence = labelInfo.evidence;
      }
    }
  }

  if (bestOffset === null || bestEvidence.length === 0) {
    return {
      offset: labelPrior ?? 0,
      confidence: 'unverified',
      labelPrior,
      matchedEntries: [],
    };
  }

  const uniqueMatched = bestEvidence.length;
  let confidence: OffsetVerificationResult['confidence'] = 'low';
  if (uniqueMatched >= 2 && bestStrongHits >= 2) confidence = 'high';
  else if (uniqueMatched >= 2 || (bestStrongHits >= 1 && bestScore >= 4.5)) confidence = 'medium';

  return {
    offset: bestOffset,
    confidence,
    labelPrior,
    matchedEntries: bestEvidence,
  };
}

export function buildChapterSpansFromStarts(
  starts: ChapterStartInput[],
  pageCount: number,
  fallbackTitle = 'Uploaded PDF',
  stopBeforePage?: number
): ParsedChapterSpan[] {
  const clean = starts
    .filter((s) => s.included !== false)
    .map((s) => {
      const pageStart = Math.max(1, Math.min(pageCount, Math.floor(Number(s.pageStart) || 1)));
      const rawEnd =
        s.pageEnd !== undefined && s.pageEnd !== null && Number.isFinite(Number(s.pageEnd))
          ? Math.floor(Number(s.pageEnd))
          : undefined;
      const pageEnd = rawEnd !== undefined ? Math.max(pageStart, Math.min(pageCount, rawEnd)) : undefined;
      return {
        title: String(s.title || '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Chapter',
        pageStart,
        pageEnd,
        printedPage:
          s.printedPage !== undefined && s.printedPage !== null && Number.isFinite(Number(s.printedPage))
            ? Math.floor(Number(s.printedPage))
            : null,
        source: s.source,
      };
    })
    .sort((a, b) => a.pageStart - b.pageStart);

  // Deduplicate identical start pages (preserving an explicit pageEnd if provided)
  const deduped: Array<{
    title: string;
    pageStart: number;
    pageEnd?: number;
    printedPage: number | null;
    source?: 'bookmark' | 'toc' | 'llm' | 'manual';
  }> = [];
  for (const item of clean) {
    if (!deduped.length || deduped[deduped.length - 1].pageStart !== item.pageStart) {
      deduped.push(item);
    } else if (item.pageEnd !== undefined && deduped[deduped.length - 1].pageEnd === undefined) {
      deduped[deduped.length - 1].pageEnd = item.pageEnd;
    }
  }

  if (!deduped.length) {
    return [
      {
        index: 0,
        chapterId: slugifyChapterId(0, fallbackTitle),
        title: `Chapter 1 (${fallbackTitle})`,
        pageStart: 1,
        pageEnd: pageCount,
        included: true,
      },
    ];
  }

  const safeCap =
    typeof stopBeforePage === 'number' && Number.isFinite(stopBeforePage) && stopBeforePage > 1
      ? Math.min(pageCount, Math.floor(stopBeforePage) - 1)
      : pageCount;

  const spans: ParsedChapterSpan[] = [];
  for (let i = 0; i < deduped.length; i++) {
    const start = deduped[i].pageStart;
    const explicitEnd = deduped[i].pageEnd;
    const nextStart = i + 1 < deduped.length ? deduped[i + 1].pageStart : safeCap + 1;
    let end: number;
    if (explicitEnd !== undefined) {
      end = Math.max(start, Math.min(pageCount, explicitEnd));
    } else {
      end = Math.max(start, Math.min(pageCount, nextStart - 1));
    }
    spans.push({
      index: i,
      chapterId: slugifyChapterId(i, deduped[i].title),
      title: deduped[i].title,
      pageStart: start,
      pageEnd: end,
      printedPage: deduped[i].printedPage,
      included: true,
      source: deduped[i].source,
    });
  }
  return spans;
}

export interface PdfSheetLayoutOptions {
  pagesPerSheet?: 1 | 2;
  anchorPdfPage?: number | null;
  anchorPrintedPage?: number | null;
  anchorSide?: 'left' | 'right';
}

export function computePdfSheetFromBookPage(
  printedPage: number,
  pageOffset: number,
  layout?: PdfSheetLayoutOptions
): number {
  const pagesPerSheet = layout?.pagesPerSheet === 2 ? 2 : 1;
  if (
    pagesPerSheet === 2 &&
    Number.isFinite(Number(layout?.anchorPdfPage)) &&
    Number.isFinite(Number(layout?.anchorPrintedPage))
  ) {
    const anchorSheet = Math.floor(Number(layout!.anchorPdfPage));
    const anchorBook = Math.floor(Number(layout!.anchorPrintedPage));
    const leftBookOnAnchor = layout?.anchorSide === 'right' ? anchorBook - 1 : anchorBook;
    return anchorSheet + Math.floor((printedPage - leftBookOnAnchor) / 2);
  }
  const offset = Number.isFinite(Number(pageOffset)) ? Math.floor(Number(pageOffset)) : 0;
  return printedPage + offset;
}

/**
 * Converts confirmed/editable chapter rows into deterministic 1-indexed PDF chapter spans.
 * Supports both standard 1-up PDFs and 2-up spreads (2 printed book pages per PDF sheet).
 */
export function buildConfirmedChapterSpans(
  entries: ManualTocEntry[],
  pageOffset: number,
  pageCount: number,
  layout?: PdfSheetLayoutOptions
): ParsedChapterSpan[] {
  const offset = Number.isFinite(Number(pageOffset)) ? Math.floor(Number(pageOffset)) : 0;
  const converted: ChapterStartInput[] = [];

  for (const raw of entries) {
    if (raw?.included === false) continue;

    const chLabelRaw = String(raw?.title ?? raw?.chapter ?? '').replace(/\s+/g, ' ').trim();
    const hasDirectStart =
      raw?.pageStart !== undefined && raw?.pageStart !== null && String(raw.pageStart).trim() !== '';
    const hasTocStart =
      raw?.tocStart !== undefined && raw?.tocStart !== null && String(raw.tocStart).trim() !== '';

    let pdfStart: number;
    let printedPage: number | null = null;
    if (hasTocStart) {
      const tocStart = Math.floor(Number(raw.tocStart));
      if (!Number.isFinite(tocStart)) continue;
      printedPage = tocStart;
      pdfStart = computePdfSheetFromBookPage(tocStart, offset, layout);
      if (pdfStart < 1 || pdfStart > pageCount) {
        throw new Error(
          `Chapter "${chLabelRaw || '?'}" start page ${tocStart} (PDF page ${pdfStart}) is outside 1–${pageCount}. Adjust the PDF page sync or start page.`
        );
      }
    } else if (hasDirectStart) {
      pdfStart = Math.floor(Number(raw.pageStart));
      if (!Number.isFinite(pdfStart) || pdfStart < 1 || pdfStart > pageCount) {
        throw new Error(
          `Chapter "${chLabelRaw || '?'}" PDF start page ${raw.pageStart} is outside 1–${pageCount}.`
        );
      }
      printedPage =
        raw.printedPage !== undefined && raw.printedPage !== null && Number.isFinite(Number(raw.printedPage))
          ? Math.floor(Number(raw.printedPage))
          : null;
    } else {
      continue;
    }

    let pdfEnd: number | undefined;
    if (raw?.tocEnd !== undefined && raw?.tocEnd !== null && String(raw.tocEnd).trim() !== '') {
      const tocEnd = Math.floor(Number(raw.tocEnd));
      if (!Number.isFinite(tocEnd)) {
        throw new Error(`Chapter "${chLabelRaw || '?'}" end page is invalid.`);
      }
      if (printedPage !== null && tocEnd < printedPage) {
        throw new Error(
          `Chapter "${chLabelRaw || '?'}" end page (${tocEnd}) cannot be before start page (${printedPage}).`
        );
      }
      pdfEnd = Math.min(pageCount, computePdfSheetFromBookPage(tocEnd, offset, layout));
      if (pdfEnd < pdfStart) {
        throw new Error(`Chapter "${chLabelRaw || '?'}" computed end page cannot be before start page.`);
      }
    } else if (raw?.pageEnd !== undefined && raw?.pageEnd !== null && String(raw.pageEnd).trim() !== '') {
      const explicitEnd = Math.floor(Number(raw.pageEnd));
      if (!Number.isFinite(explicitEnd)) {
        throw new Error(`Chapter "${chLabelRaw || '?'}" end page is invalid.`);
      }
      if (explicitEnd < pdfStart) {
        throw new Error(
          `Chapter "${chLabelRaw || '?'}" end page (${explicitEnd}) cannot be before start page (${pdfStart}).`
        );
      }
      pdfEnd = Math.min(pageCount, explicitEnd);
    }

    const title = chLabelRaw
      ? /^\d+$/.test(chLabelRaw)
        ? `Chapter ${chLabelRaw}`
        : chLabelRaw.slice(0, 120)
      : `Chapter ${converted.length + 1}`;

    converted.push({ title, pageStart: pdfStart, pageEnd: pdfEnd, printedPage, included: true, source: 'manual' });
  }

  if (!converted.length) {
    throw new Error('Select at least one chapter with a valid starting page.');
  }

  return buildChapterSpansFromStarts(converted, pageCount);
}

/**
 * Legacy alias for manual TOC rows using printed page numbers + offset.
 */
export function buildManualTocChapters(
  entries: ManualTocEntry[],
  pageOffset: number,
  pageCount: number
): ParsedChapterSpan[] {
  return buildConfirmedChapterSpans(entries, pageOffset, pageCount);
}

export function buildHeuristicChunkChapters(pageCount: number, pageTexts: string[], fallbackTitle = 'Uploaded PDF'): ParsedChapterSpan[] {
  const chunkSize = pageCount <= 35 ? pageCount : 28;
  const spans: ParsedChapterSpan[] = [];
  let cursor = 1;
  let idx = 0;
  while (cursor <= pageCount) {
    const end = Math.min(pageCount, cursor + chunkSize - 1);
    const firstText = pageTexts[cursor - 1] || '';
    const headingMatch = firstText.match(/\b(chapter\s+\d+[^.\n]{0,55})/i);
    const title = headingMatch
      ? headingMatch[1].trim()
      : pageCount <= 35
      ? `Chapter 1 (${fallbackTitle})`
      : `Chapter ${idx + 1}`;
    spans.push({
      index: idx,
      chapterId: slugifyChapterId(idx, title),
      title,
      pageStart: cursor,
      pageEnd: end,
      included: true,
    });
    cursor = end + 1;
    idx += 1;
  }
  return spans;
}

/**
 * Extracts text and precise reading-order word bounding boxes from a single MuPDF page.
 */
export function extractPageWordsAndText(page: mupdf.Page, pageNum: number): { text: string; wordIndex: PageWordIndex } {
  const bounds = page.getBounds(); // [x0, y0, x1, y1]
  const width = Math.max(1, Number(bounds[2]) - Number(bounds[0]));
  const height = Math.max(1, Number(bounds[3]) - Number(bounds[1]));
  const ox = Number(bounds[0]) || 0;
  const oy = Number(bounds[1]) || 0;

  const st = page.toStructuredText('preserve-whitespace');
  const words: NormalizedWordBox[] = [];
  const linesText: string[] = [];

  let curWord = '';
  let wx0 = Infinity;
  let wy0 = Infinity;
  let wx1 = -Infinity;
  let wy1 = -Infinity;
  let curLine = '';

  const flushWord = () => {
    const trimmed = curWord.trim();
    if (trimmed && Number.isFinite(wx0) && Number.isFinite(wx1) && wx1 >= wx0 && wy1 >= wy0) {
      const nx0 = Math.max(0, Math.min(1, (wx0 - ox) / width));
      const ny0 = Math.max(0, Math.min(1, (wy0 - oy) / height));
      const nx1 = Math.max(nx0, Math.min(1, (wx1 - ox) / width));
      const ny1 = Math.max(ny0, Math.min(1, (wy1 - oy) / height));
      words.push([
        trimmed,
        Number(nx0.toFixed(4)),
        Number(ny0.toFixed(4)),
        Number(nx1.toFixed(4)),
        Number(ny1.toFixed(4)),
      ]);
    }
    curWord = '';
    wx0 = Infinity;
    wy0 = Infinity;
    wx1 = -Infinity;
    wy1 = -Infinity;
  };

  try {
    st.walk({
      beginLine() {
        curLine = '';
      },
      onChar(c: string, _origin: unknown, _font: unknown, _size: unknown, quad: number[]) {
        curLine += c;
        if (/\s/.test(c)) {
          flushWord();
          return;
        }
        if (Array.isArray(quad) && quad.length >= 8) {
          const xs = [quad[0], quad[2], quad[4], quad[6]];
          const ys = [quad[1], quad[3], quad[5], quad[7]];
          wx0 = Math.min(wx0, ...xs);
          wx1 = Math.max(wx1, ...xs);
          wy0 = Math.min(wy0, ...ys);
          wy1 = Math.max(wy1, ...ys);
        }
        curWord += c;
      },
      endLine() {
        flushWord();
        const cleaned = curLine.replace(/\s+/g, ' ').trim();
        if (cleaned) linesText.push(cleaned);
      },
    });
    flushWord();
  } finally {
    st.destroy();
  }

  return {
    text: linesText.join('\n').trim(),
    wordIndex: { pageNum, width, height, words },
  };
}

/**
 * Inspects an uploaded PDF using MuPDF.js WASM, running the 3-fold TOC discovery
 * (Fold 1 bookmarks, Fold 2 hard-filtered TOC page scan, Fold 3 draft TOC extractor)
 * plus weak `/PageLabels` prior and content-verified offset detection.
 */
export async function inspectPdfBuffer(buffer: Buffer, fallbackTitle = 'Uploaded PDF'): Promise<PdfInspectionResult> {
  if (!isValidPdfMagic(buffer)) {
    throw new Error('File does not appear to be a valid PDF.');
  }
  if (buffer.byteLength > MAX_PDF_BYTES) {
    throw new Error(`PDF exceeds the ${Math.round(MAX_PDF_BYTES / 1024 / 1024)} MB upload limit.`);
  }

  let doc: mupdf.Document;
  try {
    doc = mupdf.Document.openDocument(new Uint8Array(buffer), 'application/pdf');
    if (doc.needsPassword()) {
      doc.destroy();
      throw new Error('Password-encrypted PDFs are not supported. Upload an unencrypted PDF.');
    }
  } catch (err) {
    const msg = (err as Error)?.message || '';
    if (msg.includes('Password-encrypted')) throw err;
    throw new Error('Could not open PDF. Make sure the file is valid and not corrupted.');
  }

  try {
    const pageCount = doc.countPages();
    if (pageCount < 1) throw new Error('PDF contains zero pages.');
    if (pageCount > MAX_PDF_PAGES) {
      throw new Error(`PDF exceeds the ${MAX_PDF_PAGES}-page limit.`);
    }

    const pageTexts: string[] = [];
    let nonEmptyTextPages = 0;
    let estimatedVisionPages = 0;

    for (let i = 0; i < pageCount; i++) {
      const page = doc.loadPage(i);
      try {
        const st = page.toStructuredText('preserve-whitespace');
        let text = '';
        try {
          text = st.asText().replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
        } finally {
          st.destroy();
        }
        pageTexts.push(text);
        if (text.length >= 60) nonEmptyTextPages += 1;
        if (/\b(figure|fig\.|table|diagram|graph|plot|equation)\b/i.test(text) || text.length < 160) {
          estimatedVisionPages += 1;
        }
      } finally {
        page.destroy();
      }
    }

    const isScannedLikely = nonEmptyTextPages < Math.max(1, Math.floor(pageCount * 0.25));
    if (isScannedLikely) estimatedVisionPages = pageCount;

    // Weak prior ONLY from /PageLabels (never trusted alone)
    const labelOffsetPrior = getPageLabelPrior(doc, pageCount);

    // Fold 1: Embedded bookmarks/outline
    const bookmarks = extractBookmarkFold(doc, pageCount);
    const { starts: bookmarkStarts, stopBeforePage } = extractBookmarkSpans(doc, pageCount);

    // Fold 2: Hard-filter front-matter TOC pages with continuation & stop streak
    const tocCandidates = scanTocCandidatePages(pageTexts, 35);

    // Fold 3: Quick heuristic draft TOC over detected TOC pages
    const draftToc = extractDraftTocEntries(tocCandidates);

    // Content-verify offset against actual page headings/text
    const offsetVerification = verifyOffsetFromContent(
      draftToc.map((d) => ({ title: d.title, printedPage: d.printedPage })),
      pageTexts,
      labelOffsetPrior,
      { tocPageNums: tocCandidates.map((p) => p.pageNum) }
    );
    const detectedPageOffset = offsetVerification.offset;

    let tocSource: TocSource = 'chunk_fallback';
    let needsTocFallback = false;
    let chapters: ParsedChapterSpan[];

    const avgSpan = bookmarkStarts.length > 0 ? pageCount / bookmarkStarts.length : pageCount;
    const bookmarksLookGood =
      (bookmarkStarts.length >= 2 && avgSpan >= 4 && avgSpan <= 120) ||
      (pageCount <= 40 && bookmarkStarts.length >= 1);

    const draftChaptersValid = draftToc.filter((d) => {
      const pdfPage = d.printedPage + detectedPageOffset;
      return pdfPage >= 1 && pdfPage <= pageCount && !BACK_MATTER_RE.test(d.title);
    });

    if (bookmarksLookGood) {
      chapters = buildChapterSpansFromStarts(
        bookmarkStarts.map((b) => ({
          title: b.title,
          pageStart: b.pageStart,
          printedPage: Math.max(1, b.pageStart - detectedPageOffset),
          included: true,
          source: 'bookmark' as const,
        })),
        pageCount,
        fallbackTitle,
        stopBeforePage
      );
      tocSource = 'bookmarks';
      needsTocFallback = false;
    } else if (draftChaptersValid.length >= 2 && offsetVerification.confidence !== 'unverified') {
      const stopDraft = draftToc.find((d) => BACK_MATTER_RE.test(d.title) && d.printedPage + detectedPageOffset > draftChaptersValid[draftChaptersValid.length - 1].printedPage + detectedPageOffset);
      chapters = buildChapterSpansFromStarts(
        draftChaptersValid.map((d) => ({
          title: d.title,
          pageStart: d.printedPage + detectedPageOffset,
          printedPage: d.printedPage,
          included: true,
          source: 'toc' as const,
        })),
        pageCount,
        fallbackTitle,
        stopDraft ? stopDraft.printedPage + detectedPageOffset : undefined
      );
      tocSource = 'draft_heuristic';
      needsTocFallback = true;
    } else {
      chapters = buildHeuristicChunkChapters(pageCount, pageTexts, fallbackTitle);
      tocSource = 'chunk_fallback';
      needsTocFallback = (tocCandidates.length > 0 || pageCount > 35) && !isScannedLikely;
    }

    const needsTocComposition = !isScannedLikely && (bookmarks.length > 0 || tocCandidates.length > 0 || draftToc.length > 0);

    return {
      pageCount,
      estimatedVisionPages,
      isScannedLikely,
      tocSource,
      needsTocFallback,
      needsTocComposition,
      detectedPageOffset,
      labelOffsetPrior,
      offsetVerification,
      bookmarks,
      tocCandidates,
      draftToc,
      chapters,
      pageTexts,
    };
  } finally {
    doc.destroy();
  }
}

/**
 * Renders a deterministic ordered range of PDF pages into medium-res WebP images
 * plus normalized reading-order word/bbox JSON indexes, releasing WASM memory per page.
 */
export async function renderChapterPagesFromPdf(
  pdfBuffer: Buffer,
  pageStart: number,
  pageEnd: number,
  opts?: { maxWidth?: number; quality?: number }
): Promise<RenderedChapterPage[]> {
  const maxWidth = opts?.maxWidth ?? WEBP_MAX_WIDTH;
  const quality = opts?.quality ?? WEBP_QUALITY;
  const doc = mupdf.Document.openDocument(new Uint8Array(pdfBuffer), 'application/pdf');
  const results: RenderedChapterPage[] = [];

  try {
    const total = doc.countPages();
    const safeStart = Math.max(1, Math.min(total, pageStart));
    const safeEnd = Math.max(safeStart, Math.min(total, pageEnd));

    for (let pageNum = safeStart; pageNum <= safeEnd; pageNum++) {
      const page = doc.loadPage(pageNum - 1);
      try {
        const bounds = page.getBounds();
        const ptW = Math.max(1, Number(bounds[2]) - Number(bounds[0]));
        const ptH = Math.max(1, Number(bounds[3]) - Number(bounds[1]));
        const scale = Math.max(0.75, Math.min(2.25, maxWidth / ptW));

        const { text, wordIndex } = extractPageWordsAndText(page, pageNum);
        const needsVision =
          /\b(figure|fig\.|table|diagram|graph|plot|equation)\b/i.test(text) || text.length < 160;

        const pix = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false, true);
        let webpBuffer: Buffer;
        let outWidth = pix.getWidth();
        let outHeight = pix.getHeight();
        try {
          const raw = Buffer.from(pix.getPixels());
          const sharpImg = sharp(raw, {
            raw: {
              width: outWidth,
              height: outHeight,
              channels: pix.getNumberOfComponents() as 3 | 4,
            },
          });
          if (outWidth > maxWidth) {
            const resized = await sharpImg
              .resize({ width: maxWidth, withoutEnlargement: true })
              .webp({ quality, effort: 4 })
              .toBuffer({ resolveWithObject: true });
            webpBuffer = resized.data;
            outWidth = resized.info.width;
            outHeight = resized.info.height;
          } else {
            const encoded = await sharpImg
              .webp({ quality, effort: 4 })
              .toBuffer({ resolveWithObject: true });
            webpBuffer = encoded.data;
            outWidth = encoded.info.width;
            outHeight = encoded.info.height;
          }
        } finally {
          pix.destroy();
        }

        results.push({
          pageNum,
          width: outWidth,
          height: outHeight,
          webpBuffer,
          wordIndex,
          textContent: text,
          needsVision,
        });
      } finally {
        page.destroy();
      }
    }
  } finally {
    doc.destroy();
  }

  return results;
}

/**
 * Helper to load a stored page's word/bbox JSON index safely from ObjectStore.
 */
export async function loadPageWordIndex(
  objectStore: ObjectStore,
  bboxIndexKey: string | null | undefined
): Promise<PageWordIndex | null> {
  if (!bboxIndexKey || !objectStore.exists(bboxIndexKey)) return null;
  try {
    const raw = await objectStore.getBuffer(bboxIndexKey);
    const parsed = JSON.parse(raw.toString('utf8')) as PageWordIndex;
    if (!parsed || !Array.isArray(parsed.words)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function unionWordBoxes(slice: NormalizedWordBox[]): [number, number, number, number] {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const w of slice) {
    x0 = Math.min(x0, w[1]);
    y0 = Math.min(y0, w[2]);
    x1 = Math.max(x1, w[3]);
    y1 = Math.max(y1, w[4]);
  }
  const padX = 0.006;
  const padY = 0.004;
  const bx = Math.max(0, x0 - padX);
  const by = Math.max(0, y0 - padY);
  const bw = Math.max(0.01, Math.min(1 - bx, x1 - x0 + padX * 2));
  const bh = Math.max(0.01, Math.min(1 - by, y1 - y0 + padY * 2));
  return [
    Number(bx.toFixed(4)),
    Number(by.toFixed(4)),
    Number(bw.toFixed(4)),
    Number(bh.toFixed(4)),
  ];
}

interface MergedWord {
  token: string;
  rawWords: NormalizedWordBox[];
}

function preparePageWords(page: PageWordIndex): MergedWord[] {
  const out: MergedWord[] = [];
  for (let i = 0; i < page.words.length; i++) {
    const w = page.words[i];
    const text = String(w[0] || '');
    if (text.endsWith('-') && i + 1 < page.words.length) {
      const next = page.words[i + 1];
      const joined = normalizeTextToken(`${text.slice(0, -1)}${String(next[0] || '')}`);
      if (joined) {
        out.push({ token: joined, rawWords: [w, next] });
        i += 1;
        continue;
      }
    }
    const tok = normalizeTextToken(text);
    if (tok) {
      out.push({ token: tok, rawWords: [w] });
    }
  }
  return out;
}

function findExactOnPage(
  page: PageWordIndex,
  queryTokens: string[]
): { slice: NormalizedWordBox[]; excerpt: string } | null {
  if (queryTokens.length < 2) return null;
  const prepared = preparePageWords(page);
  if (prepared.length < queryTokens.length) return null;
  for (let i = 0; i <= prepared.length - queryTokens.length; i++) {
    let ok = true;
    for (let j = 0; j < queryTokens.length; j++) {
      if (prepared[i + j].token !== queryTokens[j]) {
        ok = false;
        break;
      }
    }
    if (ok) {
      const slice = prepared.slice(i, i + queryTokens.length).flatMap((p) => p.rawWords);
      return { slice, excerpt: slice.map((w) => w[0]).join(' ') };
    }
  }
  return null;
}

function findFuzzyOnPage(
  page: PageWordIndex,
  queryTokens: string[],
  minScore: number
): { slice: NormalizedWordBox[]; excerpt: string; score: number } | null {
  if (queryTokens.length < 2) return null;
  const prepared = preparePageWords(page);
  if (prepared.length < 2) return null;
  const querySet = new Set(queryTokens);
  const winMin = Math.max(2, queryTokens.length - 2);
  const winMax = Math.min(prepared.length, queryTokens.length + 3);

  let bestScore = 0;
  let bestStart = -1;
  let bestEnd = -1;

  for (let i = 0; i < prepared.length; i++) {
    if (!querySet.has(prepared[i].token)) continue;
    for (let len = winMin; len <= winMax && i + len <= prepared.length; len++) {
      const winSet = new Set<string>();
      let hits = 0;
      for (let j = i; j < i + len; j++) {
        const tok = prepared[j].token;
        if (!tok) continue;
        if (!winSet.has(tok) && querySet.has(tok)) hits += 1;
        winSet.add(tok);
      }
      const union = querySet.size + winSet.size - hits;
      const jaccard = union > 0 ? hits / union : 0;
      const coverage = hits / querySet.size;
      const score = coverage * 0.65 + jaccard * 0.35;
      if (score > bestScore) {
        bestScore = score;
        bestStart = i;
        bestEnd = i + len;
      }
    }
  }

  if (bestScore >= minScore && bestStart >= 0 && bestEnd > bestStart) {
    const slice = prepared.slice(bestStart, bestEnd).flatMap((p) => p.rawWords);
    return { slice, excerpt: slice.map((w) => w[0]).join(' '), score: bestScore };
  }
  return null;
}

/**
 * Verifies a ~5-10 word verbatim `ref` anchor against the chapter's normalized
 * word/bbox index using a 3-tier strategy:
 *   1) Exact token match on `pageHint ± 2`
 *   2) Fuzzy sliding-window match on `pageHint ± 2` (>= 0.72)
 *   3) Chapter-wide exact, then fuzzy (>= 0.80)
 * Falls back cleanly to `pageHint` (or chapter start) when unmatched.
 */
export function verifyCitationRef(
  ref: string | undefined | null,
  pageHint: number | undefined | null,
  chapterPages: PageWordIndex[]
): CitationVerificationResult {
  const cleanRef = String(ref || '').replace(/\s+/g, ' ').trim();
  const fallbackPage =
    (typeof pageHint === 'number' && Number.isFinite(pageHint) && pageHint >= 1 ? Math.floor(pageHint) : null) ||
    chapterPages[0]?.pageNum ||
    1;

  if (!cleanRef || chapterPages.length === 0) {
    return { pageNum: fallbackPage, excerpt: cleanRef, verified: false };
  }

  const queryTokens = tokenizeForMatching(cleanRef);
  if (queryTokens.length < 2) {
    return { pageNum: fallbackPage, excerpt: cleanRef, verified: false };
  }

  const nearPages = chapterPages.filter((p) => Math.abs(p.pageNum - fallbackPage) <= 2);

  // Tier 1: Exact match near page_hint
  for (const page of nearPages) {
    const exact = findExactOnPage(page, queryTokens);
    if (exact) {
      return {
        pageNum: page.pageNum,
        bbox: unionWordBoxes(exact.slice),
        excerpt: exact.excerpt,
        verified: true,
      };
    }
  }

  // Tier 2: Fuzzy match near page_hint
  let bestNear: { pageNum: number; slice: NormalizedWordBox[]; excerpt: string; score: number } | null = null;
  for (const page of nearPages) {
    const fuzzy = findFuzzyOnPage(page, queryTokens, 0.72);
    if (fuzzy && (!bestNear || fuzzy.score > bestNear.score)) {
      bestNear = { pageNum: page.pageNum, ...fuzzy };
    }
  }
  if (bestNear) {
    return {
      pageNum: bestNear.pageNum,
      bbox: unionWordBoxes(bestNear.slice),
      excerpt: bestNear.excerpt,
      verified: true,
    };
  }

  // Tier 3: Chapter-wide exact, then stricter fuzzy
  const farPages = chapterPages.filter((p) => Math.abs(p.pageNum - fallbackPage) > 2);
  for (const page of farPages) {
    const exact = findExactOnPage(page, queryTokens);
    if (exact) {
      return {
        pageNum: page.pageNum,
        bbox: unionWordBoxes(exact.slice),
        excerpt: exact.excerpt,
        verified: true,
      };
    }
  }

  let bestFar: { pageNum: number; slice: NormalizedWordBox[]; excerpt: string; score: number } | null = null;
  for (const page of farPages) {
    const fuzzy = findFuzzyOnPage(page, queryTokens, 0.80);
    if (fuzzy && (!bestFar || fuzzy.score > bestFar.score)) {
      bestFar = { pageNum: page.pageNum, ...fuzzy };
    }
  }
  if (bestFar) {
    return {
      pageNum: bestFar.pageNum,
      bbox: unionWordBoxes(bestFar.slice),
      excerpt: bestFar.excerpt,
      verified: true,
    };
  }

  return {
    pageNum: fallbackPage,
    excerpt: cleanRef,
    verified: false,
  };
}
