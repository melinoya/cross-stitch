// Tiny 2x2 charts for key reconciliation tests (also reused by the key-edit screen tests).
import type { Chart, KeyEntry } from '../../src/core/types';

const entry = (symbol: string, code: string, stitches?: number): KeyEntry => ({
  symbol,
  brand: 'DMC',
  code,
  name: code,
  strands: 2,
  ...(stitches === undefined ? {} : { stitches }),
});

/** Build a 2x2 chart: cells are symbol ids ('' = empty), symbols listed in first-appearance order. */
function tiny(cells: string[], key: KeyEntry[]): Chart {
  const symbols = [''];
  const data = new Uint16Array(4);
  cells.forEach((s, i) => {
    if (s === '') return;
    let idx = symbols.indexOf(s);
    if (idx < 0) idx = symbols.push(s) - 1;
    data[i] = idx;
  });
  return { title: 'tiny', width: 2, height: 2, symbols, cells: data, key };
}

/** Consistent: key matches the chart exactly. */
export const tinyOk = (): Chart =>
  tiny(['ursa:A', 'ursa:A', 'courier:B', ''], [entry('ursa:A', '310', 2), entry('courier:B', '321', 1)]);

/** ursa:Z is on the chart (1 cell) but missing from the key. */
export const tinyWithMissingKey = (): Chart =>
  tiny(['ursa:A', 'ursa:A', 'ursa:Z', ''], [entry('ursa:A', '310', 2)]);

/** ursa:A appears on two key entries. */
export const tinyWithDuplicate = (): Chart =>
  tiny(['ursa:A', 'ursa:A', 'courier:B', ''], [
    entry('ursa:A', '310', 2),
    entry('ursa:A', '321', 1),
    entry('courier:B', '666', 1),
  ]);

/** Key says 5 stitches of ursa:A, the chart has 2. */
export const tinyWithWrongCount = (): Chart =>
  tiny(['ursa:A', 'ursa:A', '', ''], [entry('ursa:A', '310', 5)]);

/** Key entry courier:Q is not on the chart at all. */
export const tinyWithKeyNotOnChart = (): Chart =>
  tiny(['ursa:A', 'ursa:A', '', ''], [entry('ursa:A', '310', 2), entry('courier:Q', '321', 7)]);

/** Key code 99999 is not a DMC thread. */
export const tinyWithUnknownColor = (): Chart =>
  tiny(['ursa:A', 'ursa:A', '', ''], [entry('ursa:A', '99999', 2)]);

/** Key without stitches: counts are not checked. */
export const tinyNoStitches = (): Chart =>
  tiny(['ursa:A', 'ursa:A', '', ''], [entry('ursa:A', '310')]);
