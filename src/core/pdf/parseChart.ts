// Whole-document parse: chart sheets -> one cell grid, key pages -> key.
// Runs in a Web Worker (see parse.worker.ts) and in Node tests.
import { getDocument, VerbosityLevel } from 'pdfjs-dist';
import type { Chart, KeyEntry, ParseResult, SymbolId } from '../types';
import { extractGlyphs, hasImages, PDF_DOCUMENT_OPTIONS } from './glyphs';
import { readDeclaredSize, readKeyPage, readTitle } from './key';
import { readSheet, type Sheet } from './sheet';

/** Same threshold as sheet.ts: smaller symbol glyphs are chart cells. */
const MAX_SYMBOL_SIZE = 9;

const NO_CHART = 'В файле не найдена схема';
const COPIES_DIFFER = 'Копии схемы в PDF не совпадают';
const FAILED = 'Не удалось разобрать схему: ';

type Size = { width: number; height: number };

export interface ChartParts {
  sheets: Sheet[];
  key: KeyEntry[];
  title: string;
  declaredSize: Size | null;
}

/**
 * Merges sheets (ruler coordinates) into one grid. The grid is shifted so the
 * top-left occupied cell is (0,0) (What Dwells: ruler (5,5)); width/height are
 * the extent of occupied cells. A cell printed several times (repeated copies
 * of the chart) must carry the same symbol every time.
 *
 * Symbol order: `symbols[0]` = '' (empty cell), then chart symbols in key
 * order, then symbols missing from the key in row-major order of first cell.
 */
export function assembleChart(parts: ChartParts): ParseResult {
  const { sheets, key, title, declaredSize } = parts;
  let minCol = Infinity;
  let minRow = Infinity;
  let maxCol = -Infinity;
  let maxRow = -Infinity;
  for (const s of sheets) {
    for (const c of s.cells) {
      if (c.col < minCol) minCol = c.col;
      if (c.row < minRow) minRow = c.row;
      if (c.col > maxCol) maxCol = c.col;
      if (c.row > maxRow) maxRow = c.row;
    }
  }
  if (minCol === Infinity) return { kind: 'error', message: NO_CHART };
  const width = maxCol - minCol + 1;
  const height = maxRow - minRow + 1;
  if (declaredSize && (declaredSize.width !== width || declaredSize.height !== height)) {
    return {
      kind: 'error',
      message: `${FAILED}размер схемы на листах ${width}x${height}, а в ключе ${declaredSize.width}x${declaredSize.height}`,
    };
  }

  // Temporary symbol numbering (1-based, first appearance), remapped below.
  const temp = new Map<SymbolId, number>();
  const tempSymbols: SymbolId[] = [''];
  const grid = new Uint32Array(width * height);
  const copies = new Uint16Array(width * height);
  let copiesFound = 0;
  for (const s of sheets) {
    for (const c of s.cells) {
      let t = temp.get(c.symbol);
      if (t === undefined) {
        t = tempSymbols.length;
        temp.set(c.symbol, t);
        tempSymbols.push(c.symbol);
      }
      const i = (c.row - minRow) * width + (c.col - minCol);
      if (grid[i] !== 0 && grid[i] !== t) return { kind: 'error', message: COPIES_DIFFER };
      grid[i] = t;
      if (++copies[i] > copiesFound) copiesFound = copies[i];
    }
  }

  const symbols: SymbolId[] = [''];
  const finalIndex = new Uint32Array(tempSymbols.length);
  const add = (t: number) => {
    if (finalIndex[t] === 0) {
      finalIndex[t] = symbols.length;
      symbols.push(tempSymbols[t]);
    }
  };
  for (const e of key) {
    const t = temp.get(e.symbol);
    if (t !== undefined) add(t);
  }
  for (const t of grid) if (t !== 0) add(t);
  if (symbols.length > 0xffff) return { kind: 'error', message: `${FAILED}слишком много разных символов` };

  const cells = new Uint16Array(width * height);
  for (let i = 0; i < grid.length; i++) cells[i] = finalIndex[grid[i]];

  const chart: Chart = { title, width, height, symbols, cells, key };
  return {
    kind: 'chart',
    chart,
    report: {
      sheetCount: sheets.length,
      copiesFound,
      offLatticeGlyphs: sheets.reduce((n, s) => n + s.offLattice, 0),
      ...(declaredSize ? { declaredSize } : {}),
    },
  };
}

/** Human-readable reason for a pdf.js / parser exception. */
function describeError(e: unknown): string {
  const name = e instanceof Error ? e.name : '';
  if (name === 'PasswordException') return 'файл защищён паролем';
  if (name === 'InvalidPDFException') return 'файл повреждён или это не PDF';
  if (name === 'ResponseException' || name === 'MissingPDFException') return 'файл не удалось прочитать';
  const detail = e instanceof Error ? e.message : String(e);
  return `непредвиденная ошибка (${detail})`;
}

/** Error whose message is already user-facing (no describeError wrapping). */
type PageError = Error & { readonly userFacing: true };

function pageError(message: string): PageError {
  return Object.assign(new Error(message), { userFacing: true as const });
}

function isPageError(e: unknown): e is PageError {
  return e instanceof Error && (e as Partial<PageError>).userFacing === true;
}

/**
 * Parses a MacStitch / WinStitch chart PDF. Never throws: any failure becomes
 * `{ kind: 'error' }` with a message for the user. `onProgress` is called once
 * per page after it is processed.
 */
export async function parseChartPdf(
  data: ArrayBuffer,
  onProgress?: (done: number, total: number) => void,
): Promise<ParseResult> {
  let task: ReturnType<typeof getDocument> | null = null;
  try {
    task = getDocument({
      data: new Uint8Array(data),
      ...PDF_DOCUMENT_OPTIONS,
      // Nothing is rendered. In a Web Worker there is no `document` to attach
      // font faces to, and this also matches pdf.js's Node defaults (tests).
      disableFontFace: true,
      useSystemFonts: false,
      verbosity: VerbosityLevel.ERRORS,
    });
    const doc = await task.promise;
    const total = doc.numPages;
    const sheets: Sheet[] = [];
    const key: KeyEntry[] = [];
    let title = '';
    let declaredSize: Size | null = null;
    let anySymbols = false;
    let anyImages = false;
    const unreadPages: number[] = [];

    for (let n = 1; n <= total; n++) {
      const page = await doc.getPage(n);
      const glyphs = await extractGlyphs(page);
      const symbolGlyphs = glyphs.filter((g) => g.family !== null);
      if (symbolGlyphs.length > 0) {
        anySymbols = true;
        let sheet: Sheet | null;
        try {
          sheet = readSheet(glyphs);
        } catch {
          throw pageError(`на странице ${n} два символа попали в одну клетку`);
        }
        if (sheet) {
          if (sheets.length === 0) title = readTitle(glyphs);
          sheets.push(sheet);
        } else if (symbolGlyphs.some((g) => g.size < MAX_SYMBOL_SIZE)) {
          unreadPages.push(n);
        }
        key.push(...readKeyPage(glyphs));
        declaredSize ??= readDeclaredSize(glyphs);
      } else if (!anyImages) {
        anyImages = await hasImages(page);
      }
      page.cleanup();
      onProgress?.(n, total);
    }

    if (!anySymbols) {
      return anyImages ? { kind: 'image-only' } : { kind: 'error', message: NO_CHART };
    }
    if (unreadPages.length > 0) {
      return {
        kind: 'error',
        message: `${FAILED}не удалось прочитать линейки листа на страницах ${unreadPages.join(', ')}`,
      };
    }
    return assembleChart({ sheets, key, title, declaredSize });
  } catch (e) {
    const reason = isPageError(e) ? e.message : describeError(e);
    return { kind: 'error', message: FAILED + reason };
  } finally {
    // A failing cleanup must not turn a result into a rejection.
    try {
      await task?.destroy();
    } catch {
      // ignored
    }
  }
}
