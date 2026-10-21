import { describe, expect, it } from 'vitest';
import { canUndo, createProgress } from '../../src/core/progress';
import type { Chart } from '../../src/core/types';
import {
  clearSelection,
  focusSymbol,
  replaceMarks,
  initialSession,
  setMode,
  strokeEnd,
  strokeMove,
  strokeStart,
  tap,
  undo,
} from '../../src/ui/chartSession';

// 3x1 chart [A, B, A]; symbols[0] is the empty symbol.
function chart3(cells = [1, 2, 1]): Chart {
  return { title: 't', width: cells.length, height: 1, symbols: ['', 'courier:A', 'courier:B'], cells: Uint16Array.from(cells), key: [] };
}
const fresh = (c: Chart) => initialSession(createProgress(c.cells.length));
const st = (s: { progress: { stitched: Uint8Array } }) => [...s.progress.stitched];

describe('chart session', () => {
  it('runs the brief scenario', () => {
    const chart = chart3();
    let s = fresh(chart);
    s = tap(s, chart, 0, 0, 10);
    expect(s.highlight).toBe(1);
    expect(s.selected).toEqual({ col: 0, row: 0 });
    s = setMode(s, 'mark', 1);
    s = strokeStart(s, chart, 0, 0);
    s = strokeMove(s, chart, 1, 0);
    s = strokeMove(s, chart, 2, 0);
    s = strokeEnd(s, 11);
    expect(st(s)).toEqual([1, 0, 1]);
    s = tap(s, chart, 1, 0, 12);
    expect(st(s)).toEqual([1, 0, 1]);
    s = strokeStart(s, chart, 0, 0);
    s = strokeMove(s, chart, 2, 0);
    s = strokeEnd(s, 13);
    expect(st(s)).toEqual([0, 0, 0]);
    s = undo(s, 14);
    expect(st(s)).toEqual([1, 0, 1]);
    s = clearSelection(s, 15);
    expect(s.mode).toBe('view');
    expect(s.highlight).toBeNull();
    expect(s.selected).toBeNull();
  });

  it('does not touch progress until strokeEnd and records one undo action', () => {
    const chart = chart3();
    let s = setMode(tap(fresh(chart), chart, 0, 0, 1), 'mark', 1);
    const before = s.progress;
    s = strokeStart(s, chart, 0, 0);
    s = strokeMove(s, chart, 2, 0);
    expect(s.progress).toBe(before);
    expect(s.stroke).toEqual({ value: true, cells: [0, 2] });
    s = strokeMove(s, chart, 2, 0); // repeat is deduped
    expect(s.stroke!.cells).toEqual([0, 2]);
    s = strokeEnd(s, 5);
    expect(s.stroke).toBeNull();
    expect(s.progress.undo.length).toBe(1);
    expect(s.progress.markedAt[0]).toBe(5);
  });

  it('does not interpolate between moves (ChartCanvas bridges gaps)', () => {
    const chart = chart3([1, 1, 1]);
    let s = setMode(tap(fresh(chart), chart, 0, 0, 1), 'mark', 1);
    s = strokeStart(s, chart, 0, 0);
    s = strokeMove(s, chart, 2, 0);
    expect(s.stroke!.cells).toEqual([0, 2]);
  });

  it('an empty stroke leaves no undo action', () => {
    const chart = chart3();
    let s = setMode(tap(fresh(chart), chart, 0, 0, 1), 'mark', 1);
    s = strokeStart(s, chart, 1, 0); // B, not the highlight
    s = strokeMove(s, chart, 1, 0);
    s = strokeEnd(s, 2);
    expect(s.stroke).toBeNull();
    expect(canUndo(s.progress)).toBe(false);
  });

  it('only cells whose state differs from the stroke direction are pending', () => {
    const chart = chart3([1, 1, 1]);
    let s = setMode(tap(fresh(chart), chart, 0, 0, 1), 'mark', 1);
    s = strokeEnd(strokeMove(strokeStart(s, chart, 0, 0), chart, 0, 0), 2); // stitch 0
    s = strokeStart(s, chart, 1, 0); // unstitched -> mark
    s = strokeMove(s, chart, 0, 0); // already stitched, skipped
    expect(s.stroke).toEqual({ value: true, cells: [1] });
  });

  it('tapping an empty cell clears selection and highlight', () => {
    const chart = chart3([1, 0, 1]);
    let s = tap(fresh(chart), chart, 0, 0, 1);
    s = tap(s, chart, 1, 0, 2);
    expect(s.selected).toBeNull();
    expect(s.highlight).toBeNull();
    expect(s.mode).toBe('view');
  });

  it('mark tap toggles highlight cells as one undo action and ignores others', () => {
    const chart = chart3();
    let s = setMode(tap(fresh(chart), chart, 0, 0, 1), 'mark', 1);
    s = tap(s, chart, 1, 0, 2);
    expect(st(s)).toEqual([0, 0, 0]);
    expect(canUndo(s.progress)).toBe(false);
    s = tap(s, chart, 2, 0, 3);
    expect(st(s)).toEqual([0, 0, 1]);
    s = tap(s, chart, 2, 0, 4);
    expect(st(s)).toEqual([0, 0, 0]);
    expect(s.progress.undo.length).toBe(2);
  });

  it('setMode(mark) is ignored without a highlight', () => {
    const chart = chart3();
    expect(setMode(fresh(chart), 'mark', 1).mode).toBe('view');
  });

  it('a stroke does nothing outside mark mode or without start', () => {
    const chart = chart3();
    let s = tap(fresh(chart), chart, 0, 0, 1);
    expect(strokeStart(s, chart, 0, 0).stroke).toBeNull();
    s = setMode(s, 'mark', 1);
    expect(strokeMove(s, chart, 0, 0).stroke).toBeNull();
    expect(strokeEnd(s, 1)).toBe(s);
  });

  it('undo with nothing to undo returns the same state', () => {
    const s = fresh(chart3());
    expect(undo(s, 1)).toBe(s);
  });
});

describe('stroke direction', () => {
  it('is set by the first highlight-symbol cell, even if the stroke starts on another colour', () => {
    const chart = chart3([2, 1, 1, 2, 1]); // B A A B A
    let s = setMode(tap(fresh(chart), chart, 1, 0, 1), 'mark', 1);
    s = tap(s, chart, 2, 0, 2); // stitch A at 2
    s = strokeStart(s, chart, 0, 0); // starts on B
    expect(s.stroke).toEqual({ value: null, cells: [] });
    s = strokeMove(s, chart, 1, 0); // first A, unstitched -> mark
    s = strokeMove(s, chart, 2, 0); // stitched A, skipped
    s = strokeMove(s, chart, 3, 0);
    s = strokeMove(s, chart, 4, 0);
    expect(s.stroke).toEqual({ value: true, cells: [1, 4] });
    s = strokeEnd(s, 3);
    expect(st(s)).toEqual([0, 1, 1, 0, 1]);
  });

  it('unmarks when the first highlight cell reached is stitched', () => {
    const chart = chart3([2, 1, 1, 2, 1]);
    let s = setMode(tap(fresh(chart), chart, 1, 0, 1), 'mark', 1);
    s = tap(s, chart, 2, 0, 2);
    s = tap(s, chart, 4, 0, 3);
    s = strokeStart(s, chart, 3, 0); // B
    s = strokeMove(s, chart, 2, 0); // stitched A -> unmark
    s = strokeMove(s, chart, 1, 0); // unstitched A, skipped
    s = strokeEnd(s, 4);
    expect(st(s)).toEqual([0, 0, 0, 0, 1]);
  });

  it('a stroke that never reaches the highlight leaves no action', () => {
    const chart = chart3([2, 1, 2]);
    let s = setMode(tap(fresh(chart), chart, 1, 0, 1), 'mark', 1);
    const before = s.progress;
    s = strokeEnd(strokeMove(strokeStart(s, chart, 0, 0), chart, 0, 0), 2);
    expect(s.stroke).toBeNull();
    expect(s.progress).toBe(before);
  });
});

describe('focusSymbol and replaceMarks', () => {
  it('focusSymbol highlights a symbol in view mode without a selected cell', () => {
    const chart = chart3();
    let s = setMode(tap(fresh(chart), chart, 0, 0, 1), 'mark', 1);
    s = strokeStart(s, chart, 0, 0);
    s = focusSymbol(s, 2);
    expect(s).toMatchObject({ highlight: 2, selected: null, mode: 'view', stroke: null });
  });

  it('replaceMarks swaps progress, drops undo and any pending stroke', () => {
    const chart = chart3();
    let s = setMode(tap(fresh(chart), chart, 0, 0, 1), 'mark', 1);
    s = tap(s, chart, 0, 0, 2);
    s = strokeStart(s, chart, 2, 0);
    s = replaceMarks(s, Uint8Array.from([0, 1, 1]), Uint32Array.from([0, 7, 8]));
    expect(st(s)).toEqual([0, 1, 1]);
    expect(s.progress.count).toBe(2);
    expect(canUndo(s.progress)).toBe(false);
    expect(s.stroke).toBeNull();
  });
});

describe('actions during an active stroke commit it first', () => {
  const marking = () => {
    const chart = chart3();
    let s = setMode(tap(fresh(chart), chart, 0, 0, 1), 'mark', 1);
    s = tap(s, chart, 2, 0, 2); // earlier action: stitch 2
    s = strokeStart(s, chart, 0, 0); // pending: stitch 0
    return { chart, s };
  };

  it('setMode commits the pending stroke', () => {
    const { s } = marking();
    const r = setMode(s, 'view', 9);
    expect(r.stroke).toBeNull();
    expect(r.mode).toBe('view');
    expect(st(r)).toEqual([1, 0, 1]);
    expect(r.progress.markedAt[0]).toBe(9);
    expect(r.progress.undo.length).toBe(2);
  });

  it('clearSelection commits the pending stroke', () => {
    const { s } = marking();
    const r = clearSelection(s, 9);
    expect(r).toMatchObject({ stroke: null, mode: 'view', highlight: null, selected: null });
    expect(st(r)).toEqual([1, 0, 1]);
    expect(r.progress.undo.length).toBe(2);
  });

  it('undo commits the pending stroke and then undoes it, keeping the earlier action', () => {
    const { s } = marking();
    const r = undo(s, 9);
    expect(r.stroke).toBeNull();
    expect(st(r)).toEqual([0, 0, 1]);
    expect(r.progress.undo.length).toBe(1);
  });

  it('a stroke without a direction yet commits nothing', () => {
    const chart = chart3([2, 1, 2]);
    const s = strokeStart(setMode(tap(fresh(chart), chart, 1, 0, 1), 'mark', 1), chart, 0, 0);
    const r = setMode(s, 'view', 9);
    expect(r.stroke).toBeNull();
    expect(r.progress).toBe(s.progress);
  });
});
