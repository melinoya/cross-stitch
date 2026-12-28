// Pure page-grid layout math and per-page progress counters for «Листы» view.
// Pages are laid out in virtual cell units (with `gap` cell units between
// adjacent sheet columns/rows), so viewport pan/zoom/clamp math stays uniform.
import type { Progress } from '../../core/progress';
import type { Chart, ChartPage } from '../../core/types';
import { type Cell, type Viewport, MIN_SCALE, PAGE_MIN_SCALE, clampPan, clampScale, fitViewport } from './viewport';

export const DEFAULT_PAGE_GAP = 6;
/** Page counter badges are shown below this zoom scale (CSS px per cell). */
export const PAGE_COUNTER_MAX_SCALE = 5;

export interface PageBand {
  /** 0-based inclusive start coordinate in chart cells. */
  start: number;
  /** 0-based exclusive end coordinate in chart cells. */
  end: number;
  /** Start position in virtual layout units (cells + accumulated gaps). */
  pos: number;
}

export interface PageCard extends ChartPage {
  /** 1-based sheet number in reading order. */
  index: number;
  /** Top-left corner in virtual layout units. */
  vx: number;
  vy: number;
}

export interface PageLayout {
  pages: readonly PageCard[];
  gap: number;
  colBands: readonly PageBand[];
  rowBands: readonly PageBand[];
  /** Total virtual width and height (cells + gaps). */
  totalW: number;
  totalH: number;
}

export interface PageCount {
  remaining: number;
  total: number;
}

const buildBands = (
  pages: readonly ChartPage[],
  axis: 'col' | 'row',
  gap: number,
): { bands: PageBand[]; byStart: Map<number, PageBand>; total: number } => {
  const maxSpan = new Map<number, number>();
  for (const p of pages) {
    const s = axis === 'col' ? p.col : p.row;
    const size = axis === 'col' ? p.width : p.height;
    const prev = maxSpan.get(s) ?? 0;
    if (size > prev) maxSpan.set(s, size);
  }
  const starts = [...maxSpan.keys()].sort((a, b) => a - b);
  const bands: PageBand[] = [];
  const byStart = new Map<number, PageBand>();
  let pos = 0;
  for (let i = 0; i < starts.length; i++) {
    const start = starts[i];
    const span = maxSpan.get(start)!;
    const end = start + span;
    const band: PageBand = { start, end, pos };
    bands.push(band);
    byStart.set(start, band);
    pos += span + (i + 1 < starts.length ? gap : 0);
  }
  return { bands, byStart, total: pos };
};

/** Builds a page-grid layout from `chart.pages` (falls back to one whole-chart page). */
export const buildPageLayout = (chart: Chart, gap = DEFAULT_PAGE_GAP): PageLayout => {
  const raw: readonly ChartPage[] =
    chart.pages && chart.pages.length > 0
      ? chart.pages
      : [{ col: 0, row: 0, width: chart.width, height: chart.height }];

  const cols = buildBands(raw, 'col', gap);
  const rows = buildBands(raw, 'row', gap);
  const pages: PageCard[] = raw.map((p, i) => ({
    ...p,
    index: i + 1,
    vx: cols.byStart.get(p.col)!.pos,
    vy: rows.byStart.get(p.row)!.pos,
  }));

  return {
    pages,
    gap,
    colBands: cols.bands,
    rowBands: rows.bands,
    totalW: Math.max(cols.total, 1),
    totalH: Math.max(rows.total, 1),
  };
};

/** Maps a 0-based chart cell index along one axis into virtual layout units. */
export const cellToVirtual = (index: number, bands: readonly PageBand[]): number => {
  for (let i = 0; i < bands.length; i++) {
    const b = bands[i];
    if (index < b.end || i === bands.length - 1) return b.pos + (index - b.start);
  }
  return index;
};

/**
 * Maps a continuous chart coordinate (e.g. `width / 2` for the centre axis)
 * into virtual units. When the coordinate sits right on a page seam, returns
 * the midpoint of the gap between the two adjacent page bands.
 */
export const axisToVirtual = (coord: number, bands: readonly PageBand[]): number => {
  for (let i = 0; i < bands.length; i++) {
    const b = bands[i];
    if (i > 0 && coord === b.start) {
      const prev = bands[i - 1];
      const prevEnd = prev.pos + (prev.end - prev.start);
      return (prevEnd + b.pos) / 2;
    }
    if (coord < b.end || i === bands.length - 1) return b.pos + (coord - b.start);
  }
  return coord;
};

/** Maps a continuous virtual coordinate back to a chart coordinate (clamped to nearest page). */
const virtualToChart = (u: number, bands: readonly PageBand[]): number => {
  for (let i = 0; i < bands.length; i++) {
    const b = bands[i];
    const bEnd = b.pos + (b.end - b.start);
    if (u <= bEnd) {
      if (u < b.pos && i > 0) {
        const prev = bands[i - 1];
        const prevEnd = prev.pos + (prev.end - prev.start);
        return u - prevEnd < b.pos - u ? prev.end : b.start;
      }
      return b.start + Math.max(0, u - b.pos);
    }
  }
  const last = bands[bands.length - 1];
  return last ? last.end : u;
};

/** Chart cell under screen point (px, py) in page mode, or null in gaps / surround. */
export const cellAtInPages = (v: Viewport, px: number, py: number, layout: PageLayout): Cell | null => {
  const ux = (px - v.x) / v.scale;
  const uy = (py - v.y) / v.scale;
  for (const p of layout.pages) {
    if (ux >= p.vx && ux < p.vx + p.width && uy >= p.vy && uy < p.vy + p.height) {
      return {
        col: p.col + Math.floor(ux - p.vx),
        row: p.row + Math.floor(uy - p.vy),
      };
    }
  }
  return null;
};

/** Pages intersecting the visible screen rect. */
export const visiblePages = (v: Viewport, viewW: number, viewH: number, layout: PageLayout): PageCard[] => {
  const u0 = -v.x / v.scale;
  const v0 = -v.y / v.scale;
  const u1 = (viewW - v.x) / v.scale;
  const v1 = (viewH - v.y) / v.scale;
  const out: PageCard[] = [];
  for (const p of layout.pages) {
    if (p.vx + p.width > u0 && p.vx < u1 && p.vy + p.height > v0 && p.vy < v1) out.push(p);
  }
  return out;
};

/**
 * Counts remaining and total cells per page.
 * When `highlight === null`, counts all non-empty chart cells;
 * when `highlight !== null`, counts only cells of that symbol.
 */
export const countPages = (
  chart: Chart,
  progress: Progress,
  pages: readonly PageCard[],
  highlight: number | null,
): PageCount[] => {
  const { cells, width } = chart;
  const stitched = progress.stitched;
  return pages.map((p) => {
    let remaining = 0;
    let total = 0;
    const rEnd = p.row + p.height;
    const cEnd = p.col + p.width;
    for (let r = p.row; r < rEnd; r++) {
      const base = r * width;
      for (let c = p.col; c < cEnd; c++) {
        const i = base + c;
        const sym = cells[i];
        if (highlight === null ? sym === 0 : sym !== highlight) continue;
        total++;
        if (!stitched[i]) remaining++;
      }
    }
    return { remaining, total };
  });
};

/**
 * Converts a viewport when toggling between unified canvas (`null`) and page
 * grid (`PageLayout`). At overview zoom (< 4 px/cell) fits the whole target;
 * when zoomed in, keeps the chart point at screen centre fixed at the same scale.
 */
export const convertViewport = (
  v: Viewport,
  viewW: number,
  viewH: number,
  from: PageLayout | null,
  to: PageLayout | null,
  chartW: number,
  chartH: number,
): Viewport => {
  if (viewW <= 0 || viewH <= 0) return v;
  const targetW = to ? to.totalW : chartW;
  const targetH = to ? to.totalH : chartH;
  const targetMin = to ? PAGE_MIN_SCALE : MIN_SCALE;
  if (v.scale < 4) {
    return fitViewport(viewW, viewH, targetW, targetH, targetMin);
  }
  const ux = (viewW / 2 - v.x) / v.scale;
  const uy = (viewH / 2 - v.y) / v.scale;
  const cx = from ? virtualToChart(ux, from.colBands) : ux;
  const cy = from ? virtualToChart(uy, from.rowBands) : uy;
  const nx = to ? axisToVirtual(cx, to.colBands) : cx;
  const ny = to ? axisToVirtual(cy, to.rowBands) : cy;
  const scale = clampScale(v.scale, targetMin);
  return clampPan({ scale, x: viewW / 2 - nx * scale, y: viewH / 2 - ny * scale }, viewW, viewH, targetW, targetH);
};
