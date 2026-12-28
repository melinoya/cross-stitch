import { describe, expect, it } from 'vitest';
import { applyMarks, createProgress } from '../../src/core/progress';
import type { Chart } from '../../src/core/types';
import {
  DEFAULT_THEME,
  STITCHED_INK_DARK,
  STITCHED_INK_LIGHT,
  buildGlyphs,
  buildHighlightLayers,
  buildOverview,
  cellSymbolInk,
  centerBand,
  drawSymbols,
  isNearPaper,
  levelOfDetail,
  parseColor,
  rulerLabelStep,
  symbolColors,
  symbolFonts,
  symbolLabel,
  updateOverview,
  withPending,
} from '../../src/ui/chart/renderer';
import { cellLine, fitViewport } from '../../src/ui/chart/viewport';

const tiny = (width: number, height: number, cells: number[], symbols = ['', 'courier:A', 'ursa:B']): Chart => ({
  title: 't',
  width,
  height,
  symbols,
  cells: Uint16Array.from(cells),
  key: [],
});

const px = (img: { data: Uint8ClampedArray }, i: number) => [...img.data.slice(i * 4, i * 4 + 4)];
const paper = () => {
  const c = parseColor(DEFAULT_THEME.paper)!;
  return [c[0], c[1], c[2], 255];
};

describe('levelOfDetail', () => {
  it('switches at 4 and 10 px per cell', () => {
    expect(levelOfDetail(3)).toBe('overview');
    expect(levelOfDetail(6)).toBe('cells');
    expect(levelOfDetail(12)).toBe('symbols');
    expect(levelOfDetail(4)).toBe('cells');
    expect(levelOfDetail(10)).toBe('symbols');
  });
});

describe('buildOverview', () => {
  it('paints stitched cells with the thread colour and the rest with the paper colour', () => {
    const chart = tiny(2, 1, [1, 1]);
    const p = applyMarks(createProgress(2), [0], true, 1);
    const img = buildOverview(chart, ['', '#ff0000', '#00ff00'], p);
    expect(img.width).toBe(2);
    expect(img.height).toBe(1);
    expect(px(img, 0)).toEqual([255, 0, 0, 255]);
    expect(px(img, 1)).toEqual(paper());
  });

  it('updateOverview repaints only the given cells', () => {
    const chart = tiny(3, 1, [1, 2, 1]);
    const colors = ['', '#ff0000', '#00ff00'];
    const before = createProgress(3);
    const img = buildOverview(chart, colors, before);
    const after = applyMarks(before, [0, 1, 2], true, 1);
    updateOverview(img, chart, colors, after, [1]);
    expect(px(img, 0)).toEqual(paper()); // not listed, untouched
    expect(px(img, 1)).toEqual([0, 255, 0, 255]);
    updateOverview(img, chart, colors, createProgress(3), [1]);
    expect(px(img, 1)).toEqual(paper());
  });

  it('falls back to paper for an unparsable colour', () => {
    const chart = tiny(1, 1, [1]);
    const img = buildOverview(chart, ['', ''], applyMarks(createProgress(1), [0], true, 1));
    expect(px(img, 0)).toEqual(paper());
  });
});

describe('buildHighlightLayers', () => {
  it('marks unstitched cells of the symbol and dims the others', () => {
    const chart = tiny(3, 1, [1, 2, 1]);
    const p = applyMarks(createProgress(3), [2], true, 1);
    const { under, dim } = buildHighlightLayers(chart, p, 1, DEFAULT_THEME);
    const h = parseColor(DEFAULT_THEME.highlight)!;
    const d = parseColor(DEFAULT_THEME.dim)!;
    expect(px(under, 0)).toEqual([h[0], h[1], h[2], 255]);
    expect(px(under, 1)[3]).toBe(0);
    expect(px(under, 2)[3]).toBe(0); // stitched: thread colour shows through
    expect(px(dim, 0)[3]).toBe(0);
    expect(px(dim, 1)).toEqual([d[0], d[1], d[2], d[3]]);
    expect(px(dim, 2)[3]).toBe(0);
  });
});

describe('parseColor', () => {
  it('reads #rgb, #rrggbb and #rrggbbaa', () => {
    expect(parseColor('#f00')).toEqual([255, 0, 0, 255]);
    expect(parseColor(' #00FF00 ')).toEqual([0, 255, 0, 255]);
    expect(parseColor('#0000ff80')).toEqual([0, 0, 255, 128]);
    expect(parseColor('')).toBeNull();
  });
});

describe('symbolColors and symbolLabel', () => {
  it('maps key entries through the DMC table with a grey fallback', () => {
    const chart: Chart = {
      ...tiny(1, 1, [1], ['', 'courier:A', 'ursa:B', 'ursa:C']),
      key: [
        { symbol: 'courier:A', brand: 'DMC', code: '310', name: 'Black' },
        { symbol: 'ursa:B', brand: 'DMC', code: 'nope', name: '?' },
      ],
    };
    expect(symbolColors(chart)).toEqual(['', '#000000', '#808080', '#808080']);
  });

  it('takes the first key entry of a duplicated symbol, like the key tab', () => {
    const chart: Chart = {
      ...tiny(1, 1, [1], ['', 'courier:A']),
      key: [
        { symbol: 'courier:A', brand: 'DMC', code: '310', name: 'Black' },
        { symbol: 'courier:A', brand: 'DMC', code: 'blanc', name: 'White' },
      ],
    };
    expect(symbolColors(chart)).toEqual(['', '#000000']);
  });

  it('labels unicode symbols by their glyph and cid symbols by number', () => {
    expect(symbolLabel('courier:K')).toEqual({ font: 'courier', text: 'K' });
    expect(symbolLabel("ursa:'")).toEqual({ font: 'ursa', text: "'" });
    expect(symbolLabel('ursa:cid15')).toEqual({ font: 'cid-ursa', text: '15' });
    expect(symbolLabel('courier:cid15')).toEqual({ font: 'cid-courier', text: '15' });
    expect(symbolLabel('')).toEqual({ font: 'courier', text: '' });
  });
});

describe('buildGlyphs', () => {
  it('keeps courier and ursa CID symbols apart and sizes long numbers down', () => {
    const chart = tiny(1, 1, [1], ['', 'courier:cid5', 'ursa:cid5', 'ursa:cid123', 'courier:K', 'ursa:K']);
    const g = buildGlyphs(chart, ['', '', '', '', '', '']);
    expect(g.text[1]).toBe(g.text[2]);
    expect(g.font[1]).not.toBe(g.font[2]);
    expect(g.font[4]).not.toBe(g.font[5]);
    expect(g.textSize[2]).toBe(0);
    expect(g.textSize[3]).toBe(1);
  });

  it('symbolFonts shrinks CID text for longer numbers', () => {
    const f = symbolFonts(40);
    const px = (font: string) => Number(/(\d+)px/.exec(font)![1]);
    expect(px(f.cid[0])).toBeGreaterThan(px(f.cid[1]));
    expect(px(f.cid[1])).toBeGreaterThan(px(f.cid[2]));
  });

  it('flags thread colours close to the paper background', () => {
    expect(isNearPaper('#ffffff', '#ffffff')).toBe(true);
    expect(isNearPaper('#f9f7f1', '#ffffff')).toBe(true);
    expect(isNearPaper('#ff0000', '#ffffff')).toBe(false);
    expect(isNearPaper('#000000', '#1c1917')).toBe(true);
    expect(isNearPaper('#000000', '#ffffff')).toBe(false);

    const chart = tiny(1, 1, [1], ['', 'courier:A', 'courier:B']);
    const light = buildGlyphs(chart, ['', '#ffffff', '#000000'], '#ffffff');
    expect([...light.nearPaper]).toEqual([0, 1, 0]);
    const dark = buildGlyphs(chart, ['', '#ffffff', '#000000'], '#1c1917');
    expect([...dark.nearPaper]).toEqual([0, 0, 1]);
  });

  it('draws symbols on stitched cells too, using ink contrasting with the thread colour', () => {
    expect(cellSymbolInk(false, true, DEFAULT_THEME.ink)).toBe(DEFAULT_THEME.ink);
    expect(cellSymbolInk(true, true, DEFAULT_THEME.ink)).toBe(STITCHED_INK_LIGHT);
    expect(cellSymbolInk(true, false, DEFAULT_THEME.ink)).toBe(STITCHED_INK_DARK);

    const chart = tiny(3, 1, [1, 1, 2], ['', 'courier:A', 'courier:B']);
    const colors = ['', '#000000', '#ffff99']; // A dark thread, B light thread
    const progress = applyMarks(createProgress(3), [1, 2], true, 1); // cell 0 unstitched, 1 & 2 stitched
    const glyphs = buildGlyphs(chart, colors, DEFAULT_THEME.paper);
    const drawn: { text: string; ink: string }[] = [];
    const mock = {
      font: '',
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      textAlign: 'center',
      textBaseline: 'middle',
      fillText(text: string) {
        drawn.push({ text, ink: mock.fillStyle });
      },
    };
    const ctx = mock as unknown as CanvasRenderingContext2D;

    drawSymbols(
      ctx,
      { chart, colors, progress, viewport: { scale: 20, x: 0, y: 0 }, selected: null, highlight: null },
      glyphs,
      symbolFonts(20),
      DEFAULT_THEME,
      0,
      0,
      2,
      0,
      20,
      0,
      0,
    );
    expect(drawn).toEqual([
      { text: 'A', ink: DEFAULT_THEME.ink },
      { text: 'A', ink: STITCHED_INK_DARK },
      { text: 'B', ink: STITCHED_INK_LIGHT },
    ]);
  });

  it('draws PDF vector glyph sprites via drawImage when chart.glyphPaths is present', () => {
    const chart: Chart = {
      ...tiny(2, 1, [1, 1], ['', 'ursa:K']),
      glyphPaths: { 'ursa:K': 'M10 10L90 90Z' },
    };
    const colors = ['', '#000000'];
    const progress = applyMarks(createProgress(2), [1], true, 1);
    const glyphs = buildGlyphs(chart, colors, DEFAULT_THEME.paper);
    expect(glyphs.hasVectors).toBe(true);
    expect(glyphs.hasText).toBe(false);

    const calls: { sym: number; ink: string; x: number; y: number }[] = [];
    const fakeImg = {} as CanvasImageSource;
    const sprites = {
      get: (sym: number, _inkIdx: number, ink: string, path: string) => {
        expect(path).toBe('M10 10L90 90Z');
        calls.push({ sym, ink, x: -1, y: -1 });
        return fakeImg;
      },
    };
    const ctx = {
      imageSmoothingEnabled: false,
      drawImage: (_img: CanvasImageSource, x: number, y: number) => {
        calls[calls.length - 1].x = x;
        calls[calls.length - 1].y = y;
      },
    } as unknown as CanvasRenderingContext2D;

    drawSymbols(
      ctx,
      { chart, colors, progress, viewport: { scale: 20, x: 0, y: 0 }, selected: null, highlight: null },
      glyphs,
      symbolFonts(20),
      DEFAULT_THEME,
      0,
      0,
      1,
      0,
      20,
      0,
      0,
      sprites,
    );
    expect(calls).toEqual([
      { sym: 1, ink: DEFAULT_THEME.ink, x: 0, y: 0 },
      { sym: 1, ink: STITCHED_INK_DARK, x: 20, y: 0 },
    ]);
    expect(ctx.imageSmoothingEnabled).toBe(false);
  });
});

describe('rulerLabelStep', () => {
  it('keeps labels apart at small scales', () => {
    expect(rulerLabelStep(10, 24)).toBe(10);
    expect(rulerLabelStep(2, 24)).toBe(20);
    expect(rulerLabelStep(1, 24)).toBe(50);
  });
});

describe('centerBand', () => {
  it('straddles the two middle cells with a centre axis for even sizes', () => {
    expect(centerBand(386)).toEqual({ start: 192, span: 2, axis: 193 });
    expect(centerBand(500)).toEqual({ start: 249, span: 2, axis: 250 });
    expect(centerBand(2)).toEqual({ start: 0, span: 2, axis: 1 });
  });

  it('selects the single middle cell for odd sizes', () => {
    expect(centerBand(101)).toEqual({ start: 50, span: 1, axis: null });
    expect(centerBand(1)).toEqual({ start: 0, span: 1, axis: null });
  });
});

describe('fitViewport', () => {
  it('fits and centres the whole chart', () => {
    expect(fitViewport(400, 1000, 200, 100)).toEqual({ scale: 2, x: 0, y: 400 });
    expect(fitViewport(1000, 400, 100, 200)).toEqual({ scale: 2, x: 400, y: 0 });
  });

  it('respects the minimum scale', () => {
    const v = fitViewport(360, 640, 386, 500);
    expect(v.scale).toBe(1);
    expect(v.x).toBe(-13);
  });

  it('survives an empty view', () => {
    expect(fitViewport(0, 0, 386, 500).scale).toBe(1);
  });
});

describe('cellLine', () => {
  it('steps through 8-connected cells from a (exclusive) to b (inclusive)', () => {
    const a = { col: 0, row: 0 };
    const b = { col: 7, row: -3 };
    const line = cellLine(a, b);
    expect(line).toHaveLength(7);
    expect(line[line.length - 1]).toEqual(b);
    let prev = a;
    for (const c of line) {
      expect(Math.max(Math.abs(c.col - prev.col), Math.abs(c.row - prev.row))).toBe(1);
      prev = c;
    }
    expect(cellLine({ col: 2, row: 2 }, { col: 2, row: 2 })).toEqual([]);
    expect(cellLine({ col: 2, row: 2 }, { col: 2, row: 0 })).toEqual([
      { col: 2, row: 1 },
      { col: 2, row: 0 },
    ]);
  });
});

describe('pending stroke preview', () => {
  it('withPending shows pending cells as applied without touching the real progress', () => {
    const p = createProgress(3);
    const q = withPending(p, { value: true, cells: [0, 2] });
    expect([...q.stitched]).toEqual([1, 0, 1]);
    expect(q.count).toBe(2);
    expect([...p.stitched]).toEqual([0, 0, 0]);
    const r = withPending(q, { value: false, cells: [0] });
    expect([...r.stitched]).toEqual([0, 0, 1]);
    expect(r.count).toBe(1);
  });

  it('withPending returns the same progress when there is nothing pending', () => {
    const p = createProgress(3);
    expect(withPending(p, undefined)).toBe(p);
    expect(withPending(p, { value: true, cells: [] })).toBe(p);
  });
});
