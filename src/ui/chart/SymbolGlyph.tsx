// A chart symbol in the DOM, drawn like the canvas does (renderer.ts):
// original PDF vector outline when extracted, otherwise text fallback
// (courier in monospace, ursa in bold serif, CID numbers in a frame).
import type { SymbolId } from '../../core/types';
import { type GlyphFont, MONO, SANS, SERIF, symbolLabel } from './renderer';

const FAMILY: Record<GlyphFont, string> = { courier: MONO, ursa: SERIF, 'cid-courier': SANS, 'cid-ursa': SANS };
const TITLE: Record<GlyphFont, string> = {
  courier: 'Courier',
  ursa: 'Ursa',
  'cid-courier': 'Courier, знак без буквы',
  'cid-ursa': 'Ursa, знак без буквы',
};

export const SymbolGlyph = ({ id, path }: { id: SymbolId; path?: string }) => {
  const { font, text } = symbolLabel(id);
  const title = `${text} (${TITLE[font]})`;
  if (path) {
    return (
      <span className="glyph" title={title}>
        <svg className="glyph__svg" viewBox="0 0 100 100" aria-hidden="true">
          <path d={path} fill="currentColor" />
        </svg>
      </span>
    );
  }
  const small = font.startsWith('cid') && text.length > 2 ? ' glyph--small' : '';
  return (
    <span className={`glyph glyph--${font}${small}`} style={{ fontFamily: FAMILY[font] }} title={title}>
      {text}
    </span>
  );
};
