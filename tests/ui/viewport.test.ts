import { describe, expect, it } from 'vitest';
import { cellAt, clampPan, clampScale, visibleRange, zoomAt } from '../../src/ui/chart/viewport';

describe('viewport', () => {
  it('cellAt maps screen points to cells', () => {
    expect(cellAt({ scale: 10, x: 0, y: 0 }, 15, 25, 386, 500)).toEqual({ col: 1, row: 2 });
    expect(cellAt({ scale: 10, x: 0, y: 0 }, -1, 5, 386, 500)).toBeNull();
    expect(cellAt({ scale: 10, x: 0, y: 0 }, 3860, 5, 386, 500)).toBeNull();
    expect(cellAt({ scale: 10, x: 20, y: 0 }, 25, 5, 386, 500)).toEqual({ col: 0, row: 0 });
  });

  it('zoomAt keeps the point fixed', () => {
    const z = zoomAt({ scale: 10, x: 0, y: 0 }, 2, 100, 100);
    expect(z.scale).toBe(20);
    expect(cellAt(z, 100, 100, 386, 500)).toEqual({ col: 10, row: 10 });
  });

  it('zoomAt clamps scale and uses the clamped factor', () => {
    const v = { scale: 40, x: -30, y: -50 };
    const z = zoomAt(v, 10, 100, 80);
    expect(z.scale).toBe(48);
    expect((100 - z.x) / z.scale).toBeCloseTo((100 - v.x) / v.scale);
    expect((80 - z.y) / z.scale).toBeCloseTo((80 - v.y) / v.scale);
    expect(zoomAt({ scale: 1, x: 0, y: 0 }, 0.1, 5, 5).scale).toBe(1);
  });

  it('clampScale', () => {
    expect(clampScale(0.2)).toBe(1);
    expect(clampScale(100)).toBe(48);
    expect(clampScale(7)).toBe(7);
  });

  it('visibleRange is inclusive and clamped', () => {
    expect(visibleRange({ scale: 10, x: 0, y: 0 }, 100, 50, 386, 500)).toEqual({ c0: 0, r0: 0, c1: 9, r1: 4 });
    expect(visibleRange({ scale: 10, x: -35, y: -5 }, 100, 50, 386, 500)).toEqual({ c0: 3, r0: 0, c1: 13, r1: 5 });
    expect(visibleRange({ scale: 10, x: 50, y: 0 }, 100, 50, 20, 500)).toEqual({ c0: 0, r0: 0, c1: 4, r1: 4 });
    expect(visibleRange({ scale: 10, x: -100000, y: 0 }, 100, 50, 386, 500).c1).toBe(385);
  });

  it('clampPan keeps a quarter of the view covered', () => {
    const w = 386, h = 500;
    expect(clampPan({ scale: 10, x: -100000, y: 0 }, 400, 800, w, h).x).toBe(100 - 3860);
    expect(clampPan({ scale: 10, x: 100000, y: 0 }, 400, 800, w, h).x).toBe(300);
    expect(clampPan({ scale: 10, x: 0, y: -100000 }, 400, 800, w, h).y).toBe(200 - 5000);
    expect(clampPan({ scale: 10, x: 0, y: 100000 }, 400, 800, w, h).y).toBe(600);
    const ok = { scale: 10, x: -50, y: -60 };
    expect(clampPan(ok, 400, 800, w, h)).toEqual(ok);
    // small chart: stays fully inside allowed range
    const s = clampPan({ scale: 1, x: 1000, y: 0 }, 400, 800, 10, 10);
    expect(s.x).toBe(390);
  });
});
