import { beforeAll, describe, expect, it } from 'vitest';
import { readDeclaredSize, readKeyPage } from '../../src/core/pdf/key';
import type { KeyEntry } from '../../src/core/types';
import { glyphsOf, hasFixture } from '../helpers/loadPdf';

const WD = 'what-dwells.pdf';
const DRAGON = 'stained-glass-dragon.pdf';

async function keyOf(name: string, pages: number[]): Promise<KeyEntry[]> {
  return (await Promise.all(pages.map((p) => glyphsOf(name, p)))).flatMap(readKeyPage);
}

describe.skipIf(!hasFixture(WD, DRAGON))('readKeyPage', () => {
  let wd: KeyEntry[];
  let dr: KeyEntry[];
  beforeAll(async () => {
    wd = await keyOf(WD, [149, 150, 151]);
    dr = await keyOf(DRAGON, [27, 28, 29, 30]);
  });

  it('reads the What Dwells key (pp. 149-151)', () => {
    expect(wd).toHaveLength(99);
    expect(wd.find((e) => e.symbol === 'courier:K')).toMatchObject({
      brand: 'DMC',
      code: '414',
      name: 'Steel Grey dark',
      stitches: 5144,
    });
    expect(wd.find((e) => e.symbol === 'ursa:K')).toMatchObject({ code: '644', stitches: 56 });
    expect(wd.find((e) => e.code === '3033')!.symbol.startsWith('ursa:')).toBe(true);
    expect(wd.find((e) => e.code === 'ECRU')).toBeDefined();
    expect(wd.find((e) => e.code === 'BLANC')).toBeDefined();
  });

  it('maps the U+F024 Ursa glyph (CID 15) to DMC 3033', () => {
    expect(wd.find((e) => e.code === '3033')).toMatchObject({ symbol: 'ursa:cid15', stitches: 538 });
  });

  it.each([
    ['courier:K', '414', 5144],
    ['ursa:K', '644', 56],
    ['courier:M', '01', 3353],
    ['ursa:M', '400', 38],
    ['courier:A', '939', 22487],
    ['ursa:A', '311', 195],
    ['courier:B', '310', 19294],
    ['ursa:B', '3721', 172],
  ])('What Dwells %s -> DMC %s, %i stitches', (symbol, code, stitches) => {
    expect(wd.find((e) => e.symbol === symbol)).toMatchObject({ code, stitches });
  });

  it('reads the trailing What Dwells columns and keeps names as printed', () => {
    expect(wd.find((e) => e.code === '01')).toMatchObject({
      symbol: 'courier:M',
      name: 'White Tin',
      strands: 2,
      stitches: 3353,
    });
    expect(wd.find((e) => e.code === 'ECRU')).toMatchObject({ name: 'Ecru', strands: 2, stitches: 1286 });
    expect(wd.find((e) => e.code === 'BLANC')).toMatchObject({ symbol: "ursa:'", name: 'White' });
  });

  it('reads strands and stitches of every What Dwells row (length unit may be clipped)', () => {
    expect(wd.every((e) => e.strands === 2 && e.stitches !== undefined)).toBe(true);
    expect(wd.reduce((sum, e) => sum + e.stitches!, 0)).toBe(386 * 500);
  });

  it('has distinct symbols in each key', () => {
    expect(new Set(wd.map((e) => e.symbol)).size).toBe(99);
    expect(new Set(dr.map((e) => e.symbol)).size).toBe(124);
  });

  it('reads the Dragon key (pp. 27-30), which has no trailing columns', () => {
    expect(dr).toHaveLength(124);
    expect(dr.find((e) => e.code === '503')).toMatchObject({ name: 'Blue Green medium' });
    expect(dr.find((e) => e.code === '04')).toMatchObject({ brand: 'DMC', name: 'Dark Tin' });
    expect(dr.find((e) => e.code === '3760')).toMatchObject({ name: 'Wedgewood (806)' });
    expect(dr.find((e) => e.code === 'BLANC')).toMatchObject({ name: 'White' });
    expect(dr.every((e) => e.stitches === undefined && e.strands === undefined)).toBe(true);
    // key uses Courier, chart uses Courier-Bold: same family
    expect(dr.find((e) => e.code === '500')).toMatchObject({ symbol: 'courier:A' });
  });

  it('ignores the colour legend with swatches (p. 153) and chart sheets', async () => {
    expect(readKeyPage(await glyphsOf(WD, 153))).toEqual([]);
    expect(readKeyPage(await glyphsOf(WD, 51))).toEqual([]);
  });
});

describe.skipIf(!hasFixture(WD, DRAGON))('readDeclaredSize', () => {
  it('reads "386x500 Stitches" from What Dwells p.149', async () => {
    expect(readDeclaredSize(await glyphsOf(WD, 149))).toEqual({ width: 386, height: 500 });
  });

  it('reads "320x400 Stitches" from Dragon p.27', async () => {
    expect(readDeclaredSize(await glyphsOf(DRAGON, 27))).toEqual({ width: 320, height: 400 });
  });

  it('returns null on pages without it', async () => {
    expect(readDeclaredSize(await glyphsOf(WD, 150))).toBeNull();
    expect(readDeclaredSize(await glyphsOf(WD, 51))).toBeNull();
  });
});
