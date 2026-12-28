// Canvas renderer of the chart. Pure helpers (levelOfDetail, buildOverview,
// updateOverview, buildHighlightLayers, ...) plus drawChart / drawRuler, which
// only touch the context they are given. Per-chart bitmaps live in a render
// cache (createRenderCache) owned by the caller, so a frame never rebuilds
// anything that did not change.
import { dmcColor } from '../../core/dmc';
import type { Progress } from '../../core/progress';
import type { Chart, SymbolId } from '../../core/types';
import {
  PAGE_COUNTER_MAX_SCALE,
  type PageCard,
  type PageCount,
  type PageLayout,
  axisToVirtual,
  cellToVirtual,
  countPages,
  visiblePages,
} from './pageLayout';
import { type Viewport, visibleRange } from './viewport';

export interface RenderState {
  chart: Chart;
  /** '#RRGGBB' per symbol index ('' for index 0), see symbolColors. */
  colors: string[];
  progress: Progress;
  viewport: Viewport;
  selected: { col: number; row: number } | null;
  /** Symbol index whose cells are highlighted, others are dimmed. */
  highlight: number | null;
  /** Stroke in progress, drawn as if already applied (the overview shows it too). */
  pending?: { value: boolean; cells: readonly number[] };
  /** When set, renders the chart split into PDF sheets with gaps and overview counters. */
  pageLayout?: PageLayout | null;
}

/**
 * Progress as it will be once `pending` is applied: a copy with those cells set,
 * or `p` itself when nothing is pending. Undo history and timestamps are shared.
 */
export const withPending = (p: Progress, pending: RenderState['pending']): Progress => {
  if (!pending || pending.cells.length === 0) return p;
  const stitched = p.stitched.slice();
  const v = pending.value ? 1 : 0;
  let count = p.count;
  for (const c of pending.cells) {
    count += v - stitched[c];
    stitched[c] = v;
  }
  return { ...p, stitched, count };
}

export type Level = 'overview' | 'cells' | 'symbols';

/** < 4 px per cell: bitmap only; 4..10: cells and grid; >= 10: symbols too. */
export const levelOfDetail = (scale: number): Level => {
  if (scale < 4) return 'overview';
  return scale < 10 ? 'cells' : 'symbols';
}

/** Thin grid lines appear from this many CSS px per cell; every 10th line is always drawn. */
export const FINE_GRID_SCALE = 6;

// ---------------------------------------------------------------- theme

/** Canvas colours: CSS colours, hex (#rgb, #rrggbb or #rrggbbaa) where a bitmap needs them. */
export interface Theme {
  /** Around the chart. */
  surround: string;
  /** Unstitched cell background (hex). */
  paper: string;
  grid: string;
  gridMajor: string;
  /** Symbol colour. */
  ink: string;
  /** Background of unstitched cells of the highlighted symbol (hex). */
  highlight: string;
  /** Layer over cells of other symbols while one is highlighted (hex with alpha, ~70 %). */
  dim: string;
  /** Bands through the selected cell (translucent). */
  guide: string;
  /** Outline of the selected cell. */
  selection: string;
  /** Translucent band across the chart's horizontal and vertical centre. */
  centerBand: string;
  /** Centre axis line (and ruler centre arrow). */
  centerLine: string;
  /** Card outline around each sheet in page mode. */
  pageBorder: string;
  /** Frosted background behind per-page stitch counters. */
  badgeBg: string;
  /** Completed-page counter colour (0 remaining). */
  badgeDone: string;
  /** Secondary counter text colour. */
  badgeMuted: string;
  rulerBg: string;
  rulerInk: string;
  rulerMarkBg: string;
  rulerMarkInk: string;
}

/** Light theme; chart.css holds the same values plus the dark ones. */
export const DEFAULT_THEME: Theme = {
  surround: '#d6d3d1',
  paper: '#ffffff',
  grid: '#00000026',
  gridMajor: '#000000a6',
  ink: '#1c1917',
  highlight: '#fde047',
  dim: '#ffffffb3',
  guide: '#2563eb2e',
  selection: '#2563eb',
  centerBand: '#e11d481a',
  centerLine: '#e11d4899',
  pageBorder: '#00000040',
  badgeBg: '#ffffffd9',
  badgeDone: '#15803d',
  badgeMuted: '#57534e',
  rulerBg: '#f5f5f4',
  rulerInk: '#57534e',
  rulerMarkBg: '#2563eb',
  rulerMarkInk: '#ffffff',
};

/** CSS custom property behind each theme colour (defined in chart.css). */
export const THEME_VARS: Record<keyof Theme, string> = {
  surround: '--chart-surround',
  paper: '--chart-paper',
  grid: '--chart-grid',
  gridMajor: '--chart-grid-major',
  ink: '--chart-ink',
  highlight: '--chart-highlight',
  dim: '--chart-dim',
  guide: '--chart-guide',
  selection: '--chart-selection',
  centerBand: '--chart-center-band',
  centerLine: '--chart-center-line',
  pageBorder: '--chart-page-border',
  badgeBg: '--chart-badge-bg',
  badgeDone: '--chart-badge-done',
  badgeMuted: '--chart-badge-muted',
  rulerBg: '--chart-ruler-bg',
  rulerInk: '--chart-ruler-ink',
  rulerMarkBg: '--chart-ruler-mark-bg',
  rulerMarkInk: '--chart-ruler-mark-ink',
};

/** Theme from the custom properties on `el`; missing ones keep the default. */
export const readTheme = (el: Element): Theme => {
  const style = getComputedStyle(el);
  const theme = { ...DEFAULT_THEME };
  for (const key of Object.keys(THEME_VARS) as (keyof Theme)[]) {
    const value = style.getPropertyValue(THEME_VARS[key]).trim();
    if (value) theme[key] = value;
  }
  return theme;
}

export type Rgba = [number, number, number, number];

/** '#rgb' | '#rrggbb' | '#rrggbbaa' -> [r, g, b, a] (0..255), otherwise null. */
export const parseColor = (css: string): Rgba | null => {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(css.trim());
  if (!m) return null;
  let hex = m[1];
  if (hex.length === 3) hex = [...hex].map((ch) => ch + ch).join('');
  const n = (k: number) => parseInt(hex.slice(k, k + 2), 16);
  return [n(0), n(2), n(4), hex.length === 8 ? n(6) : 255];
}

const FALLBACK_COLOR = '#808080';

/** Thread colour per symbol index from the key through the DMC table; grey when unknown. */
export const symbolColors = (chart: Chart): string[] => {
  // The first entry wins for a duplicated symbol, as in the key tab and the bottom panel.
  const bySymbol = new Map<string, string>();
  for (const k of chart.key) if (!bySymbol.has(k.symbol)) bySymbol.set(k.symbol, k.code);
  return chart.symbols.map((id, i) => {
    if (i === 0) return '';
    const code = bySymbol.get(id);
    return (code !== undefined && dmcColor(code)) || FALLBACK_COLOR;
  });
}

export type GlyphFont = 'courier' | 'ursa' | 'cid-courier' | 'cid-ursa';

/**
 * What to draw for a symbol: its glyph by unicode, or the CID number in a
 * frame (Ruling 5). The family stays visible: courier glyphs in monospace,
 * ursa in bold serif; courier CIDs in a circle, ursa CIDs in a rounded square.
 */
export const symbolLabel = (id: SymbolId): { font: GlyphFont; text: string } => {
  const colon = id.indexOf(':');
  if (colon < 0) return { font: 'courier', text: '' };
  const family = id.slice(0, colon) === 'ursa' ? 'ursa' : 'courier';
  const rest = id.slice(colon + 1);
  const cid = /^cid(\d+)$/.exec(rest);
  if (cid) return { font: family === 'ursa' ? 'cid-ursa' : 'cid-courier', text: cid[1] };
  return { font: family, text: rest };
}

// ---------------------------------------------------------------- bitmaps

/** Structural ImageData (Node has no ImageData; a real one satisfies it). */
export interface PixelImage {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}

const newImage = (width: number, height: number): PixelImage => ({
  data: new Uint8ClampedArray(width * height * 4),
  width,
  height,
});

/** RGB per symbol (3 bytes) and whether the colour parsed. */
const colorTable = (colors: string[], n: number): { rgb: Uint8Array; ok: Uint8Array } => {
  const rgb = new Uint8Array(n * 3);
  const ok = new Uint8Array(n);
  for (let s = 0; s < n; s++) {
    const c = parseColor(colors[s] ?? '');
    if (!c) continue;
    rgb[s * 3] = c[0];
    rgb[s * 3 + 1] = c[1];
    rgb[s * 3 + 2] = c[2];
    ok[s] = 1;
  }
  return { rgb, ok };
}

const paintCell = (
  data: Uint8ClampedArray,
  i: number,
  chart: Chart,
  table: { rgb: Uint8Array; ok: Uint8Array },
  p: Progress,
  paper: Rgba,
): void => {
  const s = chart.cells[i];
  const o = i * 4;
  if (p.stitched[i] && table.ok[s]) {
    data[o] = table.rgb[s * 3];
    data[o + 1] = table.rgb[s * 3 + 1];
    data[o + 2] = table.rgb[s * 3 + 2];
  } else {
    data[o] = paper[0];
    data[o + 1] = paper[1];
    data[o + 2] = paper[2];
  }
  data[o + 3] = 255;
}

/** One opaque pixel per cell: thread colour when stitched, paper otherwise. */
export const buildOverview = (chart: Chart, colors: string[], p: Progress, paper = DEFAULT_THEME.paper): PixelImage => {
  const img = newImage(chart.width, chart.height);
  updateOverview(img, chart, colors, p, null, paper);
  return img;
};

/** Repaints the given cells of an overview (all cells when `cells` is null). */
export const updateOverview = (
  img: PixelImage,
  chart: Chart,
  colors: string[],
  p: Progress,
  cells: readonly number[] | null,
  paper = DEFAULT_THEME.paper,
): void => {
  const table = colorTable(colors, chart.symbols.length);
  const bg = parseColor(paper) ?? [255, 255, 255, 255];
  if (cells === null) {
    for (let i = 0; i < chart.cells.length; i++) paintCell(img.data, i, chart, table, p, bg);
  } else {
    for (const i of cells) paintCell(img.data, i, chart, table, p, bg);
  }
}

/**
 * Bitmaps for a highlighted symbol: `under` (drawn below symbols) has the
 * highlight colour on its unstitched cells; `dim` (drawn above everything but
 * the grid) covers the cells of all other symbols.
 */
export const buildHighlightLayers = (
  chart: Chart,
  p: Progress,
  highlight: number,
  theme: Theme,
): { under: PixelImage; dim: PixelImage } => {
  const under = newImage(chart.width, chart.height);
  const dim = newImage(chart.width, chart.height);
  const d = parseColor(theme.dim) ?? [255, 255, 255, 179];
  for (let i = 0; i < chart.cells.length; i++) {
    if (chart.cells[i] !== highlight) {
      const o = i * 4;
      dim.data[o] = d[0];
      dim.data[o + 1] = d[1];
      dim.data[o + 2] = d[2];
      dim.data[o + 3] = d[3];
    }
  }
  updateUnder(under, chart, p, highlight, theme, null);
  return { under, dim };
}

const updateUnder = (
  under: PixelImage,
  chart: Chart,
  p: Progress,
  highlight: number,
  theme: Theme,
  cells: readonly number[] | null,
): void => {
  const h = parseColor(theme.highlight) ?? [253, 224, 71, 255];
  const paint = (i: number) => {
    const o = i * 4;
    const on = chart.cells[i] === highlight && !p.stitched[i];
    under.data[o] = h[0];
    under.data[o + 1] = h[1];
    under.data[o + 2] = h[2];
    under.data[o + 3] = on ? 255 : 0;
  };
  if (cells === null) for (let i = 0; i < chart.cells.length; i++) paint(i);
  else for (const i of cells) paint(i);
}

/** Cells whose stitched flag differs between two progress snapshots of one chart. */
const changedCells = (a: Progress, b: Progress): number[] => {
  const out: number[] = [];
  const x = a.stitched;
  const y = b.stitched;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) out.push(i);
  return out;
}

// ---------------------------------------------------------------- render cache

type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;
type AnyContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** A PixelImage mirrored into a canvas so drawImage can scale it on the GPU. */
interface Layer {
  img: PixelImage;
  canvas: AnyCanvas;
  ctx: AnyContext;
  data: ImageData;
}

// A DOM canvas when there is a document: in Chrome it measured faster as a
// drawImage source than OffscreenCanvas. OffscreenCanvas is the worker fallback.
const makeCanvas = (w: number, h: number): AnyCanvas => {
  if (typeof document === 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
};

const makeLayer = (img: PixelImage): Layer => {
  const canvas = makeCanvas(img.width, img.height);
  const ctx = canvas.getContext('2d') as AnyContext | null;
  if (!ctx) throw new Error('2d canvas context unavailable');
  // Shares img.data's buffer: later updates only need a putImageData.
  const data = new ImageData(img.data, img.width, img.height);
  ctx.putImageData(data, 0, 0);
  return { img, canvas, ctx, data };
};

/** Pushes the bounding box of `cells` from the pixel buffer to the layer's canvas. */
const flushCells = (layer: Layer, cells: readonly number[], width: number): void => {
  if (cells.length === 0) return;
  let c0 = Infinity;
  let r0 = Infinity;
  let c1 = -1;
  let r1 = -1;
  for (const i of cells) {
    const c = i % width;
    const r = (i - c) / width;
    if (c < c0) c0 = c;
    if (c > c1) c1 = c;
    if (r < r0) r0 = r;
    if (r > r1) r1 = r;
  }
  layer.ctx.putImageData(layer.data, 0, 0, c0, r0, c1 - c0 + 1, r1 - r0 + 1);
}

/** Per-symbol draw data, computed once per chart and colour list. */
export interface Glyphs {
  /** FONT_CODE (0..3) for text fallback, VECTOR_GLYPH (4) for PDF outline, NO_GLYPH (255) for empty. */
  font: Uint8Array;
  text: string[];
  /** SVG `d` path in a 0..100 cell box when extracted from the PDF, else null. */
  paths: (string | null)[];
  /** CID labels: 0 for 1-2 digits, 1 for 3, 2 for 4 and more (smaller text to fit the frame). */
  textSize: Uint8Array;
  /** 1 when the thread colour is light, so the symbol ink is dark. */
  lightThread: Uint8Array;
  /** 1 when the thread colour is close to the paper background (needs a corner mark). */
  nearPaper: Uint8Array;
  hasVectors: boolean;
  hasText: boolean;
}

const FONT_CODE: Record<GlyphFont, number> = { courier: 0, ursa: 1, 'cid-courier': 2, 'cid-ursa': 3 };
const VECTOR_GLYPH = 4;
const NO_GLYPH = 255;
const SPRITE_SIZE = 96;

export const STITCHED_INK_LIGHT = 'rgba(0, 0, 0, 0.78)';
export const STITCHED_INK_DARK = 'rgba(255, 255, 255, 0.88)';

/** Ink colour for a cell's symbol: theme ink when unstitched, contrasting on stitched fill. */
export const cellSymbolInk = (stitched: boolean, lightThread: boolean, themeInk: string): string => {
  if (!stitched) return themeInk;
  return lightThread ? STITCHED_INK_LIGHT : STITCHED_INK_DARK;
};

/** True when a thread colour is too close to the paper background to tell apart by fill alone. */
export const isNearPaper = (color: string, paper: string): boolean => {
  const a = parseColor(color);
  const b = parseColor(paper);
  if (!a || !b) return false;
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return dr * dr + dg * dg + db * db < 50 * 50;
};

export const buildGlyphs = (chart: Chart, colors: string[], paper = DEFAULT_THEME.paper): Glyphs => {
  const n = chart.symbols.length;
  const font = new Uint8Array(n);
  const text: string[] = new Array<string>(n);
  const paths: (string | null)[] = new Array<string | null>(n);
  const lightThread = new Uint8Array(n);
  const nearPaper = new Uint8Array(n);
  const textSize = new Uint8Array(n);
  let hasVectors = false;
  let hasText = false;
  for (let s = 0; s < n; s++) {
    const id = chart.symbols[s];
    const label = symbolLabel(id);
    text[s] = label.text;
    const svg = s > 0 ? (chart.glyphPaths?.[id] ?? null) : null;
    paths[s] = svg;
    if (svg) {
      font[s] = VECTOR_GLYPH;
      hasVectors = true;
    } else if (s === 0 || label.text === '') {
      font[s] = NO_GLYPH;
    } else {
      font[s] = FONT_CODE[label.font];
      hasText = true;
    }
    textSize[s] = label.text.length <= 2 ? 0 : label.text.length === 3 ? 1 : 2;
    const col = colors[s] ?? '';
    const c = parseColor(col);
    // Relative luminance, sRGB approximated.
    lightThread[s] = c && 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2] > 140 ? 1 : 0;
    nearPaper[s] = s > 0 && isNearPaper(col, paper) ? 1 : 0;
  }
  return { font, text, paths, textSize, lightThread, nearPaper, hasVectors, hasText };
};

export interface GlyphSpriteCache {
  get(sym: number, inkIdx: number, inkColor: string, path: string): CanvasImageSource | null;
}

const createSpriteCache = (): { forTheme(chart: Chart, themeInk: string): GlyphSpriteCache } => {
  let lastChart: Chart | null = null;
  let lastInk = '';
  let map = new Map<number, CanvasImageSource | null>();

  const get = (sym: number, inkIdx: number, inkColor: string, path: string): CanvasImageSource | null => {
    const key = sym * 3 + inkIdx;
    const cached = map.get(key);
    if (cached !== undefined) return cached;
    if (typeof Path2D === 'undefined') {
      map.set(key, null);
      return null;
    }
    const canvas = makeCanvas(SPRITE_SIZE, SPRITE_SIZE);
    const ctx = canvas.getContext('2d') as AnyContext | null;
    if (!ctx) {
      map.set(key, null);
      return null;
    }
    const scale = SPRITE_SIZE / 100;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.fillStyle = inkColor;
    ctx.fill(new Path2D(path));
    map.set(key, canvas);
    return canvas;
  };

  return {
    forTheme: (chart, themeInk) => {
      if (chart !== lastChart || themeInk !== lastInk) {
        lastChart = chart;
        lastInk = themeInk;
        map = new Map();
      }
      return { get };
    },
  };
};

export interface RenderCache {
  /** Font strings for a cell size in device px, rebuilt only when it changes. */
  fonts(S: number): SymbolFonts;
  /** Brings the cached bitmaps up to date with `s` and returns them. */
  sync(s: RenderState, theme: Theme): {
    overview: CanvasImageSource;
    under: CanvasImageSource | null;
    dim: CanvasImageSource | null;
    glyphs: Glyphs;
    sprites: GlyphSpriteCache;
    pageCounts: readonly PageCount[] | null;
  };
}

/**
 * Keeps the overview bitmap (1 px per cell), the highlight layers, the glyph
 * table and (in page mode) per-page stitch counts. When only the progress
 * changed it repaints just the cells that differ from the previous snapshot.
 */
export const createRenderCache = (): RenderCache => {
  let chart: Chart | null = null;
  let colors: string[] | null = null;
  let paper = '';
  let progress: Progress | null = null;
  let overview: Layer | null = null;
  let glyphs: Glyphs | null = null;

  let hl: number | null = null;
  let hlTheme = '';
  let hlProgress: Progress | null = null;
  let under: Layer | null = null;
  let dim: Layer | null = null;

  let countChart: Chart | null = null;
  let countProgress: Progress | null = null;
  let countLayout: PageLayout | null = null;
  let countHighlight: number | null = null;
  let pageCounts: PageCount[] | null = null;
  const spriteCache = createSpriteCache();

  const sync = (s: RenderState, theme: Theme) => {
    const sameBase = s.chart === chart && s.colors === colors && theme.paper === paper;
    if (!sameBase || !overview || !progress) {
      overview = makeLayer(buildOverview(s.chart, s.colors, s.progress, theme.paper));
      glyphs = buildGlyphs(s.chart, s.colors, theme.paper);
      hl = null;
      under = dim = null;
    } else if (s.progress !== progress) {
      const cells = changedCells(progress, s.progress);
      updateOverview(overview.img, s.chart, s.colors, s.progress, cells, theme.paper);
      flushCells(overview, cells, s.chart.width);
    }
    chart = s.chart;
    colors = s.colors;
    paper = theme.paper;
    progress = s.progress;

    const key = theme.highlight + theme.dim;
    if (s.highlight === null) {
      hl = null;
      under = dim = null;
    } else if (s.highlight !== hl || key !== hlTheme || !under || !dim || !hlProgress) {
      const layers = buildHighlightLayers(s.chart, s.progress, s.highlight, theme);
      under = makeLayer(layers.under);
      dim = makeLayer(layers.dim);
    } else if (s.progress !== hlProgress) {
      const cells = changedCells(hlProgress, s.progress);
      updateUnder(under.img, s.chart, s.progress, s.highlight, theme, cells);
      flushCells(under, cells, s.chart.width);
    }
    hl = s.highlight;
    hlTheme = key;
    hlProgress = s.progress;

    const layout = s.pageLayout ?? null;
    if (!layout) {
      countLayout = null;
      pageCounts = null;
    } else if (
      s.chart !== countChart ||
      s.progress !== countProgress ||
      layout !== countLayout ||
      s.highlight !== countHighlight ||
      !pageCounts
    ) {
      pageCounts = countPages(s.chart, s.progress, layout.pages, s.highlight);
      countChart = s.chart;
      countProgress = s.progress;
      countLayout = layout;
      countHighlight = s.highlight;
    }

    return {
      overview: overview.canvas,
      under: under ? under.canvas : null,
      dim: dim ? dim.canvas : null,
      glyphs: glyphs!,
      sprites: spriteCache.forTheme(s.chart, theme.ink),
      pageCounts,
    };
  };

  let fontsMemo: SymbolFonts | null = null;
  const fonts = (S: number): SymbolFonts => {
    if (!fontsMemo || fontsMemo.S !== S) fontsMemo = symbolFonts(S);
    return fontsMemo;
  };

  return { sync, fonts };
}

// ---------------------------------------------------------------- drawing

export const MONO = 'ui-monospace, Menlo, Consolas, "Courier New", monospace';
// Ursa glyphs have no system font; a bold serif keeps 'K' (ursa) apart from 'K' (courier).
export const SERIF = 'Georgia, "Times New Roman", serif';
export const SANS = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/**
 * Draws the visible part of the chart. Works in device pixels: the canvas is
 * viewW*dpr x viewH*dpr. Layers: surround, stitched fills (overview bitmap),
 * highlight background, near-paper corner marks, symbols, dimming, grid, guides, selection.
 */
export const drawChart = (
  ctx: CanvasRenderingContext2D,
  s: RenderState,
  viewW: number,
  viewH: number,
  dpr: number,
  theme: Theme = DEFAULT_THEME,
  cache: RenderCache = createRenderCache(),
): void => {
  if (s.pending) s = { ...s, progress: withPending(s.progress, s.pending) };
  const { chart, viewport: v } = s;
  const W = Math.round(viewW * dpr);
  const H = Math.round(viewH * dpr);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = theme.surround;
  ctx.fillRect(0, 0, W, H);

  if (s.pageLayout) {
    drawPagedChart(ctx, s, s.pageLayout, viewW, viewH, W, H, dpr, theme, cache);
    return;
  }

  const { c0, r0, c1, r1 } = visibleRange(v, viewW, viewH, chart.width, chart.height);
  if (c1 < c0 || r1 < r0) return;

  const S = v.scale * dpr;
  const ox = v.x * dpr;
  const oy = v.y * dpr;
  const cw = c1 - c0 + 1;
  const ch = r1 - r0 + 1;
  const bx = ox + c0 * S;
  const by = oy + r0 * S;
  const layers = cache.sync(s, theme);

  ctx.drawImage(layers.overview, c0, r0, cw, ch, bx, by, cw * S, ch * S);
  if (layers.under) ctx.drawImage(layers.under, c0, r0, cw, ch, bx, by, cw * S, ch * S);

  const level = levelOfDetail(v.scale);
  if (level !== 'overview') {
    drawNearPaperMarks(ctx, s, layers.glyphs, c0, r0, c1, r1, S, ox, oy);
    if (level === 'symbols') {
      drawSymbols(ctx, s, layers.glyphs, cache.fonts(S), theme, c0, r0, c1, r1, S, ox, oy, layers.sprites);
    }
  }

  if (layers.dim) ctx.drawImage(layers.dim, c0, r0, cw, ch, bx, by, cw * S, ch * S);

  drawGrid(ctx, s, theme, c0, r0, c1, r1, S, ox, oy, W, H, dpr);
  drawCenter(ctx, s, theme, S, ox, oy, dpr);
  drawGuides(ctx, s, theme, S, ox, oy, dpr);
};

const drawPagedChart = (
  ctx: CanvasRenderingContext2D,
  s: RenderState,
  layout: PageLayout,
  viewW: number,
  viewH: number,
  W: number,
  H: number,
  dpr: number,
  theme: Theme,
  cache: RenderCache,
): void => {
  const pages = visiblePages(s.viewport, viewW, viewH, layout);
  if (pages.length === 0) return;

  const S = s.viewport.scale * dpr;
  const ox = s.viewport.x * dpr;
  const oy = s.viewport.y * dpr;
  const layers = cache.sync(s, theme);
  const level = levelOfDetail(s.viewport.scale);
  const borderWidth = Math.max(1, Math.round(dpr));

  for (const p of pages) {
    const px0 = ox + p.vx * S;
    const py0 = oy + p.vy * S;
    const pw = p.width * S;
    const ph = p.height * S;
    const pOx = px0 - p.col * S;
    const pOy = py0 - p.row * S;

    const pc0 = Math.max(p.col, Math.floor(-pOx / S));
    const pr0 = Math.max(p.row, Math.floor(-pOy / S));
    const pc1 = Math.min(p.col + p.width - 1, Math.ceil((W - pOx) / S) - 1);
    const pr1 = Math.min(p.row + p.height - 1, Math.ceil((H - pOy) / S) - 1);
    if (pc1 >= pc0 && pr1 >= pr0) {
      const pcw = pc1 - pc0 + 1;
      const pch = pr1 - pr0 + 1;
      const bx = pOx + pc0 * S;
      const by = pOy + pr0 * S;
      ctx.drawImage(layers.overview, pc0, pr0, pcw, pch, bx, by, pcw * S, pch * S);
      if (layers.under) ctx.drawImage(layers.under, pc0, pr0, pcw, pch, bx, by, pcw * S, pch * S);
      if (level !== 'overview') {
        drawNearPaperMarks(ctx, s, layers.glyphs, pc0, pr0, pc1, pr1, S, pOx, pOy);
        if (level === 'symbols') {
          drawSymbols(ctx, s, layers.glyphs, cache.fonts(S), theme, pc0, pr0, pc1, pr1, S, pOx, pOy, layers.sprites);
        }
      }
      if (layers.dim) ctx.drawImage(layers.dim, pc0, pr0, pcw, pch, bx, by, pcw * S, pch * S);
      drawPageGrid(ctx, p, s.viewport.scale, theme, pc0, pr0, pc1, pr1, S, pOx, pOy, W, H, dpr);
    }

    ctx.strokeStyle = theme.pageBorder;
    ctx.lineWidth = borderWidth;
    ctx.strokeRect(px0, py0, pw, ph);
  }

  drawPagedCenter(ctx, s, layout, pages, theme, S, ox, oy, dpr);
  drawPagedGuides(ctx, s, layout, pages, theme, S, ox, oy, dpr);

  if (s.viewport.scale < PAGE_COUNTER_MAX_SCALE && layers.pageCounts) {
    for (const p of pages) {
      const count = layers.pageCounts[p.index - 1];
      if (!count) continue;
      drawPageBadge(ctx, ox + p.vx * S, oy + p.vy * S, p.width * S, p.height * S, count, s.highlight !== null, theme, dpr);
    }
  }
};

const drawPageGrid = (
  ctx: CanvasRenderingContext2D,
  p: PageCard,
  scale: number,
  theme: Theme,
  c0: number,
  r0: number,
  c1: number,
  r1: number,
  S: number,
  pOx: number,
  pOy: number,
  W: number,
  H: number,
  dpr: number,
): void => {
  const left = Math.max(0, pOx + p.col * S);
  const right = Math.min(W, pOx + (p.col + p.width) * S);
  const top = Math.max(0, pOy + p.row * S);
  const bottom = Math.min(H, pOy + (p.row + p.height) * S);

  const lines = (major: boolean, lineWidth: number) => {
    const path = new Path2D();
    const shift = lineWidth % 2 === 1 ? 0.5 : 0;
    const step = major ? 10 : 1;
    const maxC = p.col + p.width;
    const maxR = p.row + p.height;
    for (let c = Math.ceil(c0 / step) * step; c <= Math.min(c1 + 1, maxC); c += step) {
      if (!major && c % 10 === 0) continue;
      const x = Math.round(pOx + c * S) + shift;
      path.moveTo(x, top);
      path.lineTo(x, bottom);
    }
    for (let r = Math.ceil(r0 / step) * step; r <= Math.min(r1 + 1, maxR); r += step) {
      if (!major && r % 10 === 0) continue;
      const y = Math.round(pOy + r * S) + shift;
      path.moveTo(left, y);
      path.lineTo(right, y);
    }
    ctx.lineWidth = lineWidth;
    ctx.stroke(path);
  };

  ctx.lineCap = 'butt';
  if (scale >= FINE_GRID_SCALE) {
    ctx.strokeStyle = theme.grid;
    lines(false, 1);
  }
  ctx.strokeStyle = theme.gridMajor;
  lines(true, Math.max(1, Math.round(dpr)));
};

const drawPagedCenter = (
  ctx: CanvasRenderingContext2D,
  s: RenderState,
  layout: PageLayout,
  pages: readonly PageCard[],
  theme: Theme,
  S: number,
  ox: number,
  oy: number,
  dpr: number,
): void => {
  const { width, height } = s.chart;
  if (width <= 0 || height <= 0) return;
  const cx = centerBand(width);
  const cy = centerBand(height);

  // Subtle translucent centre bands clipped inside each visible sheet.
  ctx.fillStyle = theme.centerBand;
  for (const p of pages) {
    const cStart = Math.max(p.col, cx.start);
    const cEnd = Math.min(p.col + p.width, cx.start + cx.span);
    if (cEnd > cStart) {
      ctx.fillRect(ox + (p.vx + cStart - p.col) * S, oy + p.vy * S, (cEnd - cStart) * S, p.height * S);
    }
    const rStart = Math.max(p.row, cy.start);
    const rEnd = Math.min(p.row + p.height, cy.start + cy.span);
    if (rEnd > rStart) {
      ctx.fillRect(ox + p.vx * S, oy + (p.vy + rStart - p.row) * S, p.width * S, (rEnd - rStart) * S);
    }
  }

  // Continuous centre axis crosshair across the full page grid.
  const lw = Math.max(1, Math.round(1.5 * dpr));
  const shift = lw % 2 === 1 ? 0.5 : 0;
  ctx.strokeStyle = theme.centerLine;
  ctx.lineWidth = lw;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  const vLines = cx.axis !== null ? [cx.axis] : [cx.start, cx.start + 1];
  for (const c of vLines) {
    const x = Math.round(ox + axisToVirtual(c, layout.colBands) * S) + shift;
    ctx.moveTo(x, oy);
    ctx.lineTo(x, oy + layout.totalH * S);
  }
  const hLines = cy.axis !== null ? [cy.axis] : [cy.start, cy.start + 1];
  for (const r of hLines) {
    const y = Math.round(oy + axisToVirtual(r, layout.rowBands) * S) + shift;
    ctx.moveTo(ox, y);
    ctx.lineTo(ox + layout.totalW * S, y);
  }
  ctx.stroke();
};

const drawPagedGuides = (
  ctx: CanvasRenderingContext2D,
  s: RenderState,
  layout: PageLayout,
  pages: readonly PageCard[],
  theme: Theme,
  S: number,
  ox: number,
  oy: number,
  dpr: number,
): void => {
  const sel = s.selected;
  if (!sel) return;
  const selVx = cellToVirtual(sel.col, layout.colBands);
  const selVy = cellToVirtual(sel.row, layout.rowBands);
  const sx = ox + selVx * S;
  const sy = oy + selVy * S;

  ctx.fillStyle = theme.guide;
  for (const p of pages) {
    const hasCol = sel.col >= p.col && sel.col < p.col + p.width;
    const hasRow = sel.row >= p.row && sel.row < p.row + p.height;
    const px0 = ox + p.vx * S;
    const py0 = oy + p.vy * S;
    if (hasRow) ctx.fillRect(px0, sy, p.width * S, S);
    if (hasCol) {
      if (hasRow) {
        ctx.fillRect(sx, py0, S, sy - py0);
        ctx.fillRect(sx, sy + S, S, py0 + p.height * S - sy - S);
      } else {
        ctx.fillRect(sx, py0, S, p.height * S);
      }
    }
  }

  const lw = Math.max(2, Math.round(2 * dpr));
  ctx.strokeStyle = theme.selection;
  ctx.lineWidth = lw;
  const pad = S < 2 * lw ? lw / 2 : 0;
  ctx.strokeRect(sx - pad, sy - pad, S + 2 * pad, S + 2 * pad);
};

const drawPageBadge = (
  ctx: CanvasRenderingContext2D,
  px0: number,
  py0: number,
  pw: number,
  ph: number,
  count: PageCount,
  isHighlight: boolean,
  theme: Theme,
  dpr: number,
): void => {
  if (pw < 20 * dpr || ph < 18 * dpr) return;
  const cx = px0 + pw / 2;
  const cy = py0 + ph / 2;
  const mainText = count.total === 0 ? '-' : String(count.remaining);
  const subText = count.total === 0 ? '' : `(${count.total})`;

  let mainPx = Math.max(10 * dpr, Math.min(pw * 0.34, ph * 0.3, 30 * dpr));
  ctx.font = `700 ${Math.round(mainPx)}px ${SANS}`;
  const measuredMain = ctx.measureText(mainText).width;
  const maxTextW = pw * 0.8;
  if (measuredMain > maxTextW && measuredMain > 0) {
    mainPx *= maxTextW / measuredMain;
    ctx.font = `700 ${Math.round(mainPx)}px ${SANS}`;
  }
  const mainW = ctx.measureText(mainText).width;

  const showSub = subText !== '' && ph >= 34 * dpr;
  const subPx = Math.max(8 * dpr, mainPx * 0.46);
  let subW = 0;
  if (showSub) {
    ctx.font = `500 ${Math.round(subPx)}px ${SANS}`;
    subW = ctx.measureText(subText).width;
  }

  const padX = Math.max(4 * dpr, mainPx * 0.3);
  const padY = Math.max(3 * dpr, mainPx * 0.22);
  const lineGap = showSub ? mainPx * 0.12 : 0;
  const boxW = Math.min(pw - 2 * dpr, Math.max(mainW, subW) + 2 * padX);
  const boxH = Math.min(ph - 2 * dpr, mainPx + (showSub ? subPx + lineGap : 0) + 2 * padY);
  const radius = Math.min(6 * dpr, boxH / 3);

  ctx.fillStyle = theme.badgeBg;
  ctx.beginPath();
  ctx.roundRect(cx - boxW / 2, cy - boxH / 2, boxW, boxH, radius);
  ctx.fill();
  if (isHighlight && count.remaining > 0) {
    ctx.strokeStyle = theme.highlight;
    ctx.lineWidth = Math.max(1.5, Math.round(1.5 * dpr));
    ctx.stroke();
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const mainY = showSub ? cy - (subPx + lineGap) / 2 : cy;
  ctx.font = `700 ${Math.round(mainPx)}px ${SANS}`;
  ctx.fillStyle = count.total === 0 ? theme.badgeMuted : count.remaining === 0 ? theme.badgeDone : theme.ink;
  ctx.fillText(mainText, cx, mainY);

  if (showSub) {
    ctx.font = `500 ${Math.round(subPx)}px ${SANS}`;
    ctx.fillStyle = theme.badgeMuted;
    ctx.fillText(subText, cx, mainY + mainPx / 2 + lineGap + subPx / 2);
  }
};

/**
 * Subtle top-right corner triangle on stitched cells whose thread colour blends
 * into the paper background (e.g. DMC BLANC in light theme or 310 in dark theme).
 */
const drawNearPaperMarks = (
  ctx: CanvasRenderingContext2D,
  s: RenderState,
  g: Glyphs,
  c0: number,
  r0: number,
  c1: number,
  r1: number,
  S: number,
  ox: number,
  oy: number,
): void => {
  const { cells, width } = s.chart;
  const stitched = s.progress.stitched;
  let onLight: Path2D | null = null;
  let onDark: Path2D | null = null;
  const k = S * 0.3;
  for (let r = r0; r <= r1; r++) {
    const y = oy + r * S;
    const base = r * width;
    for (let c = c0; c <= c1; c++) {
      const i = base + c;
      if (!stitched[i]) continue;
      const sym = cells[i];
      if (!g.nearPaper[sym]) continue;
      const x = ox + c * S + S;
      const path = g.lightThread[sym] ? (onLight ??= new Path2D()) : (onDark ??= new Path2D());
      path.moveTo(x - k, y);
      path.lineTo(x, y);
      path.lineTo(x, y + k);
      path.closePath();
    }
  }
  if (onLight) {
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.fill(onLight);
  }
  if (onDark) {
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.fill(onDark);
  }
}

/** ctx.font strings for one cell size: courier, ursa, and CID text by textSize. */
export interface SymbolFonts {
  S: number;
  courier: string;
  ursa: string;
  cid: [string, string, string];
}

export const symbolFonts = (S: number): SymbolFonts => ({
  S,
  courier: `${Math.round(S * 0.78)}px ${MONO}`,
  ursa: `bold ${Math.round(S * 0.72)}px ${SERIF}`,
  cid: [
    `bold ${Math.round(S * 0.42)}px ${SANS}`,
    `bold ${Math.round(S * 0.3)}px ${SANS}`,
    `bold ${Math.round(S * 0.23)}px ${SANS}`,
  ],
});

export const drawSymbols = (
  ctx: CanvasRenderingContext2D,
  s: RenderState,
  g: Glyphs,
  fonts: SymbolFonts,
  theme: Theme,
  c0: number,
  r0: number,
  c1: number,
  r1: number,
  S: number,
  ox: number,
  oy: number,
  sprites?: GlyphSpriteCache,
): void => {
  const { cells, width } = s.chart;
  const stitched = s.progress.stitched;
  const inks = [theme.ink, STITCHED_INK_LIGHT, STITCHED_INK_DARK] as const;

  if (g.hasVectors && sprites) {
    ctx.imageSmoothingEnabled = true;
    for (let r = r0; r <= r1; r++) {
      const y = oy + r * S;
      const base = r * width;
      for (let c = c0; c <= c1; c++) {
        const i = base + c;
        const sym = cells[i];
        if (g.font[sym] !== VECTOR_GLYPH) continue;
        const path = g.paths[sym];
        if (!path) continue;
        const inkIdx = stitched[i] ? (g.lightThread[sym] ? 1 : 2) : 0;
        const sprite = sprites.get(sym, inkIdx, inks[inkIdx], path);
        if (sprite) ctx.drawImage(sprite, ox + c * S, y, S, S);
      }
    }
    ctx.imageSmoothingEnabled = false;
  }

  if (!g.hasText) return;

  const half = S / 2;
  const radius = S * 0.4;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  // One pass per font code so ctx.font changes once per pass (CID passes:
  // once per text size in use), never per cell.
  for (let f = 0; f < 4; f++) {
    let currentSize = -1;
    let currentInk = -1;
    const frames: (Path2D | null)[] | null = f >= 2 ? [null, null, null] : null;
    for (let r = r0; r <= r1; r++) {
      const y = oy + r * S + half;
      const base = r * width;
      for (let c = c0; c <= c1; c++) {
        const i = base + c;
        const sym = cells[i];
        if (g.font[sym] !== f) continue;
        const size = f >= 2 ? g.textSize[sym] : 0;
        if (size !== currentSize) {
          ctx.font = f === 0 ? fonts.courier : f === 1 ? fonts.ursa : fonts.cid[size];
          currentSize = size;
        }
        const inkIdx = stitched[i] ? (g.lightThread[sym] ? 1 : 2) : 0;
        if (inkIdx !== currentInk) {
          ctx.fillStyle = inks[inkIdx];
          currentInk = inkIdx;
        }
        const x = ox + c * S + half;
        ctx.fillText(g.text[sym], x, y + (f === 0 ? S * 0.04 : 0));
        if (f === 2) {
          const path = (frames![inkIdx] ??= new Path2D());
          path.moveTo(x + radius, y);
          path.arc(x, y, radius, 0, Math.PI * 2);
        } else if (f === 3) {
          const path = (frames![inkIdx] ??= new Path2D());
          path.roundRect(x - radius, y - radius, 2 * radius, 2 * radius, radius * 0.35);
        }
      }
    }
    if (frames) {
      ctx.lineWidth = Math.max(1, S * 0.05);
      for (let k = 0; k < 3; k++) {
        const path = frames[k];
        if (!path) continue;
        ctx.strokeStyle = inks[k];
        ctx.stroke(path);
      }
    }
  }
}

const drawGrid = (
  ctx: CanvasRenderingContext2D,
  s: RenderState,
  theme: Theme,
  c0: number,
  r0: number,
  c1: number,
  r1: number,
  S: number,
  ox: number,
  oy: number,
  W: number,
  H: number,
  dpr: number,
): void => {
  const { width, height } = s.chart;
  const left = Math.max(0, ox);
  const right = Math.min(W, ox + width * S);
  const top = Math.max(0, oy);
  const bottom = Math.min(H, oy + height * S);

  const lines = (major: boolean, lineWidth: number) => {
    const path = new Path2D();
    // Odd widths sit on half pixels to stay crisp.
    const shift = lineWidth % 2 === 1 ? 0.5 : 0;
    const step = major ? 10 : 1;
    for (let c = Math.ceil(c0 / step) * step; c <= c1 + 1; c += step) {
      if (!major && c % 10 === 0) continue;
      const x = Math.round(ox + c * S) + shift;
      path.moveTo(x, top);
      path.lineTo(x, bottom);
    }
    for (let r = Math.ceil(r0 / step) * step; r <= r1 + 1; r += step) {
      if (!major && r % 10 === 0) continue;
      const y = Math.round(oy + r * S) + shift;
      path.moveTo(left, y);
      path.lineTo(right, y);
    }
    ctx.lineWidth = lineWidth;
    ctx.stroke(path);
  };

  ctx.lineCap = 'butt';
  if (s.viewport.scale >= FINE_GRID_SCALE) {
    ctx.strokeStyle = theme.grid;
    lines(false, 1);
  }
  ctx.strokeStyle = theme.gridMajor;
  lines(true, Math.max(1, Math.round(dpr)));
}

/**
 * Centre band for one axis of length `cells`:
 * - even: the two cells straddling the exact midpoint (`axis = cells / 2`);
 * - odd: the single middle cell (`axis = null`, framed along both its edges).
 */
export const centerBand = (cells: number): { start: number; span: number; axis: number | null } => {
  if (cells % 2 === 0) return { start: cells / 2 - 1, span: 2, axis: cells / 2 };
  return { start: (cells - 1) / 2, span: 1, axis: null };
};

const drawCenter = (
  ctx: CanvasRenderingContext2D,
  s: RenderState,
  theme: Theme,
  S: number,
  ox: number,
  oy: number,
  dpr: number,
): void => {
  const { width, height } = s.chart;
  if (width <= 0 || height <= 0) return;
  const cx = centerBand(width);
  const cy = centerBand(height);

  ctx.fillStyle = theme.centerBand;
  ctx.fillRect(ox, oy + cy.start * S, width * S, cy.span * S);
  ctx.fillRect(ox + cx.start * S, oy, cx.span * S, height * S);

  const lw = Math.max(1, Math.round(1.5 * dpr));
  const shift = lw % 2 === 1 ? 0.5 : 0;
  ctx.strokeStyle = theme.centerLine;
  ctx.lineWidth = lw;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  const vLines = cx.axis !== null ? [cx.axis] : [cx.start, cx.start + 1];
  for (const c of vLines) {
    const x = Math.round(ox + c * S) + shift;
    ctx.moveTo(x, oy);
    ctx.lineTo(x, oy + height * S);
  }
  const hLines = cy.axis !== null ? [cy.axis] : [cy.start, cy.start + 1];
  for (const r of hLines) {
    const y = Math.round(oy + r * S) + shift;
    ctx.moveTo(ox, y);
    ctx.lineTo(ox + width * S, y);
  }
  ctx.stroke();
}

const drawGuides = (
  ctx: CanvasRenderingContext2D,
  s: RenderState,
  theme: Theme,
  S: number,
  ox: number,
  oy: number,
  dpr: number,
): void => {
  const sel = s.selected;
  if (!sel) return;
  const { width, height } = s.chart;
  const x = ox + sel.col * S;
  const y = oy + sel.row * S;
  ctx.fillStyle = theme.guide;
  ctx.fillRect(ox, y, width * S, S);
  ctx.fillRect(x, oy, S, y - oy);
  ctx.fillRect(x, y + S, S, oy + height * S - y - S);
  const lw = Math.max(2, Math.round(2 * dpr));
  ctx.strokeStyle = theme.selection;
  ctx.lineWidth = lw;
  const pad = S < 2 * lw ? lw / 2 : 0;
  ctx.strokeRect(x - pad, y - pad, S + 2 * pad, S + 2 * pad);
}

// ---------------------------------------------------------------- rulers

const RULER_STEPS = [10, 20, 50, 100, 200, 500];

/** Smallest label step (in cells, a multiple of 10) keeping labels >= minGap CSS px apart. */
export const rulerLabelStep = (scale: number, minGap: number): number =>
  RULER_STEPS.find((step) => step * scale >= minGap) ?? RULER_STEPS[RULER_STEPS.length - 1];

/**
 * Draws one ruler strip. `axis` 'x' is the top ruler (columns), 'y' the left
 * one (rows). Labels are 1-based like the PDF (10, 20, ...) and centred on
 * their column / row; the selected one is drawn on a mark.
 */
export const drawRuler = (
  ctx: CanvasRenderingContext2D,
  axis: 'x' | 'y',
  v: Viewport,
  cells: number,
  length: number,
  thickness: number,
  dpr: number,
  selected: number | null,
  theme: Theme = DEFAULT_THEME,
  layout: PageLayout | null = null,
): void => {
  const horizontal = axis === 'x';
  const offset = horizontal ? v.x : v.y;
  const bands = layout ? (horizontal ? layout.colBands : layout.rowBands) : null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = theme.rulerBg;
  if (horizontal) ctx.fillRect(0, 0, length, thickness);
  else ctx.fillRect(0, 0, thickness, length);

  const minGap = horizontal ? 30 : 16;
  const step = rulerLabelStep(v.scale, minGap);
  const selPos =
    selected === null
      ? null
      : offset + ((bands ? cellToVirtual(selected, bands) : selected) + 0.5) * v.scale;
  const fontPx = horizontal ? 11 : 10;
  ctx.font = `${fontPx}px ${SANS}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = horizontal ? 'center' : 'right';
  ctx.fillStyle = theme.rulerInk;

  const at = (pos: number, text: string) => {
    if (horizontal) ctx.fillText(text, pos, thickness / 2 + 0.5);
    else ctx.fillText(text, thickness - 4, pos + 0.5);
  };

  if (bands) {
    let lastPos = -Infinity;
    for (const b of bands) {
      const first = Math.ceil((b.start + 1) / step) * step;
      for (let n = first; n <= b.end; n += step) {
        const pos = offset + (b.pos + (n - 1 - b.start) + 0.5) * v.scale;
        if (pos < -minGap) continue;
        if (pos > length + minGap) break;
        if (pos - lastPos < minGap) continue;
        if (selPos !== null && Math.abs(pos - selPos) < minGap) continue;
        at(pos, String(n));
        lastPos = pos;
      }
    }
  } else {
    const first = Math.max(step, Math.ceil((-offset / v.scale) / step) * step);
    for (let n = first; n <= cells; n += step) {
      const pos = offset + (n - 0.5) * v.scale;
      if (pos > length + minGap) break;
      if (selPos !== null && Math.abs(pos - selPos) < minGap) continue;
      at(pos, String(n));
    }
  }

  const centerCoord = bands ? axisToVirtual(cells / 2, bands) : cells / 2;
  const centerPos = offset + centerCoord * v.scale;
  if (cells > 0 && centerPos >= -6 && centerPos <= length + 6) {
    ctx.fillStyle = theme.centerLine;
    ctx.beginPath();
    if (horizontal) {
      ctx.moveTo(centerPos - 4, thickness - 5);
      ctx.lineTo(centerPos + 4, thickness - 5);
      ctx.lineTo(centerPos, thickness);
    } else {
      ctx.moveTo(thickness - 5, centerPos - 4);
      ctx.lineTo(thickness - 5, centerPos + 4);
      ctx.lineTo(thickness, centerPos);
    }
    ctx.closePath();
    ctx.fill();
  }

  if (selected !== null && selPos !== null && selPos > -minGap && selPos < length + minGap) {
    const text = String(selected + 1);
    ctx.font = `bold ${fontPx}px ${SANS}`;
    const tw = ctx.measureText(text).width + 8;
    ctx.fillStyle = theme.rulerMarkBg;
    if (horizontal) ctx.fillRect(selPos - tw / 2, 2, tw, thickness - 4);
    else ctx.fillRect(2, selPos - 8, thickness - 4, 16);
    ctx.fillStyle = theme.rulerMarkInk;
    at(selPos, text);
  }
};
