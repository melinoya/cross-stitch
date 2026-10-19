// Test helpers for reading a parsed Chart.
import type { Chart, SymbolId } from '../../src/core/types';

/** Number of cells that hold a symbol (index 0 is the empty cell). */
export function countFilled(chart: Chart): number {
  let n = 0;
  for (const v of chart.cells) if (v !== 0) n++;
  return n;
}

/** Number of cells that hold the given symbol. */
export function countSymbol(chart: Chart, symbol: SymbolId): number {
  const index = chart.symbols.indexOf(symbol);
  if (index <= 0) return 0;
  let n = 0;
  for (const v of chart.cells) if (v === index) n++;
  return n;
}

/** Symbol at design cell (col,row); '' for an empty cell. */
export function symbolAt(chart: Chart, col: number, row: number): SymbolId {
  return chart.symbols[chart.cells[row * chart.width + col]];
}
