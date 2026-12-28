// Panel under the chart for the highlighted colour.
import type { KeyRow } from './keyRows';
import { formatCount } from './keyRows';
import { Swatch } from './KeyTable';
import { SymbolGlyph } from './SymbolGlyph';

export const BottomPanel = ({
  row,
  glyphPath,
  onReset,
}: {
  row: KeyRow;
  glyphPath?: string;
  onReset(): void;
}) => (
  <section className="panel" aria-label="Выбранный цвет">
    <SymbolGlyph id={row.symbol} path={glyphPath} />
    <Swatch color={row.color} />
    <div className="panel__text">
      <div className="panel__title">
        {row.code === null ? 'Нет в ключе' : `DMC ${row.code}`}
        {row.name && <span className="panel__name"> {row.name}</span>}
      </div>
      <div className="panel__count">
        вышито {formatCount(row.done)} из {formatCount(row.total)}
      </div>
    </div>
    <button type="button" className="btn" onClick={onReset}>
      Сбросить
    </button>
  </section>
);
