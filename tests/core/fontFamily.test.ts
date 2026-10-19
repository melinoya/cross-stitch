import { describe, expect, it } from 'vitest';
import { fontFamily } from '../../src/core/fontFamily';
import { symbolId } from '../../src/core/types';

describe('fontFamily', () => {
  it('extracts ursa from prefix-stripped Ursasoftware', () => {
    expect(fontFamily('ECJNIK+Ursasoftware')).toBe('ursa');
    expect(fontFamily('AAAAAB+Ursasoftware')).toBe('ursa');
  });

  it('extracts courier from prefix-stripped Courier', () => {
    expect(fontFamily('WKLLTD+Courier')).toBe('courier');
  });

  it('extracts courier from Courier-Bold and other variants', () => {
    expect(fontFamily('AAAAAC+Courier-Bold')).toBe('courier');
  });

  it('returns null for Arial and other unsupported fonts', () => {
    expect(fontFamily('NXQKFZ+Arial')).toBeNull();
    expect(fontFamily('AAAAAD+ArialMT')).toBeNull();
  });

  it('is case-insensitive for font names', () => {
    expect(fontFamily('ECJNIK+ursasoftware')).toBe('ursa');
    expect(fontFamily('WKLLTD+courier')).toBe('courier');
    expect(fontFamily('WKLLTD+COURIER')).toBe('courier');
  });

  it('handles missing prefix', () => {
    expect(fontFamily('Ursasoftware')).toBe('ursa');
    expect(fontFamily('Courier')).toBe('courier');
  });
});

describe('symbolId', () => {
  const PUA_F024 = String.fromCodePoint(0xf024);

  it('creates symbol ID from family and unicode character', () => {
    expect(symbolId('ursa', 'K')).toBe('ursa:K');
    expect(symbolId('courier', 'I')).toBe('courier:I');
    expect(symbolId('ursa', 'ƒ')).toBe('ursa:ƒ');
  });

  it('uses cid fallback for empty unicode with charCode', () => {
    expect(symbolId('ursa', '', 15)).toBe('ursa:cid15');
  });

  it('uses cid fallback for Private Use Area characters', () => {
    // U+F024 is in the Private Use Area (U+E000–U+F8FF)
    expect(symbolId('ursa', PUA_F024, 15)).toBe('ursa:cid15');
  });

  it('uses cid fallback for control characters', () => {
    // Control character (U+0001)
    expect(symbolId('ursa', '\u0001', 42)).toBe('ursa:cid42');
  });

  it('uses cid fallback for whitespace characters', () => {
    // Space (U+0020)
    expect(symbolId('ursa', ' ', 32)).toBe('ursa:cid32');
    // Tab (U+0009)
    expect(symbolId('ursa', '\t', 9)).toBe('ursa:cid9');
  });

  it('throws error when charCode is missing for fallback cases', () => {
    expect(() => symbolId('ursa', '')).toThrow();
    expect(() => symbolId('ursa', PUA_F024)).toThrow();
    expect(() => symbolId('ursa', ' ')).toThrow();
  });

  it('uses normal format for printable characters even if charCode is provided', () => {
    expect(symbolId('ursa', 'K', 75)).toBe('ursa:K');
  });
});
