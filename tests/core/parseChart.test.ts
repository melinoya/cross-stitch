import { assert, describe, expect, test } from 'vitest';
import { assembleChart, parseChartPdf } from '../../src/core/pdf/parseChart';
import type { Sheet } from '../../src/core/pdf/sheet';
import { countFilled, countSymbol, symbolAt } from '../helpers/chart';
import { bytes, hasFixture } from '../helpers/loadPdf';
import { makeTextPdf } from '../helpers/makePdf';
import { parsedDragon, parsedFixture, parsedWhatDwells } from '../helpers/parsed';

describe.skipIf(!hasFixture('what-dwells.pdf'))('What Dwells in the Dark', () => {
  test('size, cells and report', async () => {
    const r = await parsedWhatDwells();
    expect([r.chart.width, r.chart.height]).toEqual([386, 500]);
    expect(r.chart.pages).toHaveLength(49);
    expect(r.chart.pages![0]).toMatchObject({ col: 0, row: 0 });
    expect(r.chart.pages!.reduce((sum, p) => sum + p.width * p.height, 0)).toBe(386 * 500);
    expect(r.chart.cells).toHaveLength(386 * 500);
    expect(countFilled(r.chart)).toBe(193000);
    expect(r.report).toMatchObject({
      sheetCount: 147,
      copiesFound: 3,
      offLatticeGlyphs: 0,
      declaredSize: { width: 386, height: 500 },
    });
  });

  test('cells at known positions', async () => {
    const { chart } = await parsedWhatDwells();
    expect(symbolAt(chart, 0, 0)).toBe('courier:I');
    expect(symbolAt(chart, 385, 0)).toBe("ursa:'");
    expect(symbolAt(chart, 0, 499)).toBe('courier:G');
    expect(symbolAt(chart, 100, 200)).toBe('courier:E');
  });

  test('key: 99 entries, stitches match cell counts', async () => {
    const { chart } = await parsedWhatDwells();
    expect(chart.key).toHaveLength(99);
    for (const e of chart.key) expect(countSymbol(chart, e.symbol), e.symbol).toBe(e.stitches);
    expect(chart.symbols[0]).toBe('');
    expect(chart.symbols).toHaveLength(100);
    // Every symbol on the chart (including ursa:cid15) has an extracted PDF vector outline.
    expect(chart.glyphPaths).toBeDefined();
    for (const sym of chart.symbols.slice(1)) {
      expect(chart.glyphPaths![sym], sym).toMatch(/^M/);
    }
    expect(chart.glyphPaths!['ursa:cid15']).toMatch(/^M/);
  });

  test('title', async () => {
    expect((await parsedWhatDwells()).chart.title).toBe('What Dwells in the Dark');
  });
});

describe.skipIf(!hasFixture('stained-glass-dragon.pdf'))('Stained Glass Dragon', () => {
  test('size, cells, key, title', async () => {
    const d = await parsedDragon();
    expect([d.chart.width, d.chart.height]).toEqual([320, 400]);
    expect(countFilled(d.chart)).toBe(128000);
    expect(new Set(d.chart.key.map((e) => e.symbol)).size).toBe(124);
    expect(symbolAt(d.chart, 0, 0)).toBe('ursa:' + String.fromCodePoint(0x192));
    expect(d.report).toMatchObject({ sheetCount: 25, copiesFound: 1, offLatticeGlyphs: 0 });
    expect(d.chart.title).toBe('Stained Glass Dragon');
    expect(d.chart.pages).toHaveLength(25);
    expect(d.chart.pages!.reduce((sum, p) => sum + p.width * p.height, 0)).toBe(320 * 400);
    expect(d.chart.glyphPaths).toBeDefined();
    for (const sym of d.chart.symbols.slice(1)) {
      expect(d.chart.glyphPaths![sym], sym).toMatch(/^M/);
    }
  });
});

describe('not a chart', () => {
  test.skipIf(!hasFixture('beach-huts-scan.pdf'))('scanned pdf is image-only', async () => {
    expect((await parsedFixture('beach-huts-scan.pdf')).kind).toBe('image-only');
  });

  test('text pdf without symbols is an error', async () => {
    const bad = await parseChartPdf(makeTextPdf('Hello'));
    assert(bad.kind === 'error');
    expect(bad.message).toBe('В файле не найдена схема');
  });

  test('junk bytes are an error', async () => {
    const junk = await parseChartPdf(new TextEncoder().encode('not a pdf').buffer as ArrayBuffer);
    assert(junk.kind === 'error');
    expect(junk.message).toMatch(/^Не удалось разобрать схему: /);
    expect(junk.message).not.toContain(String.fromCodePoint(0x2014));
  });

  test.skipIf(!hasFixture('beach-huts-scan.pdf'))('progress is reported once per page', async () => {
    const calls: [number, number][] = [];
    await parseChartPdf(bytes('beach-huts-scan.pdf'), (done, total) => calls.push([done, total]));
    expect(calls.length).toBeGreaterThan(0);
    const total = calls[0][1];
    expect(calls).toEqual(Array.from({ length: total }, (_, i) => [i + 1, total]));
  });
});

describe('assembleChart', () => {
  const sheet = (cells: [number, number, string][]): Sheet => ({
    cells: cells.map(([col, row, symbol]) => ({ col, row, symbol })),
    pitch: 8,
    offLattice: 0,
  });
  const base = { key: [], title: 'T', declaredSize: null };

  test('normalises ruler coordinates and counts copies', () => {
    const s = sheet([
      [5, 5, 'courier:A'],
      [6, 7, 'ursa:B'],
    ]);
    const r = assembleChart({ ...base, sheets: [s, s] });
    assert(r.kind === 'chart');
    expect([r.chart.width, r.chart.height]).toEqual([2, 3]);
    expect(symbolAt(r.chart, 0, 0)).toBe('courier:A');
    expect(symbolAt(r.chart, 1, 2)).toBe('ursa:B');
    expect(symbolAt(r.chart, 1, 0)).toBe('');
    expect(r.report.copiesFound).toBe(2);
  });

  test('disagreeing copies are an error', () => {
    const r = assembleChart({
      ...base,
      sheets: [sheet([[0, 0, 'courier:A']]), sheet([[0, 0, 'courier:B']])],
    });
    expect(r).toEqual({ kind: 'error', message: 'Копии схемы в PDF не совпадают' });
  });

  test('declared size mismatch is an error', () => {
    const r = assembleChart({
      ...base,
      sheets: [sheet([[0, 0, 'courier:A']])],
      declaredSize: { width: 2, height: 1 },
    });
    assert(r.kind === 'error');
    expect(r.message).toContain('2x1');
  });
});
