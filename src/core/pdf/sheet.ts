// One chart page ("sheet") -> cells in absolute ruler coordinates.
import { symbolId, type SymbolId } from '../types';
import type { PageGlyph } from './glyphs';

/**
 * Absolute, 0-based cell in the chart's ruler coordinates: ruler number N
 * labels index N-1. MacStitch may inset the design inside its pattern grid
 * (What Dwells: by 5 cells left and top), so the first stitched cell is not
 * necessarily (0,0); the caller normalises over all sheets.
 */
export interface SheetCell {
  col: number;
  row: number;
  symbol: SymbolId;
}
export interface Sheet {
  cells: SheetCell[];
  pitch: number;
  offLattice: number;
}

/** Chart symbols are drawn at 0.8 pitch; key and legend symbols are larger. */
const MAX_SYMBOL_SIZE = 9;
/** A glyph farther than this (in pitches) from its lattice node is not a cell. */
const LATTICE_TOLERANCE = 0.25;

interface Axis {
  origin: number; // centre of lattice node 0
  pitch: number;
}

/**
 * Fits a 1-D lattice to glyph centres: centres closer than 0.3 em are one
 * column/row (absorbs WinStitch's Courier-Bold offset), the pitch is the
 * median gap between neighbouring columns, refined by a least-squares fit.
 */
function fitAxis(values: number[], size: number): Axis | null {
  const sorted = [...values].sort((a, b) => a - b);
  const centres: number[] = [];
  let sum = sorted[0];
  let n = 1;
  for (let i = 1; i <= sorted.length; i++) {
    if (i === sorted.length || sorted[i] - sorted[i - 1] > 0.3 * size) {
      centres.push(sum / n);
      sum = 0;
      n = 0;
    }
    if (i < sorted.length) {
      sum += sorted[i];
      n++;
    }
  }
  if (centres.length < 2) return null;

  const gaps = centres.slice(1).map((c, i) => c - centres[i]).sort((a, b) => a - b);
  const guess = gaps[Math.floor(gaps.length / 2)];
  const index = centres.map((c) => Math.round((c - centres[0]) / guess));

  const m = centres.length;
  const meanI = index.reduce((a, b) => a + b, 0) / m;
  const meanC = centres.reduce((a, b) => a + b, 0) / m;
  let sii = 0;
  let sic = 0;
  for (let i = 0; i < m; i++) {
    sii += (index[i] - meanI) ** 2;
    sic += (index[i] - meanI) * (centres[i] - meanC);
  }
  const pitch = sic / sii;
  return { origin: meanC - pitch * meanI, pitch };
}

interface Token {
  text: string;
  x: number; // centre of the first..last glyph centres
  y: number;
}

/** Joins neighbouring non-symbol glyphs on one baseline into words/numbers. */
function tokens(glyphs: PageGlyph[]): Token[] {
  const text = glyphs.filter((g) => g.family === null).sort((a, b) => a.y - b.y || a.x - b.x);
  const out: Token[] = [];
  let run: PageGlyph[] = [];
  const flush = () => {
    if (run.length > 0) {
      out.push({
        text: run.map((g) => g.unicode).join(''),
        x: (run[0].x + run[run.length - 1].x) / 2,
        y: run[0].y,
      });
    }
    run = [];
  };
  for (const g of text) {
    const prev = run[run.length - 1];
    const joins =
      prev !== undefined &&
      Math.abs(g.y - prev.y) < 0.2 * g.size &&
      Math.abs(g.size - prev.size) < 0.1 &&
      g.x > prev.x &&
      g.x - prev.x < 0.9 * g.size;
    if (!joins) flush();
    run.push(g);
  }
  flush();
  return out;
}

/**
 * Offset from lattice node index to absolute index, from ruler numbers.
 * Each number N is assigned to the lattice node nearest to its centre
 * (on both fixtures the centre sits 0.15-0.33 pitch past node N-1, i.e.
 * MacStitch/WinStitch centre the label near grid line N). All numbers
 * must agree, otherwise the rulers are not trusted.
 */
function rulerOffset(numbers: { n: number; pos: number }[], axis: Axis): number | null {
  let offset: number | null = null;
  for (const { n, pos } of numbers) {
    const k = Math.round((pos - axis.origin) / axis.pitch);
    const o = n - 1 - k;
    if (offset !== null && o !== offset) return null;
    offset = o;
  }
  return offset;
}

/**
 * Reads a chart sheet. Returns null when the page has no symbol lattice
 * (key, sheet map, cover) or when it has symbols but no usable rulers.
 * Throws if two symbol glyphs land on the same cell.
 */
export function readSheet(glyphs: PageGlyph[]): Sheet | null {
  const symbols = glyphs.filter((g) => g.family !== null && g.size < MAX_SYMBOL_SIZE);
  if (symbols.length === 0) return null;
  const size = symbols[0].size;
  const ax = fitAxis(
    symbols.map((g) => g.x),
    size,
  );
  const ay = fitAxis(
    symbols.map((g) => g.y),
    size,
  );
  if (!ax || !ay) return null;

  const maxX = Math.max(...symbols.map((g) => g.x));
  const maxY = Math.max(...symbols.map((g) => g.y));
  const numbers = tokens(glyphs).filter((t) => /^\d+$/.test(t.text));

  // Column numbers: the line of numbers right above the lattice.
  const above = numbers.filter(
    (t) => t.y < ay.origin - ay.pitch / 2 && t.x > ax.origin - ax.pitch && t.x < maxX + ax.pitch,
  );
  const topY = Math.max(...above.map((t) => t.y));
  const top = above.filter((t) => Math.abs(t.y - topY) < ay.pitch / 2);
  // Row numbers: left of the first symbol column, alongside the lattice rows.
  const left = numbers.filter(
    (t) => t.x < ax.origin - ax.pitch / 2 && t.y > ay.origin - ay.pitch && t.y < maxY + ay.pitch,
  );
  if (top.length === 0 || left.length === 0) return null;

  const colOffset = rulerOffset(
    top.map((t) => ({ n: Number(t.text), pos: t.x })),
    ax,
  );
  const rowOffset = rulerOffset(
    left.map((t) => ({ n: Number(t.text), pos: t.y })),
    ay,
  );
  if (colOffset === null || rowOffset === null) return null;

  const cells: SheetCell[] = [];
  const taken = new Map<string, PageGlyph>();
  let offLattice = 0;
  for (const g of symbols) {
    const kx = Math.round((g.x - ax.origin) / ax.pitch);
    const ky = Math.round((g.y - ay.origin) / ay.pitch);
    const dx = g.x - (ax.origin + kx * ax.pitch);
    const dy = g.y - (ay.origin + ky * ay.pitch);
    if (Math.hypot(dx, dy) > LATTICE_TOLERANCE * ax.pitch) {
      offLattice++;
      continue;
    }
    const col = kx + colOffset;
    const row = ky + rowOffset;
    const key = `${col},${row}`;
    const other = taken.get(key);
    if (other) {
      throw new Error(
        `Two symbols on the same cell (${col},${row}): '${other.unicode}' (${other.fontName}) and '${g.unicode}' (${g.fontName})`,
      );
    }
    taken.set(key, g);
    cells.push({ col, row, symbol: symbolId(g.family!, g.unicode, g.charCode) });
  }
  return { cells, pitch: ax.pitch, offLattice };
}
