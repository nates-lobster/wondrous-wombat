import * as mupdf from 'mupdf';
import sharp from 'sharp';
import type { ObjectStore } from './objectStore';

export const PDF_MAGIC_BYTES = Buffer.from('%PDF-');
export const MAX_PDF_BYTES =
  Math.max(10, Number(process.env.INGEST_MAX_PDF_MB || process.env.MAX_PDF_MB) || 150) * 1024 * 1024;
export const MAX_PDF_PAGES = Math.max(50, Number(process.env.INGEST_MAX_PDF_PAGES || process.env.MAX_PDF_PAGES) || 850);
export const WEBP_MAX_WIDTH = Math.max(640, Math.min(2048, Number(process.env.INGEST_WEBP_MAX_WIDTH) || 1152));
export const WEBP_QUALITY = Math.max(50, Math.min(95, Number(process.env.INGEST_WEBP_QUALITY) || 78));

export type TocSource = 'bookmarks' | 'llm_fallback' | 'chunk_fallback' | 'manual';

export interface ChapterStartInput {
  title: string;
  pageStart: number; // 1-indexed inclusive
  pageEnd?: number;  // optional explicit 1-indexed inclusive end page
}

export interface ManualTocEntry {
  chapter: string;
  tocStart: number;
  tocEnd?: number | null;
}

export interface ParsedChapterSpan {
  index: number;
  chapterId: string;
  title: string;
  pageStart: number; // 1-indexed inclusive PDF page
  pageEnd: number;   // 1-indexed inclusive PDF page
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
  detectedPageOffset: number; // pdfPage = printedTocPage + detectedPageOffset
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
 * Uses PDF Page Labels (when embedded by the publisher) to detect the offset between
 * printed textbook page numbers and 1-indexed PDF page numbers:
 *   pdfPage = printedTocPage + detectedPageOffset
 */
function detectPrintedPageOffset(doc: mupdf.Document, pageCount: number): number {
  const scanLimit = Math.min(pageCount, 80);
  for (let i = 0; i < scanLimit; i++) {
    const page = doc.loadPage(i);
    try {
      const label = typeof page.getLabel === 'function' ? String(page.getLabel() || '').trim() : '';
      if (label === '1') {
        // If printed page "1" is PDF page 25 (index 24), offset = 24
        return i;
      }
    } catch {
      // ignore pages without labels
    } finally {
      page.destroy();
    }
  }
  return 0;
}

export function buildChapterSpansFromStarts(
  starts: ChapterStartInput[],
  pageCount: number,
  fallbackTitle = 'Uploaded PDF',
  stopBeforePage?: number
): ParsedChapterSpan[] {
  const clean = starts
    .map((s) => {
      const pageStart = Math.max(1, Math.min(pageCount, Math.floor(Number(s.pageStart) || 1)));
      const rawEnd = s.pageEnd !== undefined && s.pageEnd !== null && Number.isFinite(Number(s.pageEnd))
        ? Math.floor(Number(s.pageEnd))
        : undefined;
      const pageEnd = rawEnd !== undefined ? Math.max(pageStart, Math.min(pageCount, rawEnd)) : undefined;
      return {
        title: String(s.title || '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Chapter',
        pageStart,
        pageEnd,
      };
    })
    .sort((a, b) => a.pageStart - b.pageStart);

  // Deduplicate identical start pages (preserving an explicit pageEnd if provided)
  const deduped: Array<{ title: string; pageStart: number; pageEnd?: number }> = [];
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
    });
  }
  return spans;
}

/**
 * Converts user-entered manual TOC rows (printed page numbers + optional end page + PDF page offset)
 * into deterministic 1-indexed PDF chapter spans. Rejects rows that fall completely out of range.
 */
export function buildManualTocChapters(
  entries: ManualTocEntry[],
  pageOffset: number,
  pageCount: number
): ParsedChapterSpan[] {
  const offset = Number.isFinite(Number(pageOffset)) ? Math.floor(Number(pageOffset)) : 0;
  const converted: ChapterStartInput[] = [];

  for (const raw of entries) {
    const chLabelRaw = String(raw?.chapter ?? '').replace(/\s+/g, ' ').trim();
    const tocStart = Math.floor(Number(raw?.tocStart));
    if (!Number.isFinite(tocStart)) continue;
    const pdfStart = tocStart + offset;
    if (pdfStart < 1 || pdfStart > pageCount) {
      throw new Error(
        `Chapter "${chLabelRaw || '?'}" start page ${tocStart} (PDF page ${pdfStart}) is outside 1–${pageCount}. Adjust the PDF page offset or start page.`
      );
    }

    let pdfEnd: number | undefined;
    if (raw?.tocEnd !== undefined && raw?.tocEnd !== null && String(raw.tocEnd).trim() !== '') {
      const tocEnd = Math.floor(Number(raw.tocEnd));
      if (!Number.isFinite(tocEnd)) {
        throw new Error(`Chapter "${chLabelRaw || '?'}" end page is invalid.`);
      }
      if (tocEnd < tocStart) {
        throw new Error(`Chapter "${chLabelRaw || '?'}" end page (${tocEnd}) cannot be before start page (${tocStart}).`);
      }
      pdfEnd = Math.min(pageCount, tocEnd + offset);
    }

    const title = chLabelRaw
      ? /^\d+$/.test(chLabelRaw)
        ? `Chapter ${chLabelRaw}`
        : chLabelRaw.slice(0, 120)
      : `Chapter ${converted.length + 1}`;

    converted.push({ title, pageStart: pdfStart, pageEnd: pdfEnd });
  }

  if (!converted.length) {
    throw new Error('Add at least one chapter with a valid starting page.');
  }

  return buildChapterSpansFromStarts(converted, pageCount);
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
 * Inspects an uploaded PDF using MuPDF.js WASM to gather page count, real bookmark
 * outline chapters, extracted page text, and whether a cheap LLM TOC fallback should run.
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

    const detectedPageOffset = detectPrintedPageOffset(doc, pageCount);
    const { starts: bookmarkStarts, stopBeforePage } = extractBookmarkSpans(doc, pageCount);
    let tocSource: TocSource = 'bookmarks';
    let needsTocFallback = false;
    let chapters: ParsedChapterSpan[];

    const avgSpan = bookmarkStarts.length > 0 ? pageCount / bookmarkStarts.length : pageCount;
    const bookmarksLookGood =
      (bookmarkStarts.length >= 2 && avgSpan >= 4 && avgSpan <= 120) ||
      (pageCount <= 40 && bookmarkStarts.length >= 1);

    if (bookmarksLookGood) {
      chapters = buildChapterSpansFromStarts(bookmarkStarts, pageCount, fallbackTitle, stopBeforePage);
      tocSource = 'bookmarks';
      needsTocFallback = false;
    } else {
      chapters = buildHeuristicChunkChapters(pageCount, pageTexts, fallbackTitle);
      tocSource = 'chunk_fallback';
      needsTocFallback = pageCount > 35 && !isScannedLikely;
    }

    return {
      pageCount,
      estimatedVisionPages,
      isScannedLikely,
      tocSource,
      needsTocFallback,
      detectedPageOffset,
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
