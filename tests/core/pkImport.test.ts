import { describe, it, expect } from 'vitest';
import { encode } from '@msgpack/msgpack';
import { readPkProgress, alignPk, pkToProgress, type PkProgress } from '../../src/core/pkImport';
import { applyMarks, canUndo, createProgress, replaceProgress } from '../../src/core/progress';
import type { Chart } from '../../src/core/types';
import { bytes, hasFixture } from '../helpers/loadPdf';
import { parsedWhatDwells, parsedDragon } from '../helpers/parsed';

const pkFile = () => new Uint8Array(bytes('what-dwells.pk_progress'));

function tsBytes(seconds: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, seconds);
  return b;
}
function raw(ext: number, data: Uint8Array) {
  // hand-built fixext/ext8 so we control the payload
  const head = data.length === 4 ? [0xd6] : data.length === 8 ? [0xd7] : [0xc7, data.length];
  return new Uint8Array([...head, ext & 0xff, ...data]);
}
function fileWith(cells: unknown[]): Uint8Array {
  return encode(['PatternKeeperAndroid', 'chart_progress', 1, [2, 'x', [], cells, {}, {}]]);
}

describe('pk import', () => {
  it.skipIf(!hasFixture('what-dwells.pdf', 'what-dwells.pk_progress'))('reads the example file and aligns it to What Dwells', async () => {
    const wd = (await parsedWhatDwells()).chart;
    const pk = readPkProgress(pkFile()) as PkProgress;
    expect(pk.cells).toHaveLength(201450);
    expect(pk.stitchedCount).toBe(8980);
    const t0 = performance.now();
    expect(alignPk(pk, wd)).toEqual({ width: 395, height: 510, dx: 5, dy: 5 });
    expect(performance.now() - t0).toBeLessThan(1000);
    const out = pkToProgress(pk, wd, { width: 395, dx: 5, dy: 5 });
    expect(out.stitched.reduce((a, b) => a + b, 0)).toBe(8980);
    let stamped = 0;
    for (let i = 0; i < out.stitched.length; i++) {
      if (out.markedAt[i] > 0) {
        stamped++;
        expect(out.stitched[i]).toBe(1);
      }
    }
    expect(stamped).toBeLessThanOrEqual(8980);
    const p = replaceProgress(
      applyMarks(createProgress(386 * 500), [0], true, 1),
      out.stitched,
      out.markedAt,
    );
    expect(p.count).toBe(8980);
    expect(canUndo(p)).toBe(false);
  });

  it.skipIf(!hasFixture('stained-glass-dragon.pdf', 'what-dwells.pk_progress'))('rejects the example against Dragon', async () => {
    const dragon = (await parsedDragon()).chart;
    const pk = readPkProgress(pkFile()) as PkProgress;
    const r = alignPk(pk, dragon);
    expect('error' in r).toBe(true);
  });

  it('rejects non-progress input without throwing', () => {
    expect('error' in readPkProgress(new Uint8Array([1, 2, 3]))).toBe(true);
    expect('error' in readPkProgress(new Uint8Array([0xc1, 0xff]))).toBe(true);
    expect('error' in readPkProgress(encode(['Other', 'chart_progress', 1, [2, 'x', [], [], {}, {}]]))).toBe(true);
    expect('error' in readPkProgress(encode(['PatternKeeperAndroid', 'other', 1, []]))).toBe(true);
    expect('error' in readPkProgress(encode(['PatternKeeperAndroid', 'chart_progress', 1, [2, 'x', [], 5]]))).toBe(true);
    expect('error' in readPkProgress(fileWith([[1, true], 7]))).toBe(true);
    expect('error' in readPkProgress(fileWith([[1, 'yes']]))).toBe(true);
    expect('error' in readPkProgress(new Uint8Array(0))).toBe(true);
  });

  it('keeps timestamps in seconds and maps service values to 0', () => {
    const cells = [
      [tsBytes(1_700_000_000), true],
      [tsBytes(0), false],
    ];
    // build by hand so the ext payload is exact
    const parts: number[] = [];
    const push = (u: Uint8Array) => parts.push(...u);
    const twelve = new Uint8Array(12);
    new DataView(twelve.buffer).setUint32(0, 0);
    new DataView(twelve.buffer).setBigInt64(4, -5n);
    const huge = new Uint8Array(12);
    new DataView(huge.buffer).setBigInt64(4, 1n << 40n);
    const bad = new Uint8Array(3);
    const eight = new Uint8Array(8);
    new DataView(eight.buffer).setUint32(0, 0);
    new DataView(eight.buffer).setUint32(4, 1_650_000_000);
    const items = [
      [raw(-1, cells[0][0] as Uint8Array), 0xc3],
      [raw(-1, twelve), 0xc3],
      [raw(-1, huge), 0xc3],
      [raw(-1, bad), 0xc3],
      [raw(-1, eight), 0xc3],
      [raw(5, tsBytes(9)), 0xc3],
    ];
    parts.push(0x94, 0xb4);
    push(new TextEncoder().encode('PatternKeeperAndroid'));
    parts.push(0xae);
    push(new TextEncoder().encode('chart_progress'));
    parts.push(0x01, 0x94, 0x02, 0xa0, 0x90, 0x90 + items.length);
    for (const [ext, b] of items) {
      parts.push(0x92);
      push(ext as Uint8Array);
      parts.push(b as number);
    }
    const pk = readPkProgress(new Uint8Array(parts)) as PkProgress;
    expect('error' in pk).toBe(false);
    expect(pk.cells.map((c) => c.at)).toEqual([1_700_000_000, 0, 0, 0, 1_650_000_000, 0]);
  });

  it('aligns a tiny synthetic grid and handles zero stitched cells', () => {
    const chart: Chart = {
      title: 't', width: 4, height: 3, symbols: ['', 'a', 'b', 'c'],
      cells: new Uint16Array([1, 1, 2, 2, 1, 3, 3, 2, 1, 1, 2, 3]), key: [],
    };
    const empty = readPkProgress(fileWith(new Array(6 * 5).fill(0).map(() => [0, false]))) as PkProgress;
    expect(alignPk(empty, chart)).toEqual({ width: 5, height: 6, dx: 0, dy: 1 });
    const none = readPkProgress(fileWith([[0, false]])) as PkProgress;
    expect('error' in alignPk(none, chart)).toBe(true);
  });
});
