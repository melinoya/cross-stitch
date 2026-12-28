import { describe, expect, it } from 'vitest';
import { issueSymbol, reconcile, symbolCellCounts } from '../../src/core/reconcile';
import { hasFixture } from '../helpers/loadPdf';
import { parsedDragon, parsedWhatDwells } from '../helpers/parsed';
import {
  tinyNoStitches,
  tinyOk,
  tinyWithDuplicate,
  tinyWithKeyNotOnChart,
  tinyWithMissingKey,
  tinyWithUnknownColor,
  tinyWithWrongCount,
} from '../helpers/tinyCharts';

describe('reconcile', () => {
  it('is clean for a consistent chart and a key without stitches', () => {
    expect(reconcile(tinyOk())).toEqual([]);
    expect(reconcile(tinyNoStitches())).toEqual([]);
  });
  it('finds a symbol missing from the key', () => {
    expect(reconcile(tinyWithMissingKey())).toContainEqual({
      kind: 'symbol-not-in-key',
      symbol: 'ursa:Z',
      cells: 1,
    });
  });
  it('finds duplicate symbols', () => {
    const issues = reconcile(tinyWithDuplicate());
    expect(issues.map((i) => i.kind)).toContain('duplicate-symbol');
    expect(issues.map((i) => i.kind)).not.toContain('count-mismatch');
    const d = issues.find((i) => i.kind === 'duplicate-symbol');
    expect(d && d.kind === 'duplicate-symbol' && d.entries.map((e) => e.code)).toEqual(['310', '321']);
  });
  it('finds wrong counts', () => {
    const issues = reconcile(tinyWithWrongCount());
    expect(issues.map((i) => i.kind)).toContain('count-mismatch');
    expect(issues[0]).toMatchObject({ kind: 'count-mismatch', onChart: 2 });
  });
  it('finds key entries not on the chart', () => {
    expect(reconcile(tinyWithKeyNotOnChart()).map((i) => i.kind)).toEqual(['key-not-on-chart']);
  });
  it('finds unknown colors', () => {
    expect(reconcile(tinyWithUnknownColor()).map((i) => i.kind)).toEqual(['unknown-color']);
  });
  it('orders issues by kind', () => {
    const c = tinyWithMissingKey();
    c.key = [{ symbol: 'courier:Q', brand: 'DMC', code: '99999', name: 'x', stitches: 3 }];
    expect(reconcile(c).map((i) => i.kind)).toEqual(['symbol-not-in-key', 'symbol-not-in-key', 'key-not-on-chart', 'unknown-color']);
  });
  it.skipIf(!hasFixture('what-dwells.pdf'))('What Dwells is consistent', async () => {
    expect(reconcile((await parsedWhatDwells()).chart)).toEqual([]);
  });
  it.skipIf(!hasFixture('stained-glass-dragon.pdf'))('Dragon is consistent', async () => {
    const issues = reconcile((await parsedDragon()).chart);
    expect(issues).toEqual([]);
  });
});

describe('symbolCellCounts and issueSymbol', () => {
  it('counts cells per chart symbol, without the empty symbol', () => {
    // tinyOk cells: ursa:A, ursa:A, courier:B, empty
    expect(symbolCellCounts(tinyOk())).toEqual(new Map([['ursa:A', 2], ['courier:B', 1]]));
  });

  it('names the symbol of every issue kind', () => {
    expect(reconcile(tinyWithMissingKey()).map(issueSymbol)).toEqual(['ursa:Z']);
    expect(reconcile(tinyWithDuplicate()).map(issueSymbol)).toEqual(
      reconcile(tinyWithDuplicate()).map((i) => ('symbol' in i ? i.symbol : i.entry.symbol)),
    );
    expect(reconcile(tinyWithWrongCount()).map(issueSymbol).length).toBeGreaterThan(0);
  });
});
