import { describe, expect, it } from 'vitest';
import { applyMarks, createProgress } from '../../src/core/progress';
import type { Chart } from '../../src/core/types';
import {
  axisToVirtual,
  buildPageLayout,
  cellAtInPages,
  cellToVirtual,
  convertViewport,
  countPages,
  visiblePages,
} from '../../src/ui/chart/pageLayout';

const makePagedChart = (): Chart => ({
  title: 'Paged',
  width: 6,
  height: 4,
  symbols: ['', 'courier:A', 'ursa:B'],
  // 6x4 cells: top-left 4x2 (A,B), top-right 2x2 (A), bottom-left 4x2 (B), bottom-right 2x2 (A, empty)
  cells: Uint16Array.from([
    1, 1, 2, 2, 1, 1,
    1, 2, 2, 1, 1, 1,
    2, 2, 2, 2, 1, 0,
    2, 2, 2, 2, 0, 1,
  ]),
  key: [],
  pages: [
    { col: 0, row: 0, width: 4, height: 2 },
    { col: 4, row: 0, width: 2, height: 2 },
    { col: 0, row: 2, width: 4, height: 2 },
    { col: 4, row: 2, width: 2, height: 2 },
  ],
});

describe('buildPageLayout', () => {
  it('lays out page cards in a grid with gaps and computes total bounds', () => {
    const layout = buildPageLayout(makePagedChart(), 3);
    expect(layout.pages).toHaveLength(4);
    expect(layout.pages.map((p) => [p.index, p.vx, p.vy, p.width, p.height])).toEqual([
      [1, 0, 0, 4, 2],
      [2, 7, 0, 2, 2],
      [3, 0, 5, 4, 2],
      [4, 7, 5, 2, 2],
    ]);
    expect(layout.totalW).toBe(9);
    expect(layout.totalH).toBe(7);
  });

  it('falls back to a single whole-chart page when chart.pages is absent', () => {
    const c = makePagedChart();
    delete c.pages;
    const layout = buildPageLayout(c, 5);
    expect(layout.pages).toEqual([{ index: 1, col: 0, row: 0, width: 6, height: 4, vx: 0, vy: 0 }]);
    expect(layout.totalW).toBe(6);
    expect(layout.totalH).toBe(4);
  });
});

describe('coordinate transforms in page layout', () => {
  const layout = buildPageLayout(makePagedChart(), 3);

  it('maps cells to virtual positions across gaps', () => {
    expect(cellToVirtual(0, layout.colBands)).toBe(0);
    expect(cellToVirtual(3, layout.colBands)).toBe(3);
    expect(cellToVirtual(4, layout.colBands)).toBe(7);
    expect(cellToVirtual(5, layout.colBands)).toBe(8);
  });

  it('places an axis right on a page seam in the middle of the gap', () => {
    // col seam at 4 (prev ends at 4, next starts at 7 -> midpoint 5.5)
    expect(axisToVirtual(4, layout.colBands)).toBe(5.5);
    // row seam at 2 (prev ends at 2, next starts at 5 -> midpoint 3.5)
    expect(axisToVirtual(2, layout.rowBands)).toBe(3.5);
    // inside page 1: col 3 -> 3
    expect(axisToVirtual(3, layout.colBands)).toBe(3);
  });

  it('cellAtInPages hits cells inside cards and returns null in gaps', () => {
    const v = { scale: 10, x: 0, y: 0 };
    expect(cellAtInPages(v, 5, 5, layout)).toEqual({ col: 0, row: 0 });
    expect(cellAtInPages(v, 35, 15, layout)).toEqual({ col: 3, row: 1 });
    // horizontal gap: ux in [4, 7)
    expect(cellAtInPages(v, 50, 5, layout)).toBeNull();
    // vertical gap: uy in [2, 5)
    expect(cellAtInPages(v, 10, 30, layout)).toBeNull();
    // page 4 at vx=7, vy=5 -> cell (4, 2)
    expect(cellAtInPages(v, 75, 55, layout)).toEqual({ col: 4, row: 2 });
  });

  it('visiblePages returns only cards intersecting the view', () => {
    const v = { scale: 10, x: 0, y: 0 };
    expect(visiblePages(v, 50, 30, layout).map((p) => p.index)).toEqual([1]);
    expect(visiblePages(v, 100, 100, layout).map((p) => p.index)).toEqual([1, 2, 3, 4]);
    expect(visiblePages({ scale: 10, x: -70, y: -50 }, 30, 30, layout).map((p) => p.index)).toEqual([4]);
  });

  it('convertViewport fits when zoomed out and preserves centre when zoomed in', () => {
    const fitted = convertViewport({ scale: 1, x: 0, y: 0 }, 180, 140, null, layout, 6, 4);
    expect(fitted.scale).toBe(20);
    expect(fitted.x).toBe(0);
    expect(fitted.y).toBe(0);

    // Zoomed in at cell (4.5, 2.5) in canvas -> maps to virtual (7.5, 5.5) in pages
    const zoomedCanvas = { scale: 10, x: 100 - 45, y: 100 - 25 };
    const toPages = convertViewport(zoomedCanvas, 200, 200, null, layout, 6, 4);
    expect(toPages.scale).toBe(10);
    expect(cellAtInPages(toPages, 100, 100, layout)).toEqual({ col: 4, row: 2 });
  });
});

describe('countPages', () => {
  const chart = makePagedChart();
  const layout = buildPageLayout(chart, 3);

  it('counts all non-empty cells when highlight is null', () => {
    // Mark all 4 cells of page 2 (cols 4..5, rows 0..1) and 1 cell of page 1 (0,0)
    const p = applyMarks(createProgress(24), [0, 4, 5, 10, 11], true, 1);
    expect(countPages(chart, p, layout.pages, null)).toEqual([
      { remaining: 7, total: 8 },
      { remaining: 0, total: 4 },
      { remaining: 8, total: 8 },
      { remaining: 2, total: 2 }, // page 4 has 2 empty cells excluded
    ]);
  });

  it('counts only the highlighted symbol when a symbol is selected', () => {
    const p = applyMarks(createProgress(24), [0, 4, 5, 10, 11], true, 1);
    // Symbol 1 (A): page 1 has 4 (1 stitched -> 3 rem), page 2 has 4 (4 stitched -> 0 rem),
    // page 3 has 0, page 4 has 2 (0 stitched -> 2 rem)
    expect(countPages(chart, p, layout.pages, 1)).toEqual([
      { remaining: 3, total: 4 },
      { remaining: 0, total: 4 },
      { remaining: 0, total: 0 },
      { remaining: 2, total: 2 },
    ]);
  });
});
