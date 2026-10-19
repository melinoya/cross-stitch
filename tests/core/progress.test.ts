import { describe, expect, it } from 'vitest';
import { Progress } from '../../src/core/progress';

describe('Progress', () => {
  it('applies, undoes and restores mark time', () => {
    const p = new Progress(10);
    p.apply([1, 2, 3], true, 1000);
    expect(p.countStitched()).toBe(3);
    expect(p.markedAt[2]).toBe(1000);
    p.apply([2, 3], false, 2000);
    expect(p.markedAt[2]).toBe(0);
    expect(p.countStitched()).toBe(1);
    expect(p.undo()).toEqual([2, 3]);
    expect(p.isStitched(2)).toBe(true);
    expect(p.markedAt[2]).toBe(1000);
    expect(p.countStitched()).toBe(3);
  });

  it('limits undo depth to 100', () => {
    const p = new Progress(10);
    for (let i = 0; i < 120; i++) p.apply([i % 10], i % 2 === 0, i);
    let n = 0;
    while (p.undo()) n++;
    expect(n).toBe(100);
    expect(p.canUndo()).toBe(false);
  });

  it('ignores empty lists', () => {
    const p = new Progress(4);
    p.apply([], true, 1);
    expect(p.canUndo()).toBe(false);
  });

  it('replaceAll resets undo and counter', () => {
    const p = new Progress(4);
    p.apply([0], true, 1);
    p.replaceAll(new Uint8Array([1, 1, 0, 0]), new Uint32Array([5, 6, 0, 0]));
    expect(p.canUndo()).toBe(false);
    expect(p.countStitched()).toBe(2);
  });

  it('counts by symbol skipping empty', () => {
    const p = new Progress(4);
    p.apply([1, 2], true, 1);
    const m = p.countBySymbol(new Uint16Array([0, 1, 2, 1]));
    expect(m.get(0)).toBeUndefined();
    expect(m.get(1)).toEqual({ done: 1, total: 2 });
    expect(m.get(2)).toEqual({ done: 1, total: 1 });
  });

  it('handles duplicate indexes in one apply and undo', () => {
    const p = new Progress(4);
    p.apply([1, 1], true, 7);
    expect(p.countStitched()).toBe(1);
    p.undo();
    expect(p.countStitched()).toBe(0);
    expect(p.isStitched(1)).toBe(false);
    expect(p.markedAt[1]).toBe(0);
  });

  it('apply on an already stitched cell then undo keeps prior state', () => {
    const p = new Progress(4);
    p.apply([0], true, 10);
    p.apply([0], true, 20);
    expect(p.countStitched()).toBe(1);
    p.undo();
    expect(p.countStitched()).toBe(1);
    expect(p.markedAt[0]).toBe(10);
  });

  it('normalises stitched values and validates replaceAll length', () => {
    const p = new Progress(3, new Uint8Array([2, 0, 255]));
    expect(p.countStitched()).toBe(2);
    expect(p.isStitched(0)).toBe(true);
    p.apply([0], false, 1);
    expect(p.countStitched()).toBe(1);
    expect(() => p.replaceAll(new Uint8Array(2), new Uint32Array(2))).toThrow(/expected 3/);
  });
});
