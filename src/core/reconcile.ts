import { dmcColor } from './dmc';
import type { Chart, KeyEntry, SymbolId } from './types';

export type KeyIssue =
  | { kind: 'symbol-not-in-key'; symbol: SymbolId; cells: number }
  | { kind: 'key-not-on-chart'; entry: KeyEntry }
  | { kind: 'count-mismatch'; entry: KeyEntry; onChart: number }
  | { kind: 'duplicate-symbol'; symbol: SymbolId; entries: KeyEntry[] }
  | { kind: 'unknown-color'; entry: KeyEntry };

const bySymbol = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * Compare the key with what is actually on the chart.
 * Issues are grouped by kind (order of the KeyIssue union), then sorted by symbol.
 */
export function reconcile(chart: Chart): KeyIssue[] {
  const counts = new Array<number>(chart.symbols.length).fill(0);
  for (const v of chart.cells) counts[v]++;
  const onChart = new Map<SymbolId, number>();
  for (let i = 1; i < chart.symbols.length; i++) onChart.set(chart.symbols[i], counts[i]);

  const entriesBySymbol = new Map<SymbolId, KeyEntry[]>();
  for (const e of chart.key) {
    const list = entriesBySymbol.get(e.symbol);
    if (list) list.push(e);
    else entriesBySymbol.set(e.symbol, [e]);
  }

  const notInKey: KeyIssue[] = [];
  for (const [symbol, cells] of onChart) {
    if (cells > 0 && !entriesBySymbol.has(symbol)) {
      notInKey.push({ kind: 'symbol-not-in-key', symbol, cells });
    }
  }
  const keyNotOnChart: KeyIssue[] = [];
  const mismatch: KeyIssue[] = [];
  const duplicates: KeyIssue[] = [];
  const unknown: KeyIssue[] = [];
  for (const [symbol, entries] of entriesBySymbol) {
    const cells = onChart.get(symbol) ?? 0;
    if (entries.length > 1) {
      // Which entry owns the cells is ambiguous, so no per-entry count check here.
      duplicates.push({ kind: 'duplicate-symbol', symbol, entries });
    }
    for (const entry of entries) {
      if (cells === 0) keyNotOnChart.push({ kind: 'key-not-on-chart', entry });
      else if (entries.length === 1 && entry.stitches !== undefined && entry.stitches !== cells) {
        mismatch.push({ kind: 'count-mismatch', entry, onChart: cells });
      }
    }
  }
  for (const entry of chart.key) {
    if (dmcColor(entry.code) === null) unknown.push({ kind: 'unknown-color', entry });
  }

  const sym = (i: KeyIssue) => ('symbol' in i ? i.symbol : i.entry.symbol);
  const sorted = (list: KeyIssue[]) => list.sort((a, b) => bySymbol(sym(a), sym(b)));
  return [
    ...sorted(notInKey),
    ...sorted(keyNotOnChart),
    ...sorted(mismatch),
    ...sorted(duplicates),
    ...sorted(unknown),
  ];
}
