export interface Viewport {
  /** CSS pixels per cell. */
  scale: number;
  /** Offset of the chart's top-left corner in CSS px. */
  x: number;
  y: number;
}

export const MIN_SCALE = 1;
export const PAGE_MIN_SCALE = 0.5;
export const MAX_SCALE = 48;

export const clampScale = (s: number, minScale = MIN_SCALE): number =>
  Math.min(MAX_SCALE, Math.max(minScale, s));

/** Cell under screen point (px, py), or null outside the chart (w, h in cells). */
export const cellAt = (
  v: Viewport,
  px: number,
  py: number,
  w: number,
  h: number,
): { col: number; row: number } | null => {
  const col = Math.floor((px - v.x) / v.scale);
  const row = Math.floor((py - v.y) / v.scale);
  if (col < 0 || row < 0 || col >= w || row >= h) return null;
  return { col, row };
};

/**
 * Cells touching the view. Bounds are INCLUSIVE (c0..c1, r0..r1) and clamped
 * to the chart; if nothing is visible then c1 < c0 or r1 < r0.
 */
export const visibleRange = (
  v: Viewport,
  viewW: number,
  viewH: number,
  w: number,
  h: number,
): { c0: number; r0: number; c1: number; r1: number } => ({
  c0: Math.max(0, Math.floor(-v.x / v.scale)),
  r0: Math.max(0, Math.floor(-v.y / v.scale)),
  c1: Math.min(w - 1, Math.ceil((viewW - v.x) / v.scale) - 1),
  r1: Math.min(h - 1, Math.ceil((viewH - v.y) / v.scale) - 1),
});

/** Zoom by `factor` keeping the chart point under (px, py) fixed. */
export const zoomAt = (v: Viewport, factor: number, px: number, py: number, minScale = MIN_SCALE): Viewport => {
  const scale = clampScale(v.scale * factor, minScale);
  const k = scale / v.scale;
  return { scale, x: px - (px - v.x) * k, y: py - (py - v.y) * k };
};

const clampAxis = (offset: number, view: number, chart: number): number => {
  const keep = Math.min(view / 4, chart);
  return Math.min(view - keep, Math.max(keep - chart, offset));
};

/** Keeps at least a quarter of the view covered by the chart. */
export const clampPan = (v: Viewport, viewW: number, viewH: number, w: number, h: number): Viewport => {
  const x = clampAxis(v.x, viewW, w * v.scale);
  const y = clampAxis(v.y, viewH, h * v.scale);
  return x === v.x && y === v.y ? v : { scale: v.scale, x, y };
};

/** Whole chart (w, h in cells) centred in the view, at least minScale px per cell. */
export const fitViewport = (
  viewW: number,
  viewH: number,
  w: number,
  h: number,
  minScale = MIN_SCALE,
): Viewport => {
  const fit = Math.min(viewW / w, viewH / h);
  const scale = clampScale(Number.isFinite(fit) ? fit : minScale, minScale);
  return { scale, x: (viewW - w * scale) / 2, y: (viewH - h * scale) / 2 };
};

export interface Cell {
  col: number;
  row: number;
}

/**
 * 8-connected cells from `a` (excluded) to `b` (included), so a fast finger
 * that jumps several cells between two pointer events still visits them all.
 */
export const cellLine = (a: Cell, b: Cell): Cell[] => {
  const dx = b.col - a.col;
  const dy = b.row - a.row;
  const n = Math.max(Math.abs(dx), Math.abs(dy));
  const out: Cell[] = [];
  for (let k = 1; k <= n; k++) {
    out.push({ col: a.col + Math.round((dx * k) / n), row: a.row + Math.round((dy * k) / n) });
  }
  return out;
};
