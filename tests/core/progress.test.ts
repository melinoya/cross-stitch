import { describe, expect, it } from 'vitest';
import {
  applyMarks, canUndo, countBySymbol, createProgress, isStitched, replaceProgress, undoLast,
  type Progress,
} from '../../src/core/progress';

function undoAll(p: Progress): number {
  let n = 0;
  for (let r = undoLast(p); r; r = undoLast(p)) {
    p = r.progress;
    n++;
  }
  return n;
}

describe('Progress', () => {
  it('applies, undoes and restores mark time', () => {
    let p = createProgress(10);
    p = applyMarks(p, [1, 2, 3], true, 1000);
    expect(p.count).toBe(3);
    expect(p.markedAt[2]).toBe(1000);
    p = applyMarks(p, [2, 3], false, 2000);
    expect(p.markedAt[2]).toBe(0);
    expect(p.count).toBe(1);
    const r = undoLast(p)!;
    expect(r.cells).toEqual([2, 3]);
    p = r.progress;
    expect(isStitched(p, 2)).toBe(true);
    expect(p.markedAt[2]).toBe(1000);
    expect(p.count).toBe(3);
  });

  it('limits undo depth to 100', () => {
    let p = createProgress(10);
    for (let i = 0; i < 120; i++) p = applyMarks(p, [i % 10], i % 2 === 0, i);
    expect(p.undo.length).toBe(100);
    let n = 0;
    for (let r = undoLast(p); r; r = undoLast(p)) {
      p = r.progress;
      n++;
    }
    expect(n).toBe(100);
    expect(canUndo(p)).toBe(false);
  });

  it('ignores empty lists', () => {
    const p = createProgress(4);
    const q = applyMarks(p, [], true, 1);
    expect(q).toBe(p);
    expect(canUndo(q)).toBe(false);
  });

  it('replaceProgress resets undo and counter', () => {
    let p = createProgress(4);
    p = applyMarks(p, [0], true, 1);
    p = replaceProgress(p, new Uint8Array([1, 1, 0, 0]), new Uint32Array([5, 6, 0, 0]));
    expect(canUndo(p)).toBe(false);
    expect(p.count).toBe(2);
  });

  it('counts by symbol skipping empty', () => {
    let p = createProgress(4);
    p = applyMarks(p, [1, 2], true, 1);
    const m = countBySymbol(p, new Uint16Array([0, 1, 2, 1]));
    expect(m.get(0)).toBeUndefined();
    expect(m.get(1)).toEqual({ done: 1, total: 2 });
    expect(m.get(2)).toEqual({ done: 1, total: 1 });
  });

  it('handles duplicate indexes in one apply and undo', () => {
    let p = createProgress(4);
    p = applyMarks(p, [1, 1], true, 7);
    expect(p.count).toBe(1);
    p = undoLast(p)!.progress;
    expect(p.count).toBe(0);
    expect(isStitched(p, 1)).toBe(false);
    expect(p.markedAt[1]).toBe(0);
  });

  it('apply on an already stitched cell then undo keeps prior state', () => {
    let p = createProgress(4);
    p = applyMarks(p, [0], true, 10);
    p = applyMarks(p, [0], true, 20);
    expect(p.count).toBe(1);
    p = undoLast(p)!.progress;
    expect(p.count).toBe(1);
    expect(p.markedAt[0]).toBe(10);
  });

  it('normalises stitched values and validates replaceProgress length', () => {
    let p = createProgress(3, new Uint8Array([2, 0, 255]));
    expect(p.count).toBe(2);
    expect(isStitched(p, 0)).toBe(true);
    p = applyMarks(p, [0], false, 1);
    expect(p.count).toBe(1);
    expect(() => replaceProgress(p, new Uint8Array(2), new Uint32Array(2))).toThrow(/expected 3/);
  });

  it('createProgress copies its inputs and throws on length mismatch', () => {
    const s = new Uint8Array([1, 0, 0]);
    const p = createProgress(3, s);
    s[1] = 1;
    expect(p.stitched[1]).toBe(0);
    expect(() => createProgress(3, new Uint8Array(2))).toThrow(/expected 3/);
    expect(() => createProgress(3, undefined, new Uint32Array(4))).toThrow(/expected 3/);
  });

  it('does not mutate the input progress', () => {
    const p0 = applyMarks(createProgress(4), [0], true, 5);
    const p1 = applyMarks(p0, [0, 1], false, 6);
    expect(Array.from(p0.stitched)).toEqual([1, 0, 0, 0]);
    expect(Array.from(p0.markedAt)).toEqual([5, 0, 0, 0]);
    expect(p0.count).toBe(1);
    expect(p0.undo.length).toBe(1);
    const r = undoLast(p1)!;
    expect(Array.from(p1.stitched)).toEqual([0, 0, 0, 0]);
    expect(p1.count).toBe(0);
    expect(p1.undo.length).toBe(2);
    expect(r.progress).not.toBe(p1);
    expect(undoAll(p1)).toBe(2);
    expect(p1.undo.length).toBe(2);
  });
});
