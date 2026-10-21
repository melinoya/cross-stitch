// «Ключ схемы» in edit mode. Shows a summary of the parse, the reconcile
// issues on top (each with a way to fix it) and the whole key below. Issues
// are warnings: «Готово» is always available, the author decides.
//
// mode 'new': the chart from Upload, not stored yet; onDone gets the edited chart.
// mode 'existing': loads the stored chart, saves the edited key with updateChart.
import { useEffect, useMemo, useState } from 'react';
import { dmcColor, dmcName } from '../../core/dmc';
import { type KeyIssue, reconcile } from '../../core/reconcile';
import { getChart, type StoredChart, updateChart } from '../../core/storage';
import type { Chart, KeyEntry, ParseReport, SymbolId } from '../../core/types';
import { displayName, formatCount } from '../chart/keyRows';
import { Swatch } from '../chart/KeyTable';
import { SymbolGlyph } from '../chart/SymbolGlyph';
import { applyKeyFix, type KeyFix, renameEntry, sameCode } from '../keyEdit';
import './chartScreen.css';
import './keyEdit.css';

export type KeyEditProps =
  | {
      mode: 'new';
      chart: Chart;
      report: ParseReport;
      /** Stores the chart; a rejection is shown as a save error. */
      onDone(chart: Chart): void | Promise<void>;
      onCancel(): void;
    }
  | { mode: 'existing'; chartId: string; onDone(): void; onCancel(): void };

export function KeyEdit(props: KeyEditProps) {
  if (props.mode === 'new') {
    return (
      <KeyEditor
        initial={props.chart}
        report={props.report}
        onSave={async (chart) => props.onDone(chart)}
        onCancel={props.onCancel}
      />
    );
  }
  return <ExistingKeyEdit chartId={props.chartId} onDone={props.onDone} onCancel={props.onCancel} />;
}

function ExistingKeyEdit({ chartId, onDone, onCancel }: { chartId: string; onDone(): void; onCancel(): void }) {
  const [stored, setStored] = useState<StoredChart | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    setStored(undefined);
    getChart(chartId).then(
      (s) => live && setStored(s ?? null),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [chartId]);

  if (failed) return <Message text="Не удалось открыть схему." onBack={onCancel} />;
  if (stored === undefined) return <p className="screen-msg">Загрузка…</p>;
  if (stored === null) return <Message text="Схема не найдена. Возможно, её удалили." onBack={onCancel} />;
  return (
    <KeyEditor
      initial={stored.chart}
      report={null}
      onSave={async (chart) => {
        await updateChart({ ...stored, chart });
        onDone();
      }}
      onCancel={onCancel}
    />
  );
}

function Message({ text, onBack }: { text: string; onBack(): void }) {
  return (
    <div className="screen-msg">
      <p>{text}</p>
      <button type="button" className="btn" onClick={onBack}>
        Назад
      </button>
    </div>
  );
}

interface KeyEditorProps {
  initial: Chart;
  report: ParseReport | null;
  onSave(chart: Chart): Promise<void>;
  onCancel(): void;
}

function KeyEditor({ initial, report, onSave, onCancel }: KeyEditorProps) {
  const [chart, setChart] = useState(initial);
  /** Which editor is open: `issue:<n>` or `row:<n>`. */
  const [open, setOpen] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);

  const issues = useMemo(() => reconcile(chart), [chart]);
  const cellCounts = useMemo(() => countCells(chart), [chart]);
  const disputed = useMemo(() => new Set(issues.filter(needsAction).map(issueSymbol)), [issues]);
  const options = useMemo(() => uniqueByCode(chart.key), [chart.key]);
  const actionable = issues.filter(needsAction).length;

  const apply = (symbol: SymbolId, fix: Required<KeyFix>) => {
    const entries = chart.key.filter((e) => e.symbol === symbol);
    const name = fix.name.trim();
    setChart(
      entries.length === 1 && sameCode(entries[0].code, fix.code)
        ? renameEntry(chart, symbol, name || dmcName(fix.code) || fix.code.trim())
        : applyKeyFix(chart, symbol, { code: fix.code, ...(name ? { name } : {}) }),
    );
    setOpen(null);
  };

  const done = async () => {
    setSaving(true);
    setSaveError(false);
    try {
      await onSave(chart);
    } catch {
      setSaveError(true);
      setSaving(false);
    }
  };

  const editor = (id: string, symbol: SymbolId, entry: KeyEntry | null) =>
    open === id ? (
      <EntryEditor
        initialCode={entry?.code ?? ''}
        initialName={entry ? displayName(entry) : ''}
        options={options}
        onApply={(fix) => apply(symbol, fix)}
        onCancel={() => setOpen(null)}
      />
    ) : null;

  return (
    <main className="ke">
      <header className="ke__head">
        <button type="button" className="btn btn--ghost" onClick={onCancel} disabled={saving}>
          Отмена
        </button>
        <h1 className="ke__title">Ключ схемы</h1>
        <button type="button" className="btn btn--primary" onClick={() => void done()} disabled={saving}>
          {saving ? 'Сохраняю…' : 'Готово'}
        </button>
      </header>
      {saveError && (
        <p className="banner banner--error" role="alert">
          <span>Не удалось сохранить схему. Попробуйте ещё раз.</span>
        </p>
      )}
      <div className="ke__body">
        <section className="ke__summary">
          <h2 className="ke__name">{chart.title || 'Без названия'}</h2>
          <p>
            Размер: {chart.width} × {chart.height} крестиков
          </p>
          <p>
            Цветов в ключе: {chart.key.length}, символов на схеме: {chart.symbols.length - 1}
          </p>
          {report && <p>Найдено копий схемы в файле: {report.copiesFound}</p>}
          {report && report.offLatticeGlyphs > 0 && (
            <p className="ke__warn">
              Найдено {formatCount(report.offLatticeGlyphs)} элементов, которые пока не поддерживаются (бэкстич, половинки
              клеток), они не показаны
            </p>
          )}
        </section>

        <section>
          <h2 className="ke__h">
            {actionable > 0 ? `Проверьте ключ: ${actionable}` : 'Ключ совпадает со схемой'}
          </h2>
          {issues.length > 0 && (
            <ul className="ke__list">
              {issues.map((issue, n) => {
                const symbol = issueSymbol(issue);
                const entry = 'entry' in issue ? issue.entry : (chart.key.find((e) => e.symbol === symbol) ?? null);
                const id = `issue:${n}`;
                return (
                  <li key={`${issue.kind}:${symbol}:${n}`} className={`ke__issue${needsAction(issue) ? '' : ' ke__issue--info'}`}>
                    <div className="ke__row">
                      <SymbolGlyph id={symbol} />
                      <Swatch color={entry ? dmcColor(entry.code) : null} />
                      <p className="ke__text">{issueText(issue, cellCounts.get(symbol) ?? 0)}</p>
                      {needsAction(issue) && open !== id && (
                        <button type="button" className="btn" onClick={() => setOpen(id)}>
                          Исправить
                        </button>
                      )}
                    </div>
                    {editor(id, symbol, issue.kind === 'duplicate-symbol' ? null : entry)}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section>
          <h2 className="ke__h">Весь ключ</h2>
          <ul className="ke__list">
            {chart.key.map((entry, n) => {
              const id = `row:${n}`;
              const onChart = (cellCounts.get(entry.symbol) ?? 0) > 0;
              return (
                <li key={`${entry.symbol}:${n}`} className={`ke__entry${disputed.has(entry.symbol) ? ' ke__entry--disputed' : ''}`}>
                  <div className="ke__row">
                    <SymbolGlyph id={entry.symbol} />
                    <Swatch color={dmcColor(entry.code)} />
                    <p className="ke__text">
                      <span className="ke__code">{entry.code}</span> {displayName(entry)}
                      {!onChart && <span className="key__note"> · нет на схеме</span>}
                    </p>
                    {open !== id && (
                      <button type="button" className="btn btn--ghost" onClick={() => setOpen(id)}>
                        Править
                      </button>
                    )}
                  </div>
                  {editor(id, entry.symbol, entry)}
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </main>
  );
}

interface EntryEditorProps {
  initialCode: string;
  initialName: string;
  /** Key entries to pick a colour from, one per code. */
  options: KeyEntry[];
  onApply(fix: Required<KeyFix>): void;
  onCancel(): void;
}

function EntryEditor({ initialCode, initialName, options, onApply, onCancel }: EntryEditorProps) {
  const [code, setCode] = useState(initialCode);
  const [name, setName] = useState(initialName);
  // A name the author typed (or took from the key) survives a code change;
  // otherwise the name follows the code (empty = DMC name).
  const [nameTouched, setNameTouched] = useState(false);
  const color = dmcColor(code.trim());
  const fullName = dmcName(code.trim());

  return (
    <form
      className="ke__editor"
      onSubmit={(e) => {
        e.preventDefault();
        if (color) onApply({ code: code.trim(), name });
      }}
    >
      {options.length > 0 && (
        <label className="ke__field">
          <span>Цвет из ключа</span>
          <select
            value=""
            onChange={(e) => {
              const picked = options.find((o) => o.code === e.target.value);
              if (!picked) return;
              setCode(picked.code);
              setName(displayName(picked));
              setNameTouched(true);
            }}
          >
            <option value="">Выбрать…</option>
            {options.map((o) => (
              <option key={o.code} value={o.code}>
                {o.code} - {displayName(o)}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="ke__field">
        <span>Номер DMC</span>
        <input
          value={code}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            setCode(e.target.value);
            if (!nameTouched) setName('');
          }}
        />
      </label>
      <p className="ke__preview" aria-live="polite">
        {code.trim() === '' ? (
          <span className="ke__muted">Введите номер DMC, например 310</span>
        ) : color ? (
          <>
            <Swatch color={color} /> <span>{fullName}</span>
          </>
        ) : (
          <span className="ke__error">Такого номера DMC нет</span>
        )}
      </p>
      <label className="ke__field">
        <span>Название</span>
        <input
          value={name}
          placeholder={fullName ?? ''}
          onChange={(e) => {
            setName(e.target.value);
            setNameTouched(true);
          }}
        />
      </label>
      <div className="dialog__actions">
        <button type="button" className="btn" onClick={onCancel}>
          Отмена
        </button>
        <button type="submit" className="btn btn--primary" disabled={!color}>
          Применить
        </button>
      </div>
    </form>
  );
}

const issueSymbol = (i: KeyIssue): SymbolId => ('symbol' in i ? i.symbol : i.entry.symbol);

/** 'key-not-on-chart' is information only. */
const needsAction = (i: KeyIssue) => i.kind !== 'key-not-on-chart';

function issueText(issue: KeyIssue, cells: number): string {
  switch (issue.kind) {
    case 'symbol-not-in-key':
      return `Символа нет в ключе, на схеме ${formatCount(issue.cells)} кл. Назначьте ему цвет.`;
    case 'key-not-on-chart':
      return `DMC ${issue.entry.code} есть в ключе, но не встречается на схеме. Исправлять не нужно.`;
    case 'count-mismatch':
      return `DMC ${issue.entry.code}: в ключе ${stitches(issue.entry.stitches ?? 0)}, на схеме ${formatCount(issue.onChart)}. Возможно, символ сопоставлен не с тем цветом.`;
    case 'duplicate-symbol':
      return `Один символ у нескольких цветов: ${issue.entries.map((e) => `DMC ${e.code}`).join(', ')}. Различить их не удалось (на схеме ${formatCount(cells)} кл.), выберите один цвет.`;
    case 'unknown-color':
      return `Номер DMC ${issue.entry.code} не найден в таблице цветов.`;
  }
}

/** «1 крестик», «3 крестика», «5 крестиков». */
function stitches(n: number): string {
  const d = n % 10;
  const dd = n % 100;
  const word = d === 1 && dd !== 11 ? 'крестик' : d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? 'крестика' : 'крестиков';
  return `${formatCount(n)} ${word}`;
}

function countCells(chart: Chart): Map<SymbolId, number> {
  const counts = new Array<number>(chart.symbols.length).fill(0);
  for (const v of chart.cells) counts[v]++;
  return new Map(chart.symbols.map((s, i) => [s, i === 0 ? 0 : counts[i]] as const));
}

function uniqueByCode(key: readonly KeyEntry[]): KeyEntry[] {
  const seen = new Set<string>();
  return key.filter((e) => {
    const k = e.code.trim().toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
