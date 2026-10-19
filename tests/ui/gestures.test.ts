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

  it('mark: slow touch is not a tap and not a stroke', () => {
    const m = createGestureRecognizer(() => 'mark');
    m.down(1, 10, 10, 0);
    expect(m.up(1, 11, 10, 500)).toEqual([]);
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
});
