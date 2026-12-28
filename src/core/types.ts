export type FontFamily = 'courier' | 'ursa';
export type SymbolId = string; // `${FontFamily}:${unicode}` or `${FontFamily}:cid${charCode}`

export interface KeyEntry {
  symbol: SymbolId;
  brand: string; // 'DMC', etc.
  code: string; // '414' | 'ECRU' | 'BLANC'
  name: string;
  strands?: number;
  stitches?: number;
}

export interface ChartPage {
  /** 0-based design coordinates of this PDF sheet. */
  col: number;
  row: number;
  width: number;
  height: number;
}

export interface Chart {
  title: string;
  width: number;
  height: number;
  symbols: SymbolId[]; // index 0 reserved for empty cell
  cells: Uint16Array; // width*height, row-major, values are indices into symbols
  key: KeyEntry[];
  /** PDF sheet rectangles in reading order (undefined for charts saved before page view). */
  pages?: ChartPage[];
  /** Original PDF glyph outlines as SVG `d` paths in a 0..100 cell box (keyed by SymbolId). */
  glyphPaths?: Record<SymbolId, string>;
}

export interface ParseReport {
  sheetCount: number;
  copiesFound: number;
  offLatticeGlyphs: number;
  declaredSize?: { width: number; height: number };
}

export type ParseResult =
  | { kind: 'chart'; chart: Chart; report: ParseReport }
  | { kind: 'image-only' }
  | { kind: 'error'; message: string };

/**
 * Create a SymbolId from a font family and unicode string.
 * Normally returns `${family}:${unicode}`.
 * Falls back to `${family}:cid${charCode}` when:
 * - unicode is empty, or
 * - unicode is whitespace/control character, or
 * - unicode is in Private Use Area (U+E000–U+F8FF)
 * Requires charCode for fallback cases; throws Error if missing.
 */
export const symbolId = (
  family: FontFamily,
  unicode: string,
  charCode?: number
): SymbolId => {
  // Check if unicode needs CID fallback
  const charCodeOfUnicode = unicode.charCodeAt(0);
  const needsCid =
    unicode === '' ||
    /^\s+$/.test(unicode) || // whitespace
    /^[\p{Cc}\p{Cf}]$/u.test(unicode) || // control characters
    (charCodeOfUnicode >= 0xe000 && charCodeOfUnicode <= 0xf8ff); // Private Use Area

  if (needsCid) {
    if (charCode === undefined) {
      throw new Error(
        `charCode required for empty, whitespace, control, or Private Use Area character in family ${family}`
      );
    }
    return `${family}:cid${charCode}`;
  }

  // Normal case: use unicode
  return `${family}:${unicode}`;
}
