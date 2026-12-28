import { describe, expect, it } from 'vitest';
import { readSheet, type Sheet } from '../../src/core/pdf/sheet';
import { glyphsOf, hasFixture } from '../helpers/loadPdf';

const WD = 'what-dwells.pdf';
const DRAGON = 'stained-glass-dragon.pdf';

// Sheet cells are in ruler coordinates (0-based: ruler number N = index N-1).
// MacStitch draws What Dwells inside a 395x510 pattern grid with the design
// inset by 5 cells on the left and top (same dx/dy as its .pk_progress), so
// design cell (c, r) sits at ruler cell (c + 5, r + 5). Dragon has no inset.
const WD_INSET = 5;

function at(sheet: Sheet, col: number, row: number): string | undefined {
  return sheet.cells.find((c) => c.col === col && c.row === row)?.symbol;
}

async function sheetOf(name: string, page: number): Promise<Sheet> {
  const sheet = readSheet(await glyphsOf(name, page));
  expect(sheet).not.toBeNull();
  return sheet!;
}

describe.skipIf(!hasFixture(WD, DRAGON))('readSheet', () => {
  it('reads What Dwells p.51, the top-left sheet', async () => {
    const s = await sheetOf(WD, 51);
    expect(s.pitch).toBeCloseTo(8.5, 1);
    expect(s.offLattice).toBe(0);
    expect(at(s, WD_INSET + 0, WD_INSET + 0)).toBe('courier:I');
    expect(Math.min(...s.cells.map((c) => c.col))).toBe(WD_INSET);
    expect(Math.min(...s.cells.map((c) => c.row))).toBe(WD_INSET);
  });

  it('places design cell (385,0) on p.57 (top-right sheet)', async () => {
    const s = await sheetOf(WD, 57);
    expect(at(s, WD_INSET + 385, WD_INSET + 0)).toBe("ursa:'");
    expect(Math.max(...s.cells.map((c) => c.col))).toBe(WD_INSET + 385);
  });

  it('places design cell (0,499) on p.93 (bottom-left sheet)', async () => {
    const s = await sheetOf(WD, 93);
    expect(at(s, WD_INSET + 0, WD_INSET + 499)).toBe('courier:G');
    expect(Math.max(...s.cells.map((c) => c.row))).toBe(WD_INSET + 499);
  });

  it('places design cell (100,200) on p.66', async () => {
    const s = await sheetOf(WD, 66);
    expect(at(s, WD_INSET + 100, WD_INSET + 200)).toBe('courier:E');
  });

  it('tiles all 49 What Dwells sheets (p.51-99) into 386x500 without gaps or overlaps', async () => {
    const seen = new Set<number>();
    let offLattice = 0;
    for (let p = 51; p <= 99; p++) {
      const s = await sheetOf(WD, p);
      offLattice += s.offLattice;
      for (const c of s.cells) {
        const col = c.col - WD_INSET;
        const row = c.row - WD_INSET;
        expect(col >= 0 && col < 386 && row >= 0 && row < 500).toBe(true);
        const k = row * 386 + col;
        expect(seen.has(k)).toBe(false);
        seen.add(k);
      }
    }
    expect(offLattice).toBe(0);
    expect(seen.size).toBe(193000);
  });

  it('reads Dragon p.2 (top-left sheet) despite the Courier-Bold offset', async () => {
    const s = await sheetOf(DRAGON, 2);
    expect(s.pitch).toBeCloseTo(7.095, 2);
    expect(s.offLattice).toBe(0);
    expect(at(s, 0, 0)).toBe('ursa:' + String.fromCodePoint(0x192)); // ƒ
  });

  it('tiles all 25 Dragon sheets (p.2-26) into 320x400', async () => {
    const seen = new Set<number>();
    for (let p = 2; p <= 26; p++) {
      const s = await sheetOf(DRAGON, p);
      expect(s.offLattice).toBe(0);
      for (const c of s.cells) {
        expect(c.col >= 0 && c.col < 320 && c.row >= 0 && c.row < 400).toBe(true);
        const k = c.row * 320 + c.col;
        expect(seen.has(k)).toBe(false);
        seen.add(k);
      }
    }
    expect(seen.size).toBe(128000);
  });

  it('returns null for the key page and the sheet map', async () => {
    expect(readSheet(await glyphsOf(WD, 149))).toBeNull();
    expect(readSheet(await glyphsOf(WD, 152))).toBeNull();
  });

  it('returns null for symbols without rulers', async () => {
    const glyphs = (await glyphsOf(WD, 51)).filter((g) => g.family !== null);
    expect(readSheet(glyphs)).toBeNull();
  });

  it('throws when two glyphs land on one cell', async () => {
    const glyphs = await glyphsOf(WD, 51);
    const first = glyphs.find((g) => g.family !== null)!;
    expect(() => readSheet([...glyphs, { ...first, unicode: 'Z', charCode: 90 }])).toThrow(/same cell/);
  });
});
