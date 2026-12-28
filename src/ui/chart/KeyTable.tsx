// «Ключ» tab: the key with per-colour progress and three filters. A tap on a
// row that is on the chart opens «Схема» with that colour highlighted.
import type { SymbolId } from '../../core/types';
import { type KeyFilter, type KeyRow, filterRows, formatCount } from './keyRows';
import { SymbolGlyph } from './SymbolGlyph';

const FILTERS: { id: KeyFilter; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'on-chart', label: 'Есть на схеме' },
  { id: 'disputed', label: 'Спорные' },
];

export interface KeyTableProps {
  rows: KeyRow[];
  glyphPaths?: Record<SymbolId, string>;
  filter: KeyFilter;
  onFilter(f: KeyFilter): void;
  /** Symbol index of the picked row. */
  onPick(index: number): void;
  onEditKey(): void;
}

export const KeyTable = ({ rows, glyphPaths, filter, onFilter, onPick, onEditKey }: KeyTableProps) => {
  const shown = filterRows(rows, filter);
  return (
    <div className="key">
      <div className="key__bar">
        <div className="chips" role="group" aria-label="Фильтр">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              className="chip"
              aria-pressed={filter === f.id}
              onClick={() => onFilter(f.id)}
            >
              {f.label} <span className="chip__count">{filterRows(rows, f.id).length}</span>
            </button>
          ))}
        </div>
        <button type="button" className="btn btn--ghost" onClick={onEditKey}>
          Править ключ
        </button>
      </div>
      <div className="key__head" aria-hidden="true">
        <span>Символ</span>
        <span />
        <span>DMC</span>
        <span>Название</span>
        <span className="key__num">Вышито</span>
      </div>
      {shown.length === 0 ? (
        <p className="key__empty">{filter === 'disputed' ? 'Спорных цветов нет.' : 'Пусто.'}</p>
      ) : (
        <ul className="key__list">
          {shown.map((r, k) => (
            <li key={`${r.symbol}-${k}`}>
              <button
                type="button"
                className={`key__row${r.disputed ? ' key__row--disputed' : ''}`}
                disabled={r.index === null}
                onClick={() => r.index !== null && onPick(r.index)}
              >
                <SymbolGlyph id={r.symbol} path={glyphPaths?.[r.symbol]} />
                <Swatch color={r.color} />
                <span className="key__code">{r.code ?? '-'}</span>
                <span className="key__name">
                  {r.code === null ? 'Нет в ключе' : r.name}
                  {r.index === null && <span className="key__note"> · нет на схеме</span>}
                </span>
                <span className="key__num">
                  {r.repeat ? '-' : `${formatCount(r.done)} / ${formatCount(r.total)}`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export const Swatch = ({ color }: { color: string | null }) =>
  color ? (
    <span className="swatch" style={{ background: color }} />
  ) : (
    <span className="swatch swatch--unknown" title="Цвет неизвестен">
      ?
    </span>
  );
