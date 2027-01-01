export type PagesPerSheet = 1 | 2;
export type SpreadSide = 'left' | 'right';

export interface SheetSyncAnchor {
  pagesPerSheet: PagesPerSheet;
  /** The 1-indexed PDF sheet currently shown in the viewer when calibrated. */
  anchorPdfPage: number;
  /** The book page number printed on the PDF sheet currently shown. */
  anchorPrintedPage: number;
  /** For 2-up spreads, which half shows `anchorPrintedPage`. */
  anchorSide: SpreadSide;
}

/**
 * Computes the 1-indexed PDF sheet number containing a printed book page.
 * Zero mental math required:
 *  - 1-up: pdfSheet = anchorPdfPage + (bookPage - anchorPrintedPage)
 *  - 2-up: let leftBook = anchorSide === 'right' ? anchorPrintedPage - 1 : anchorPrintedPage
 *          pdfSheet = anchorPdfPage + Math.floor((bookPage - leftBook) / 2)
 */
export function computePdfSheetForBookPage(
  bookPage: number,
  anchor: SheetSyncAnchor
): number {
  if (!Number.isFinite(bookPage)) return 1;
  const targetBook = Math.floor(bookPage);
  const safeSheet = Math.max(1, Math.floor(anchor.anchorPdfPage || 1));
  const safeAnchorBook = Math.floor(anchor.anchorPrintedPage || 1);

  if (anchor.pagesPerSheet === 2) {
    const leftBook = anchor.anchorSide === 'right' ? safeAnchorBook - 1 : safeAnchorBook;
    return safeSheet + Math.floor((targetBook - leftBook) / 2);
  }
  return safeSheet + (targetBook - safeAnchorBook);
}

/**
 * Derives the legacy linear offset (pdfSheet - bookPage) used by backend verification.
 */
export function deriveLinearOffset(anchor: SheetSyncAnchor): number {
  const safeSheet = Math.max(1, Math.floor(anchor.anchorPdfPage || 1));
  const safeAnchorBook = Math.floor(anchor.anchorPrintedPage || 1);
  if (anchor.pagesPerSheet === 2) {
    const leftBook = anchor.anchorSide === 'right' ? safeAnchorBook - 1 : safeAnchorBook;
    return safeSheet - leftBook;
  }
  return safeSheet - safeAnchorBook;
}

/**
 * Returns the printed book page(s) expected on a given 1-indexed PDF sheet.
 */
export function describePrintedPagesOnSheet(
  pdfSheet: number,
  anchor: SheetSyncAnchor
): string {
  const safeSheet = Math.max(1, Math.floor(pdfSheet));
  const anchorSheet = Math.max(1, Math.floor(anchor.anchorPdfPage || 1));
  const anchorBook = Math.floor(anchor.anchorPrintedPage || 1);

  if (anchor.pagesPerSheet === 2) {
    const leftBook = anchor.anchorSide === 'right' ? anchorBook - 1 : anchorBook;
    const sheetLeft = leftBook + (safeSheet - anchorSheet) * 2;
    const sheetRight = sheetLeft + 1;
    if (sheetRight < 1) return `Front matter`;
    if (sheetLeft < 1) return `p. ${sheetRight}`;
    return `pp. ${sheetLeft}–${sheetRight}`;
  }
  const bookPage = anchorBook + (safeSheet - anchorSheet);
  return bookPage < 1 ? 'Front matter' : `p. ${bookPage}`;
}
