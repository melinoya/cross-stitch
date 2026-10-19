// Chart key ("symbol - DMC code - name ...") and declared chart size, read from
// the positioned glyphs of a MacStitch / WinStitch key page.
import { symbolId, type KeyEntry } from '../types';
import type { PageGlyph } from './glyphs';

// A key row: a symbol glyph (Courier / Ursasoftware), then on the same line to
// its right Arial text "DMC <code> <name> [strands <length> cm beads stitches]".
// Symbol centres are em-square centres, text centres are baseline + 0.35em, so
// on one row they differ by up to ~1.5pt (rows are 18-20pt apart).
const ROW_TOLERANCE = 2; // pt, |symbol.y - text.y|
const TEXT_LINE_TOLERANCE = 0.5; // pt, glyphs of one text line share a baseline
const WORD_GAP = 0.15; // em: a wider gap between glyph boxes is a space
const COLUMN_GAP = 1; // em: a wider gap separates table columns

const CODE = /^(\d+|ECRU|BLANC|WHITE)$/i;
// strands, length (unit may be clipped: '114234.40 c'), beads, stitches
const TAIL = /^(\d+) \d+(?:\.\d+)? ?c?m? (\d+) (\d+)$/;
const SIZE = /\b(\d+) ?x ?(\d+) Stitches\b/i;

interface Word {
  text: string;
  left: number;
  right: number;
  size: number;
}

/** Joins glyphs of one line (any order) into words, left to right. */
function words(glyphs: PageGlyph[]): Word[] {
  const out: Word[] = [];
  for (const g of [...glyphs].sort((a, b) => a.x - b.x)) {
    const left = g.x - g.width / 2;
    const last = out[out.length - 1];
    if (last && left - last.right <= WORD_GAP * g.size) {
      last.text += g.unicode;
      last.right = g.x + g.width / 2;
    } else {
      out.push({ text: g.unicode, left, right: g.x + g.width / 2, size: g.size });
    }
  }
  return out;
}

/** Splits words into table columns at wide gaps. */
function columns(ws: Word[]): Word[][] {
  const out: Word[][] = [];
  ws.forEach((w, i) => {
    if (i > 0 && w.left - ws[i - 1].right <= COLUMN_GAP * w.size) out[out.length - 1].push(w);
    else out.push([w]);
  });
  return out;
}

const join = (ws: Word[]) => ws.map((w) => w.text).join(' ');

function normaliseCode(printed: string): string {
  const code = printed.toUpperCase();
  return code === 'WHITE' ? 'BLANC' : code;
}

function readRow(symbol: PageGlyph, text: PageGlyph[]): KeyEntry | null {
  const line = text.filter((g) => g.x > symbol.x && Math.abs(g.y - symbol.y) <= ROW_TOLERANCE);
  const ws = words(line);
  // 'DMC01' printed as one word (colour legend) is not a key row
  if (ws.length < 3 || ws[0].text !== 'DMC' || !CODE.test(ws[1].text)) return null;
  const [name, ...rest] = columns(ws.slice(2));
  const entry: KeyEntry = {
    symbol: symbolId(symbol.family!, symbol.unicode, symbol.charCode),
    brand: 'DMC',
    code: normaliseCode(ws[1].text),
    name: join(name),
  };
  const tail = TAIL.exec(join(rest.flat()));
  if (tail) {
    entry.strands = Number(tail[1]);
    entry.stitches = Number(tail[3]);
  }
  return entry;
}

/** Key entries of a key page in reading order; [] if the page is not a key page. */
export function readKeyPage(glyphs: PageGlyph[]): KeyEntry[] {
  const text = glyphs.filter((g) => g.family === null);
  return glyphs
    .filter((g) => g.family !== null)
    .sort((a, b) => a.y - b.y)
    .map((s) => readRow(s, text))
    .filter((e): e is KeyEntry => e !== null);
}

/** Text lines (family-null glyphs sharing a baseline), top to bottom. */
function textLines(glyphs: PageGlyph[]): string[] {
  const sorted = glyphs.filter((g) => g.family === null).sort((a, b) => a.y - b.y);
  const lines: PageGlyph[][] = [];
  for (const g of sorted) {
    const last = lines[lines.length - 1];
    if (last && g.y - last[0].y <= TEXT_LINE_TOLERANCE) last.push(g);
    else lines.push([g]);
  }
  return lines.map((l) => join(words(l)));
}

/** Chart size from the key header, e.g. "32ct 386x500 Stitches (30.6x39.7cm)". */
export function readDeclaredSize(glyphs: PageGlyph[]): { width: number; height: number } | null {
  for (const line of textLines(glyphs)) {
    const m = SIZE.exec(line);
    if (m) return { width: Number(m[1]), height: Number(m[2]) };
  }
  return null;
}

/**
 * Chart title: the line of the largest non-symbol text on the page, topmost
 * if several lines share that size ("What Dwells in the Dark", Arial 20 at the
 * top of every MacStitch / WinStitch sheet). '' if the page has no text.
 */
export function readTitle(glyphs: PageGlyph[]): string {
  const text = glyphs.filter((g) => g.family === null);
  if (text.length === 0) return '';
  const size = Math.max(...text.map((g) => g.size));
  const big = text.filter((g) => g.size > size - 0.1);
  const top = Math.min(...big.map((g) => g.y));
  return join(words(big.filter((g) => g.y - top <= TEXT_LINE_TOLERANCE)));
}
