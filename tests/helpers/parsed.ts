// Parses each chart fixture at most once per test process (Ruling 4).
import { parseChartPdf } from '../../src/core/pdf/parseChart';
import type { Chart, ParseReport, ParseResult } from '../../src/core/types';
import { bytes } from './loadPdf';

export type ParsedChart = { kind: 'chart'; chart: Chart; report: ParseReport };

const cache = new Map<string, Promise<ParseResult>>();

/** Raw (cached) parse result of a fixture. */
export function parsedFixture(name: string): Promise<ParseResult> {
  let result = cache.get(name);
  if (!result) {
    result = parseChartPdf(bytes(name));
    cache.set(name, result);
  }
  return result;
}

async function chartOf(name: string): Promise<ParsedChart> {
  const r = await parsedFixture(name);
  if (r.kind !== 'chart') throw new Error(`${name}: expected a chart, got ${JSON.stringify(r)}`);
  return r;
}

export const parsedWhatDwells = () => chartOf('what-dwells.pdf');
export const parsedDragon = () => chartOf('stained-glass-dragon.pdf');
