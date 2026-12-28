import { describe, expect, it } from 'vitest';
import { hasImages } from '../../src/core/pdf/glyphs';
import { glyphsOf, hasFixture, loadFixture } from '../helpers/loadPdf';

/** Sorted cluster centres of values that lie within `tol` of each other. */
function clusters(values: number[], tol = 1): number[] {
  const sorted = [...values].sort((a, b) => a - b);
  const out: number[][] = [];
  for (const v of sorted) {
    const last = out[out.length - 1];
    if (last && v - last[last.length - 1] <= tol) last.push(v);
    else out.push([v]);
  }
  return out.map((c) => c.reduce((s, v) => s + v, 0) / c.length);
}

function diffs(xs: number[]): number[] {
  return xs.slice(1).map((v, i) => v - xs[i]);
}

describe.skipIf(!hasFixture('what-dwells.pdf', 'stained-glass-dragon.pdf'))('extractGlyphs', () => {
  it('What Dwells p.51: symbols are 6.8pt, both families present', async () => {
    const g = await glyphsOf('what-dwells.pdf', 51);
    const sym = g.filter((x) => x.family);
    expect(new Set(sym.map((x) => Math.round(x.size * 10)))).toEqual(new Set([68]));
    expect(sym.some((x) => x.family === 'ursa')).toBe(true);
    expect(sym.some((x) => x.family === 'courier')).toBe(true);
  });

  it('Dragon p.2: font size 1.0 in Tf, real size 5.7 from the matrix', async () => {
    const d = await glyphsOf('stained-glass-dragon.pdf', 2);
    const sym = d.filter((x) => x.family);
    expect(sym.length).toBeGreaterThan(0);
    expect(sym.every((x) => Math.abs(x.size - 5.7) < 0.2)).toBe(true);
    expect(sym.some((x) => x.family === 'ursa')).toBe(true);
    expect(sym.some((x) => x.family === 'courier')).toBe(true);
  });

  it('gives advance widths in page units (Courier 600, Arial digits 556 per 1000 em)', async () => {
    const g = await glyphsOf('what-dwells.pdf', 51);
    const courier = g.filter((x) => x.family === 'courier');
    expect(courier.every((x) => Math.abs(x.width - 0.6 * x.size) < 0.01)).toBe(true);
    const digits = g.filter((x) => x.family === null && /^\d$/.test(x.unicode));
    expect(digits.length).toBeGreaterThan(0);
    expect(digits.every((x) => Math.abs(x.width - 0.556 * x.size) < 0.02)).toBe(true);
  });

  it('returns non-symbol glyphs (ruler digits) with family null, no spaces, with charCode', async () => {
    const g = await glyphsOf('what-dwells.pdf', 51);
    expect(g.some((x) => x.family === null && /\d/.test(x.unicode))).toBe(true);
    expect(g.every((x) => x.family === 'ursa' || x.unicode.trim() !== '')).toBe(true);
    expect(g.every((x) => Number.isInteger(x.charCode))).toBe(true);
    expect(g.every((x) => x.fontName.length > 0)).toBe(true);
  });

  it.each([
    // WinStitch (Dragon) sets Courier-Bold about 0.12 cell right / 0.08 cell up of the
    // Ursa em-square centre, hence the looser per-glyph tolerance there.
    ['what-dwells.pdf', 51, 8.505, 0.3],
    ['stained-glass-dragon.pdf', 2, 7.095, 1.0],
  ] as const)('%s p.%i: symbol centres form a regular lattice (pitch %f)', async (file, pageNo, pitch, tol) => {
    const g = await glyphsOf(file, pageNo);
    const sym = g.filter((x) => x.family);
    const page = await (await loadFixture(file)).getPage(pageNo);
    const { width, height } = page.getViewport({ scale: 1 });
    expect(sym.every((x) => x.x > 0 && x.x < width && x.y > 0 && x.y < height)).toBe(true);
    for (const axis of ['x', 'y'] as const) {
      const centres = clusters(sym.map((s) => s[axis]));
      expect(centres.length).toBeGreaterThan(30);
      for (const d of diffs(centres)) expect(Math.abs(d - pitch)).toBeLessThan(0.3);
      // Courier and Ursa glyphs in the same column/row share one centre despite different widths.
      for (const s of sym) {
        expect(Math.min(...centres.map((c) => Math.abs(c - s[axis])))).toBeLessThan(tol);
      }
    }
  });
});

describe.skipIf(!hasFixture('beach-huts-scan.pdf', 'what-dwells.pdf'))('hasImages', () => {
  it('detects raster pages', async () => {
    const scan = await loadFixture('beach-huts-scan.pdf');
    expect(await hasImages(await scan.getPage(1))).toBe(true);
    const wd = await loadFixture('what-dwells.pdf');
    expect(await hasImages(await wd.getPage(51))).toBe(false);
  });
});
