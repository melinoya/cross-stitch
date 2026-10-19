
/**
 * Extract the font family from a PDF font name.
 * Strips 6-character subset prefix (e.g., 'ECJNIK+') and matches
 * the remaining name case-insensitively.
 * Returns 'courier' or 'ursa', or null for unsupported fonts.
 */
export function fontFamily(pdfFontName: string): 'courier' | 'ursa' | null {
  // Strip subset prefix: 6 uppercase letters followed by '+'
  const strippedName = pdfFontName.replace(/^[A-Z]{6}\+/, '');

  // Convert to lowercase for case-insensitive comparison
  const lowerName = strippedName.toLowerCase();

  if (lowerName.startsWith('courier')) {
    return 'courier';
  }

  if (lowerName.startsWith('ursasoftware')) {
    return 'ursa';
  }

  return null;
}

// Re-export symbolId from types
export { symbolId } from './types';
