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

export interface Chart {
  title: string;
  width: number;
  height: number;
  symbols: SymbolId[]; // index 0 reserved for empty cell
  cells: Uint16Array; // width*height, row-major, values are indices into symbols
  key: KeyEntry[];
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
export function symbolId(
  family: FontFamily,
  unicode: string,
  charCode?: number
): SymbolId {
  // Check if unicode needs fallback
  if (
    unicode === '' ||
    /^\s+$/.test(unicode) || // whitespace
    /^[\p{Cc}\p{Cf}]$/u.test(unicode) // control characters
  ) {
    // Fallback to CID format
    if (charCode === undefined) {
      throw new Error(
        `charCode required for empty, whitespace, or control character unicode in family ${family}`
      );
    }
    return `${family}:cid${charCode}`;
  }

  // Check for Private Use Area (U+E000–U+F8FF)
  const charCodeOfUnicode = unicode.charCodeAt(0);
  if (charCodeOfUnicode >= 0xe000 && charCodeOfUnicode <= 0xf8ff) {
    // Fallback to CID format
    if (charCode === undefined) {
      throw new Error(
        `charCode required for Private Use Area character U+${charCodeOfUnicode.toString(16).toUpperCase().padStart(4, '0')} in family ${family}`
      );
    }
    return `${family}:cid${charCode}`;
  }

  // Normal case: use unicode
  return `${family}:${unicode}`;
}
