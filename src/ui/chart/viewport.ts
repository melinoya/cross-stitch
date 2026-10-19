export interface Viewport {
  /** CSS pixels per cell. */
  scale: number;
  /** Offset of the chart's top-left corner in CSS px. */
  x: number;
  y: number;
}

export const MIN_SCALE = 1;
export const MAX_SCALE = 48;

export function clampScale(s: number): number {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));
}

/** Cell under screen point (px, py), or null outside the chart (w, h in cells). */
export function cellAt(
  v: Viewport,
  px: number,
  py: number,
  w: number,
  h: number,
): { col: number; row: number } | null {
  const col = Math.floor((px - v.x) / v.scale);
  const row = Math.floor((py - v.y) / v.scale);
  if (col < 0 || row < 0 || col >= w || row >= h) return null;
  return { col, row };
}

/**
 * Cells touching the view. Bounds are INCLUSIVE (c0..c1, r0..r1) and clamped
 * to the chart; if nothing is visible then c1 < c0 or r1 < r0.
 */
export function visibleRange(
  v: Viewport,
  viewW: number,
  viewH: number,
  w: number,
  h: number,
): { c0: number; r0: number; c1: number; r1: number } {
  return {
    c0: Math.max(0, Math.floor(-v.x / v.scale)),
    r0: Math.max(0, Math.floor(-v.y / v.scale)),
    c1: Math.min(w - 1, Math.ceil((viewW - v.x) / v.scale) - 1),
    r1: Math.min(h - 1, Math.ceil((viewH - v.y) / v.scale) - 1),
  };
}

/** Zoom by `factor` keeping the chart point under (px, py) fixed. */
export function zoomAt(v: Viewport, factor: number, px: number, py: number): Viewport {
  const scale = clampScale(v.scale * factor);
  const k = scale / v.scale;
  return { scale, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
}

function clampAxis(offset: number, view: number, chart: number): number {
  const keep = Math.min(view / 4, chart);
  return Math.min(view - keep, Math.max(keep - chart, offset));
}

/** Keeps at least a quarter of the view covered by the chart. */
export function clampPan(v: Viewport, viewW: number, viewH: number, w: number, h: number): Viewport {
  const x = clampAxis(v.x, viewW, w * v.scale);
  const y = clampAxis(v.y, viewH, h * v.scale);
  return x === v.x && y === v.y ? v : { scale: v.scale, x, y };
}

/** Whole chart (w, h in cells) centred in the view, at least MIN_SCALE px per cell. */
export function fitViewport(viewW: number, viewH: number, w: number, h: number): Viewport {
  const fit = Math.min(viewW / w, viewH / h);
  const scale = clampScale(Number.isFinite(fit) ? fit : MIN_SCALE);
  return { scale, x: (viewW - w * scale) / 2, y: (viewH - h * scale) / 2 };
}

export interface Cell {
  col: number;
  row: number;
}

/**
 * 8-connected cells from `a` (excluded) to `b` (included), so a fast finger
 * that jumps several cells between two pointer events still visits them all.
 */
export function cellLine(a: Cell, b: Cell): Cell[] {
  const dx = b.col - a.col;
  const dy = b.row - a.row;
  const n = Math.max(Math.abs(dx), Math.abs(dy));
  const out: Cell[] = [];
  for (let k = 1; k <= n; k++) {
    out.push({ col: a.col + Math.round((dx * k) / n), row: a.row + Math.round((dy * k) / n) });
  }
  return out;
}
