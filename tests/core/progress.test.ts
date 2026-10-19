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
});
