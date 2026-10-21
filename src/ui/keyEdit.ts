// Pure key edits for the key-edit screen. Each returns a new Chart that shares
// the cells with the input; the input is never mutated.
import { dmcName } from '../core/dmc';
import type { Chart, KeyEntry, SymbolId } from '../core/types';

export interface KeyFix {
  code: string;
  name?: string;
}

/** '01' and '1', 'blanc' and 'BLANC' are the same thread. */
export const sameCode = (a: string, b: string): boolean => {
  const norm = (c: string) => c.trim().toLowerCase().replace(/^0+(?=.)/, '');
  return norm(a) === norm(b);
};

/**
 * Assigns a DMC colour to a symbol. An existing key entry of that symbol is
 * changed in place (strands and stitches kept); with several entries for the
 * symbol (duplicate) they collapse into one at the first entry's position,
 * keeping the stitch count only from an entry that already had that code.
 * Without an entry a new one is appended. The name is the given one, else the
 * DMC name, else the code.
 */
export function applyKeyFix(chart: Chart, symbol: SymbolId, fix: KeyFix): Chart {
  const code = fix.code.trim();
  const name = fix.name?.trim() || dmcName(code) || code;
  const entries = chart.key.filter((e) => e.symbol === symbol);
  if (entries.length === 0) {
    return { ...chart, key: [...chart.key, { symbol, brand: 'DMC', code, name }] };
  }
  const base = entries.length === 1 ? entries[0] : (entries.find((e) => sameCode(e.code, code)) ?? withoutStitches(entries[0]));
  const fixed: KeyEntry = { ...base, brand: 'DMC', code, name };
  const first = chart.key.findIndex((e) => e.symbol === symbol);
  const key = chart.key.flatMap((e, i) => (e.symbol !== symbol ? [e] : i === first ? [fixed] : []));
  return { ...chart, key };
}

function withoutStitches(e: KeyEntry): KeyEntry {
  const { stitches: _drop, ...rest } = e;
  return rest;
}

/** Changes the name of the symbol's key entry (the first one, if duplicated). */
export function renameEntry(chart: Chart, symbol: SymbolId, name: string): Chart {
  const i = chart.key.findIndex((e) => e.symbol === symbol);
  if (i < 0) return chart;
  return { ...chart, key: chart.key.map((e, k) => (k === i ? { ...e, name } : e)) };
}
