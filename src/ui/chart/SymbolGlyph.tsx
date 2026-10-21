// A chart symbol in the DOM, drawn like the canvas does (renderer.ts):
// courier in monospace, ursa in bold serif, CID numbers in a circle (courier)
// or a rounded square (ursa).
import type { SymbolId } from '../../core/types';
import { type GlyphFont, MONO, SANS, SERIF, symbolLabel } from './renderer';

const FAMILY: Record<GlyphFont, string> = { courier: MONO, ursa: SERIF, 'cid-courier': SANS, 'cid-ursa': SANS };
const TITLE: Record<GlyphFont, string> = {
  courier: 'Courier',
  ursa: 'Ursa',
  'cid-courier': 'Courier, знак без буквы',
  'cid-ursa': 'Ursa, знак без буквы',
};

export function SymbolGlyph({ id }: { id: SymbolId }) {
  const { font, text } = symbolLabel(id);
  const small = font.startsWith('cid') && text.length > 2 ? ' glyph--small' : '';
  return (
    <span className={`glyph glyph--${font}${small}`} style={{ fontFamily: FAMILY[font] }} title={`${text} (${TITLE[font]})`}>
      {text}
    </span>
  );
}
