// Positioned glyph extraction from a pdf.js operator list.
// Runs in the browser (main thread or Web Worker) and in Node; no DOM or canvas needed.
import { OPS, type PDFPageProxy } from 'pdfjs-dist';
import { fontFamily } from '../fontFamily';
import { type FontFamily, type SymbolId, symbolId } from '../types';

export interface PageGlyph {
  fontName: string; // PDF BaseFont, e.g. 'ECJNIK+Ursasoftware'
  family: FontFamily | null;
  unicode: string;
  charCode: number; // original char code / CID
  x: number; // glyph centre, page viewport coordinates (scale 1, y down)
  y: number;
  size: number; // effective font size in page units
  width: number; // advance width in page units (joins text glyphs into words)
}

/**
 * Options `getDocument` must be called with so that font objects expose
 * their PDF BaseFont name (`name`) and metrics to `extractGlyphs`.
 */
export const PDF_DOCUMENT_OPTIONS = { fontExtraProperties: true } as const;

type Matrix = [number, number, number, number, number, number];

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** Product A·B in PDF row-vector convention: apply A, then B. */
const mul = (a: readonly number[], b: readonly number[]): Matrix => [
  a[0] * b[0] + a[1] * b[2],
  a[0] * b[1] + a[1] * b[3],
  a[2] * b[0] + a[3] * b[2],
  a[2] * b[1] + a[3] * b[3],
  a[4] * b[0] + a[5] * b[2] + b[4],
  a[4] * b[1] + a[5] * b[3] + b[5],
];

interface PdfGlyph {
  unicode: string;
  originalCharCode: number;
  width: number;
  fontChar?: string;
}

interface PdfFont {
  name?: string;
  loadedName?: string;
  fontMatrix?: number[];
}

interface GraphicsState {
  ctm: Matrix;
  fontRef: string | null;
  fontSize: number;
  charSpacing: number;
  wordSpacing: number;
  hScale: number;
  leading: number; // pdf.js convention: nextLine moves by (0, leading)
  rise: number;
}

interface FontInfo {
  name: string;
  loadedName: string;
  family: FontFamily | null;
  widthScale: number; // glyph width units -> em
}

// pdf.js internal DrawOPS enum (from pdfjs-dist makePathFromDrawOPS).
const DRAW_MOVE_TO = 0;
const DRAW_LINE_TO = 1;
const DRAW_CURVE_TO = 2;
const DRAW_QUAD_TO = 3;
const DRAW_CLOSE = 4;

// Reference em-box span used when scaling glyphs into a 0..100 cell box:
// keeps small glyphs (dots, dashes) at their natural relative size while
// fitting full-size icons comfortably inside [12..88].
const GLYPH_REF_SPAN = 0.78;
const GLYPH_TARGET_SPAN = 76;

const round1 = (n: number): number => Math.round(n * 10) / 10;

/**
 * Converts a pdf.js glyph DrawOPS numeric array (font space, y up) into an
 * SVG path `d` string centred in a 0..100 × 0..100 cell box (y down).
 */
export const drawOpsToSvgPath = (ops: ArrayLike<number> | null | undefined): string => {
  if (!ops || ops.length === 0) return '';
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < ops.length; ) {
    const op = ops[i++];
    const coords = op === DRAW_MOVE_TO || op === DRAW_LINE_TO ? 2 : op === DRAW_QUAD_TO ? 4 : op === DRAW_CURVE_TO ? 6 : 0;
    if (i + coords > ops.length) break;
    for (let k = 0; k < coords; k += 2) {
      const gx = ops[i + k];
      const gy = ops[i + k + 1];
      if (gx < minX) minX = gx;
      if (gx > maxX) maxX = gx;
      if (gy < minY) minY = gy;
      if (gy > maxY) maxY = gy;
    }
    i += coords;
  }
  if (!Number.isFinite(minX)) return '';

  const span = Math.max(maxX - minX, maxY - minY, GLYPH_REF_SPAN);
  const scale = GLYPH_TARGET_SPAN / span;
  const midX = (minX + maxX) / 2;
  const midY = (minY + maxY) / 2;
  const tx = (v: number) => round1(50 + (v - midX) * scale);
  const ty = (v: number) => round1(50 - (v - midY) * scale);

  const out: string[] = [];
  for (let i = 0; i < ops.length; ) {
    const op = ops[i++];
    if (op === DRAW_MOVE_TO && i + 2 <= ops.length) {
      out.push(`M${tx(ops[i])} ${ty(ops[i + 1])}`);
      i += 2;
    } else if (op === DRAW_LINE_TO && i + 2 <= ops.length) {
      out.push(`L${tx(ops[i])} ${ty(ops[i + 1])}`);
      i += 2;
    } else if (op === DRAW_CURVE_TO && i + 6 <= ops.length) {
      out.push(
        `C${tx(ops[i])} ${ty(ops[i + 1])} ${tx(ops[i + 2])} ${ty(ops[i + 3])} ${tx(ops[i + 4])} ${ty(ops[i + 5])}`,
      );
      i += 6;
    } else if (op === DRAW_QUAD_TO && i + 4 <= ops.length) {
      out.push(`Q${tx(ops[i])} ${ty(ops[i + 1])} ${tx(ops[i + 2])} ${ty(ops[i + 3])}`);
      i += 4;
    } else if (op === DRAW_CLOSE) {
      out.push('Z');
    } else {
      break;
    }
  }
  return out.join('');
};

// Glyph centre convention.
// MacStitch/WinStitch place every symbol so that its em square (left edge to
// left + 1em, baseline to baseline + 1em) is centred in the chart cell; the
// advance widths differ (Courier 600, Ursasoftware 819), so the em-square
// centre is used for symbol fonts. Other text (ruler numbers, key) uses the
// advance-box centre horizontally and roughly half the cap height vertically.
const SYMBOL_CENTER_Y = 0.5;
const TEXT_CENTER_Y = 0.35;

const IMAGE_OPS: ReadonlySet<number> = new Set([
  OPS.paintImageXObject,
  OPS.paintInlineImageXObject,
  OPS.paintInlineImageXObjectGroup,
  OPS.paintImageXObjectRepeat,
  OPS.paintImageMaskXObject,
  OPS.paintImageMaskXObjectGroup,
  OPS.paintImageMaskXObjectRepeat,
  OPS.paintSolidColorImageMask,
]);

export const hasImages = async (page: PDFPageProxy): Promise<boolean> => {
  const { fnArray } = await page.getOperatorList();
  return fnArray.some((fn) => IMAGE_OPS.has(fn));
};

/**
 * All non-space glyphs of the page in content-stream order, with glyph centres.
 * When `glyphPaths` is provided, also populates normalized SVG `d` paths (0..100
 * cell box) for any symbol glyph not yet recorded.
 */
export const extractGlyphs = async (
  page: PDFPageProxy,
  glyphPaths?: Map<SymbolId, string>,
): Promise<PageGlyph[]> => {
  const { fnArray, argsArray } = await page.getOperatorList();
  const viewport = page.getViewport({ scale: 1 }).transform as Matrix;

  const fonts = new Map<string, FontInfo>();
  const fontInfo = (ref: string): FontInfo => {
    let info = fonts.get(ref);
    if (!info) {
      const font = page.commonObjs.get(ref) as PdfFont;
      if (!font.name) {
        throw new Error(`Font ${ref} has no name: open the document with PDF_DOCUMENT_OPTIONS`);
      }
      info = {
        name: font.name,
        loadedName: font.loadedName ?? ref,
        family: fontFamily(font.name),
        widthScale: (font.fontMatrix ?? [0.001])[0],
      };
      fonts.set(ref, info);
    }
    return info;
  };

  const out: PageGlyph[] = [];
  const stack: GraphicsState[] = [];
  let gs: GraphicsState = {
    ctm: IDENTITY,
    fontRef: null,
    fontSize: 0,
    charSpacing: 0,
    wordSpacing: 0,
    hScale: 1,
    leading: 0,
    rise: 0,
  };
  let textMatrix: Matrix = IDENTITY;
  let lineX = 0;
  let lineY = 0;
  let x = 0;
  let y = 0;

  const moveText = (dx: number, dy: number) => {
    x = lineX += dx;
    y = lineY += dy;
  };

  for (let i = 0; i < fnArray.length; i++) {
    const args = argsArray[i];
    switch (fnArray[i]) {
      case OPS.save:
        stack.push({ ...gs });
        break;
      case OPS.restore:
        gs = stack.pop() ?? gs;
        break;
      case OPS.transform:
        gs.ctm = mul(args, gs.ctm);
        break;
      case OPS.paintFormXObjectBegin:
        stack.push({ ...gs });
        if (args[0]) gs.ctm = mul(args[0], gs.ctm);
        break;
      case OPS.paintFormXObjectEnd:
        gs = stack.pop() ?? gs;
        break;
      case OPS.beginText:
        textMatrix = IDENTITY;
        x = y = lineX = lineY = 0;
        break;
      case OPS.setTextMatrix:
        textMatrix = Array.from(args.length === 1 ? args[0] : args) as Matrix;
        x = y = lineX = lineY = 0;
        break;
      case OPS.moveText:
        moveText(args[0], args[1]);
        break;
      case OPS.setLeadingMoveText:
        gs.leading = args[1];
        moveText(args[0], args[1]);
        break;
      case OPS.nextLine:
        moveText(0, gs.leading);
        break;
      case OPS.setLeading:
        gs.leading = -args[0];
        break;
      case OPS.setCharSpacing:
        gs.charSpacing = args[0];
        break;
      case OPS.setWordSpacing:
        gs.wordSpacing = args[0];
        break;
      case OPS.setHScale:
        gs.hScale = args[0] / 100;
        break;
      case OPS.setTextRise:
        gs.rise = args[0];
        break;
      case OPS.setFont:
        gs.fontRef = args[0];
        gs.fontSize = args[1];
        break;
      case OPS.showText: {
        if (!gs.fontRef) break;
        const font = fontInfo(gs.fontRef);
        const { fontSize, hScale } = gs;
        // text space -> viewport
        const m = mul(mul(textMatrix, gs.ctm), viewport);
        const size = Math.abs(fontSize) * Math.hypot(m[2], m[3]);
        const xScale = Math.hypot(m[0], m[1]) * hScale;
        const symbol = font.family !== null;
        const cy = y + gs.rise + (symbol ? SYMBOL_CENTER_Y : TEXT_CENTER_Y) * fontSize;
        let run = 0; // advance within this showText, before horizontal scaling
        for (const item of args[0] as (PdfGlyph | number)[]) {
          if (typeof item === 'number') {
            run -= (item * fontSize) / 1000;
            continue;
          }
          const advance = item.width * font.widthScale * fontSize;
          const isSpace = item.unicode === ' ';
          const blank = item.unicode.trim() === '' && font.family !== 'ursa';
          if (!blank) {
            if (glyphPaths && font.family && item.fontChar) {
              const id = symbolId(font.family, item.unicode, item.originalCharCode);
              if (!glyphPaths.has(id)) {
                const pathObjId = `${font.loadedName}_path_${item.fontChar}`;
                if (page.commonObjs.has(pathObjId)) {
                  const raw = page.commonObjs.get(pathObjId) as { path?: ArrayLike<number> } | undefined;
                  const svg = drawOpsToSvgPath(raw?.path);
                  if (svg) glyphPaths.set(id, svg);
                }
              }
            }
            const cx = x + (run + (symbol ? fontSize : advance) / 2) * hScale;
            out.push({
              fontName: font.name,
              family: font.family,
              unicode: item.unicode,
              charCode: item.originalCharCode,
              x: m[0] * cx + m[2] * cy + m[4],
              y: m[1] * cx + m[3] * cy + m[5],
              size,
              width: advance * xScale,
            });
          }
          run += advance + gs.charSpacing + (isSpace ? gs.wordSpacing : 0);
        }
        x += run * hScale;
        break;
      }
    }
  }
  return out;
}
