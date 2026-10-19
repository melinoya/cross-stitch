import { describe, expect, it } from 'vitest';
import { createGestureRecognizer } from '../../src/ui/chart/gestures';

describe('gestures', () => {
  it('tap', () => {
    const g = createGestureRecognizer(() => 'view');
    g.down(1, 50, 50, 0);
    expect(g.up(1, 52, 51, 100)).toEqual([{ type: 'tap', px: 52, py: 51 }]);
  });

  it('long press without moving emits nothing', () => {
    const g = createGestureRecognizer(() => 'view');
    g.down(1, 50, 50, 0);
    expect(g.up(1, 50, 50, 400)).toEqual([]);
  });

  it('view: one finger pans', () => {
    const g = createGestureRecognizer(() => 'view');
    g.down(1, 0, 0, 0);
    expect(g.move(1, 3, 0, 10)).toEqual([]);
    expect(g.move(1, 30, 0, 50)).toContainEqual({ type: 'pan', dx: 30, dy: 0 });
    expect(g.move(1, 35, 4, 60)).toEqual([{ type: 'pan', dx: 5, dy: 4 }]);
    expect(g.up(1, 35, 4, 70)).toEqual([]);
  });

  it('mark: one finger strokes', () => {
    const m = createGestureRecognizer(() => 'mark');
    m.down(1, 0, 0, 0);
    expect(m.move(1, 30, 0, 50)).toEqual([
      { type: 'stroke-start', px: 0, py: 0 },
      { type: 'stroke-move', px: 30, py: 0 },
    ]);
    expect(m.move(1, 40, 0, 60)).toEqual([{ type: 'stroke-move', px: 40, py: 0 }]);
    expect(m.up(1, 40, 0, 80)).toContainEqual({ type: 'stroke-end' });
  });

  it('mark: tap is a tap', () => {
    const m2 = createGestureRecognizer(() => 'mark');
    m2.down(1, 10, 10, 0);
    expect(m2.up(1, 11, 10, 80)).toEqual([{ type: 'tap', px: 11, py: 10 }]);
  });

  it('mark: slow press without moving is a tap', () => {
    const m = createGestureRecognizer(() => 'mark');
    m.down(1, 10, 10, 0);
    expect(m.up(1, 11, 10, 500)).toEqual([{ type: 'tap', px: 11, py: 10 }]);
  });

  it('view: slow press is not a tap', () => {
    const g = createGestureRecognizer(() => 'view');
    g.down(1, 10, 10, 0);
    expect(g.up(1, 11, 10, 500)).toEqual([]);
  });

  it('mark: two fingers pan/pinch without stroke', () => {
    const m = createGestureRecognizer(() => 'mark');
    m.down(1, 0, 0, 0);
    m.down(2, 100, 0, 5);
    const ev = m.move(2, 120, 0, 40);
    expect(ev.map((e) => e.type)).not.toContain('stroke-move');
    expect(ev).toContainEqual({ type: 'pinch', factor: 1.2, px: 60, py: 0 });
    expect(ev).toContainEqual({ type: 'pan', dx: 10, dy: 0 });
  });

  it('second finger during a stroke ends it', () => {
    const m = createGestureRecognizer(() => 'mark');
    m.down(1, 0, 0, 0);
    m.move(1, 30, 0, 20);
    expect(m.down(2, 100, 0, 30)).toEqual([{ type: 'stroke-end' }]);
  });

  it('view: remaining finger keeps panning, no tap', () => {
    const g = createGestureRecognizer(() => 'view');
    g.down(1, 0, 0, 0);
    g.down(2, 100, 0, 5);
    expect(g.up(2, 100, 0, 20)).toEqual([]);
    expect(g.move(1, 10, 0, 30)).toEqual([{ type: 'pan', dx: 10, dy: 0 }]);
    expect(g.up(1, 10, 0, 40)).toEqual([]);
  });

  it('mark: remaining finger does nothing until all up', () => {
    const m = createGestureRecognizer(() => 'mark');
    m.down(1, 0, 0, 0);
    m.down(2, 100, 0, 5);
    m.up(2, 100, 0, 20);
    expect(m.move(1, 50, 0, 30)).toEqual([]);
    expect(m.up(1, 50, 0, 40)).toEqual([]);
    m.down(1, 5, 5, 100);
    expect(m.up(1, 5, 5, 150)).toEqual([{ type: 'tap', px: 5, py: 5 }]);
  });

  it('ignores unknown pointer ids', () => {
    const g = createGestureRecognizer(() => 'view');
    expect(g.move(9, 1, 1, 0)).toEqual([]);
    expect(g.up(9, 1, 1, 0)).toEqual([]);
  });

  it('cancel mid-stroke ends the stroke', () => {
    const m = createGestureRecognizer(() => 'mark');
    m.down(1, 0, 0, 0);
    m.move(1, 30, 0, 20);
    expect(m.cancel(1)).toEqual([{ type: 'stroke-end' }]);
    m.down(1, 5, 5, 100);
    expect(m.up(1, 5, 5, 120)).toEqual([{ type: 'tap', px: 5, py: 5 }]);
  });

  it('cancel() clears stale pointers', () => {
    const g = createGestureRecognizer(() => 'view');
    g.down(1, 0, 0, 0);
    g.down(2, 50, 0, 1);
    expect(g.cancel()).toEqual([]);
    g.down(3, 5, 5, 100);
    expect(g.up(3, 5, 5, 120)).toEqual([{ type: 'tap', px: 5, py: 5 }]);
    const m = createGestureRecognizer(() => 'mark');
    m.down(1, 0, 0, 0);
    m.move(1, 30, 0, 20);
    expect(m.cancel()).toEqual([{ type: 'stroke-end' }]);
  });

  it('cancel(id) in pending never taps', () => {
    const g = createGestureRecognizer(() => 'view');
    g.down(1, 5, 5, 0);
    expect(g.cancel(1)).toEqual([]);
    expect(g.up(1, 5, 5, 10)).toEqual([]);
  });

  it('coincident fingers: pinch works from the following move', () => {
    const g = createGestureRecognizer(() => 'view');
    g.down(1, 10, 10, 0);
    g.down(2, 10, 10, 1);
    const first = g.move(2, 20, 10, 10).map((e) => e.type);
    expect(first).not.toContain('pinch');
    const next = g.move(2, 30, 10, 20);
    expect(next).toContainEqual({ type: 'pinch', factor: 2, px: 20, py: 10 });
  });

  it('third pointer is ignored', () => {
    const g = createGestureRecognizer(() => 'view');
    g.down(1, 0, 0, 0);
    g.down(2, 100, 0, 1);
    expect(g.down(3, 50, 50, 2)).toEqual([]);
    expect(g.move(3, 60, 60, 3)).toEqual([]);
    expect(g.up(3, 60, 60, 4)).toEqual([]);
    expect(g.move(2, 120, 0, 5).map((e) => e.type)).toContain('pinch');
  });

  it('second finger re-down after lift resumes pinch and pan', () => {
    const g = createGestureRecognizer(() => 'view');
    g.down(1, 0, 0, 0);
    g.down(2, 100, 0, 1);
    g.up(2, 100, 0, 2);
    g.down(3, 100, 0, 3);
    const ev = g.move(3, 150, 0, 4);
    expect(ev).toContainEqual({ type: 'pinch', factor: 1.5, px: 75, py: 0 });
    expect(ev).toContainEqual({ type: 'pan', dx: 25, dy: 0 });
  });

  it('view: two fingers pinch and pan', () => {
    const g = createGestureRecognizer(() => 'view');
    g.down(1, 0, 0, 0);
    g.down(2, 100, 0, 1);
    const ev = g.move(2, 120, 0, 2);
    expect(ev).toContainEqual({ type: 'pinch', factor: 1.2, px: 60, py: 0 });
    expect(ev).toContainEqual({ type: 'pan', dx: 10, dy: 0 });
  });
});
