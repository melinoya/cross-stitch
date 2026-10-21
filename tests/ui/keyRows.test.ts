import { describe, expect, it } from 'vitest';
import { applyMarks, countBySymbol, createProgress } from '../../src/core/progress';
import { reconcile } from '../../src/core/reconcile';
import type { Chart } from '../../src/core/types';
import { displayName, filterRows, formatCount, formatPercent, keyRows, stitchTotals } from '../../src/ui/chart/keyRows';
import { tinyOk, tinyWithDuplicate, tinyWithMissingKey } from '../helpers/tinyCharts';

const rowsOf = (chart: Chart, marked: number[] = []) => {
  const p = applyMarks(createProgress(chart.cells.length), marked, true, 1);
  return keyRows(chart, countBySymbol(p, chart.cells), reconcile(chart));
};

describe('formatPercent', () => {
  it('rounds down to one decimal with a comma', () => {
    expect(formatPercent(8980, 193000)).toBe('4,6');
    expect(formatPercent(1, 2)).toBe('50');
    expect(formatPercent(0, 10)).toBe('0');
  });
  it('shows <0,1 below a tenth, never 100 before the end', () => {
    expect(formatPercent(1, 193000)).toBe('<0,1');
    expect(formatPercent(26, 193000)).toBe('<0,1');
    expect(formatPercent(193, 193000)).toBe('0,1');
    expect(formatPercent(192999, 193000)).toBe('99,9');
    expect(formatPercent(193000, 193000)).toBe('100');
  });
  it('treats an empty chart as 0', () => {
    expect(formatPercent(0, 0)).toBe('0');
  });
});

describe('formatCount', () => {
  it('groups thousands with a non-breaking space', () => {
    expect(formatCount(193000)).toBe('193 000');
    expect(formatCount(980)).toBe('980');
  });
});

describe('displayName', () => {
  it('shows the full DMC name when the key name is a truncated prefix of it', () => {
    expect(displayName({ symbol: 'x:A', brand: 'DMC', code: '414', name: 'Steel Gray D' })).toBe('Steel Gray Dark');
    expect(displayName({ symbol: 'x:A', brand: 'DMC', code: '414', name: 'steel gray' })).toBe('Steel Gray Dark');
  });
  it('keeps names that are not a prefix, and complete names', () => {
    expect(displayName({ symbol: 'x:A', brand: 'DMC', code: '414', name: 'Серый' })).toBe('Серый');
    expect(displayName({ symbol: 'x:A', brand: 'DMC', code: '310', name: 'Black' })).toBe('Black');
    expect(displayName({ symbol: 'x:A', brand: 'DMC', code: 'zzz', name: 'Foo' })).toBe('Foo');
  });
  it('falls back to the DMC name when the key has none', () => {
    expect(displayName({ symbol: 'x:A', brand: 'DMC', code: '310', name: '' })).toBe('Black');
  });
});

describe('keyRows', () => {
  it('lists key entries with their symbol index, colour and counts', () => {
    const rows = rowsOf(tinyOk(), [0]);
    expect(rows.map((r) => [r.symbol, r.index, r.code, r.color, r.done, r.total, r.disputed])).toEqual([
      ['ursa:A', 1, '310', '#000000', 1, 2, false],
      ['courier:B', 2, '321', expect.stringMatching(/^#/), 0, 1, false],
    ]);
  });

  it('adds chart symbols missing from the key as disputed rows', () => {
    const rows = rowsOf(tinyWithMissingKey());
    const z = rows.find((r) => r.symbol === 'ursa:Z')!;
    expect(z).toMatchObject({ index: 2, code: null, color: null, done: 0, total: 1, disputed: true });
    expect(rows.find((r) => r.symbol === 'ursa:A')!.disputed).toBe(false);
  });

  it('gives key-only entries no index and zero totals', () => {
    const chart = tinyOk();
    chart.key.push({ symbol: 'courier:Q', brand: 'DMC', code: '666', name: 'Red' });
    const q = rowsOf(chart).find((r) => r.symbol === 'courier:Q')!;
    expect(q).toMatchObject({ index: null, done: 0, total: 0, disputed: true });
  });

  it('counts a duplicated symbol on its first row only', () => {
    const rows = rowsOf(tinyWithDuplicate(), [0]);
    expect(rows.map((r) => [r.symbol, r.code, r.repeat])).toEqual([
      ['ursa:A', '310', false],
      ['ursa:A', '321', true],
      ['courier:B', '666', false],
    ]);
    expect(rows[0]).toMatchObject({ done: 1, total: 2 });
  });

  it('filters all / on chart / disputed', () => {
    const chart = tinyWithMissingKey();
    chart.key.push({ symbol: 'courier:Q', brand: 'DMC', code: '666', name: 'Red' });
    const rows = rowsOf(chart);
    expect(filterRows(rows, 'all').map((r) => r.symbol)).toEqual(['ursa:A', 'courier:Q', 'ursa:Z']);
    expect(filterRows(rows, 'on-chart').map((r) => r.symbol)).toEqual(['ursa:A', 'ursa:Z']);
    expect(filterRows(rows, 'disputed').map((r) => r.symbol)).toEqual(['courier:Q', 'ursa:Z']);
  });
});

describe('stitchTotals', () => {
  it('sums done and total over non-empty cells only', () => {
    // cells: 1, 0 (empty), 2, 1
    const cells = new Uint16Array([1, 0, 2, 1]);
    const p = applyMarks(createProgress(4), [0, 1, 2], true, 100);
    expect(stitchTotals(countBySymbol(p, cells))).toEqual({ done: 2, total: 3 });
    expect(stitchTotals(new Map())).toEqual({ done: 0, total: 0 });
  });
});
