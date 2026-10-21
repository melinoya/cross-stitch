// Pure data for the key tab and the progress counters: one row per key entry
// plus chart symbols missing from the key, the three filters, and the number
// formatting used on the chart screen.
import { dmcColor, dmcName } from '../../core/dmc';
import { issueSymbol, type KeyIssue } from '../../core/reconcile';
import type { Chart, KeyEntry, SymbolId } from '../../core/types';

export interface KeyRow {
  symbol: SymbolId;
  /** Index into chart.symbols, null when the symbol is not on the chart. */
  index: number | null;
  /** DMC code, null for a chart symbol missing from the key. */
  code: string | null;
  name: string;
  /** '#RRGGBB', null when the code is unknown or missing. */
  color: string | null;
  done: number;
  total: number;
  /**
   * A later key entry for a symbol already listed (duplicate): its cells are
   * counted on the first row, so this row shows no counts.
   */
  repeat: boolean;
  /** The symbol takes part in a reconcile issue. */
  disputed: boolean;
}

export type KeyFilter = 'all' | 'on-chart' | 'disputed';

/** Key entries in key order, then chart symbols missing from the key in chart order. */
export function keyRows(
  chart: Chart,
  counts: ReadonlyMap<number, { done: number; total: number }>,
  issues: readonly KeyIssue[],
): KeyRow[] {
  const disputed = new Set(issues.map(issueSymbol));
  const indexOf = new Map(chart.symbols.map((s, i) => [s, i] as const));
  const row = (symbol: SymbolId, entry: KeyEntry | null, repeat = false): KeyRow => {
    const index = indexOf.get(symbol) ?? null;
    const c = index === null ? undefined : counts.get(index);
    return {
      symbol,
      index: index === 0 ? null : index,
      code: entry ? entry.code : null,
      name: entry ? displayName(entry) : '',
      color: entry ? dmcColor(entry.code) : null,
      done: c?.done ?? 0,
      total: c?.total ?? 0,
      repeat,
      disputed: disputed.has(symbol),
    };
  };
  const inKey = new Set(chart.key.map((e) => e.symbol));
  const rows = chart.key.map((e, k) => row(e.symbol, e, chart.key.findIndex((f) => f.symbol === e.symbol) < k));
  chart.symbols.forEach((s, i) => {
    if (i > 0 && !inKey.has(s) && (counts.get(i)?.total ?? 0) > 0) rows.push(row(s, null));
  });
  return rows;
}

export function filterRows(rows: readonly KeyRow[], filter: KeyFilter): KeyRow[] {
  if (filter === 'on-chart') return rows.filter((r) => r.total > 0);
  if (filter === 'disputed') return rows.filter((r) => r.disputed);
  return [...rows];
}

/** The key's name, or the full DMC name when the key name is empty or a truncated prefix of it. */
export function displayName(entry: KeyEntry): string {
  const full = dmcName(entry.code);
  const name = entry.name.trim();
  if (!full) return name;
  if (name === '') return full;
  return full.length > name.length && full.toLowerCase().startsWith(name.toLowerCase()) ? full : name;
}

/** Percent rounded down to 0.1 with a decimal comma; '<0,1' below a tenth, 100 only when done. */
export function formatPercent(done: number, total: number): string {
  if (total <= 0 || done <= 0) return '0';
  if (done >= total) return '100';
  const tenths = Math.min(999, Math.floor((done * 1000) / total));
  if (tenths === 0) return '<0,1';
  return tenths % 10 === 0 ? String(tenths / 10) : `${Math.floor(tenths / 10)},${tenths % 10}`;
}

/** 193 000 with a non-breaking space between thousands. */
export function formatCount(n: number): string {
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/** Overall «вышито / всего» from countBySymbol: empty cells are not counted, even when stitched. */
export function stitchTotals(counts: ReadonlyMap<number, { done: number; total: number }>): { done: number; total: number } {
  let done = 0;
  let total = 0;
  for (const c of counts.values()) {
    done += c.done;
    total += c.total;
  }
  return { done, total };
}
