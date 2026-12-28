// Chart screen: header with progress, «Схема» / «Ключ» tabs, toolbar, canvas,
// the selected-colour panel and the chart menu (export / import, Pattern
// Keeper, edit key, delete). Navigation goes through props (Ruling 6).
import { useEffect, useMemo, useRef, useState } from 'react';
import { parseInWorker } from '../../core/pdf/parseInWorker';
import { alignPk, pkToProgress, readPkProgress } from '../../core/pkImport';
import { canUndo, countBySymbol, type Progress } from '../../core/progress';
import { exportProgress, importProgress, progressFileName } from '../../core/progressFile';
import { reconcile } from '../../core/reconcile';
import { deleteChart, getChart, getPdf, loadProgress, type StoredChart, updateChart } from '../../core/storage';
import type { Chart } from '../../core/types';
import { BottomPanel } from '../chart/BottomPanel';
import { ChartCanvas, type StrokePhase } from '../chart/ChartCanvas';
import { KeyTable } from '../chart/KeyTable';
import { type KeyFilter, formatCount, formatPercent, keyRows, stitchTotals } from '../chart/keyRows';
import { buildPageLayout } from '../chart/pageLayout';
import { type RenderState, symbolColors } from '../chart/renderer';
import type { Cell, Viewport } from '../chart/viewport';
import { CHART_MISSING } from '../messages';
import { useChartSession } from '../useChartSession';
import './chartScreen.css';

export type ChartTab = 'scheme' | 'key';

export interface ChartScreenProps {
  chartId: string;
  tab: ChartTab;
  onTabChange(tab: ChartTab): void;
  onEditKey(): void;
  /** The chart was deleted (go back to the list). */
  onDeleted(): void;
  /** «‹» in the header: back to the chart list (standalone iOS has no browser back). */
  onBack(): void;
}

type Loaded = { stored: StoredChart; progress: Progress } | 'missing' | 'failed' | null;

export const ChartScreen = (props: ChartScreenProps) => {
  const { chartId } = props;
  const [loaded, setLoaded] = useState<Loaded>(null);

  useEffect(() => {
    let live = true;
    setLoaded(null);
    (async () => {
      const stored = await getChart(chartId);
      if (!stored) return 'missing' as const;
      const { width, height } = stored.chart;
      return { stored, progress: await loadProgress(chartId, width * height) };
    })().then(
      (r) => live && setLoaded(r),
      () => live && setLoaded('failed'),
    );
    return () => {
      live = false;
    };
  }, [chartId]);

  if (loaded === null) return <p className="screen-msg">Загрузка…</p>;
  if (loaded === 'missing') return <BackMessage text={CHART_MISSING} onBack={props.onBack} />;
  if (loaded === 'failed') return <BackMessage text="Не удалось открыть схему." onBack={props.onBack} />;
  return <ChartView key={chartId} {...props} stored={loaded.stored} initialProgress={loaded.progress} />;
}

const BackMessage = ({ text, onBack }: { text: string; onBack(): void }) => (
  <div className="screen-msg">
    <p>{text}</p>
    <button type="button" className="btn" onClick={onBack}>
      К списку схем
    </button>
  </div>
);

type Notice = { kind: 'info' | 'error'; text: string };
type Dialog =
  | {
      kind: 'import';
      source: 'file' | 'pk';
      stitched: Uint8Array;
      markedAt: Uint32Array;
      found: number;
      /** Chart title stored in an own progress file (not for Pattern Keeper). */
      title?: string;
    }
  | { kind: 'delete' };

const countOnes = (a: Uint8Array): number => {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (a[i]) n++;
  return n;
};

const download = (blob: Blob, name: string): void => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
};

/**
 * iOS standalone PWAs ignore <a download>; there the share sheet is the way to
 * save a file. AbortError means the user closed the sheet: nothing to report.
 */
const saveFile = async (blob: Blob, name: string): Promise<void> => {
  const file = new File([blob], name, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) throw e;
    }
    return;
  }
  download(blob, name);
};

const ChartView = ({
  chartId,
  tab,
  onTabChange,
  onEditKey,
  onDeleted,
  onBack,
  stored,
  initialProgress,
}: ChartScreenProps & { stored: StoredChart; initialProgress: Progress }) => {
  const [chart, setChart] = useState<Chart>(stored.chart);
  const session = useChartSession(chartId, chart, initialProgress);
  const { mode, selected, highlight, progress, stroke } = session.state;

  const colors = useMemo(() => symbolColors(chart), [chart]);
  const issues = useMemo(() => reconcile(chart), [chart]);
  const counts = useMemo(() => countBySymbol(progress, chart.cells), [progress, chart]);
  const rows = useMemo(() => keyRows(chart, counts, issues), [chart, counts, issues]);
  // Both from countBySymbol, so stitched empty cells (possible after an import) are not counted.
  const { done, total } = useMemo(() => stitchTotals(counts), [counts]);

  const [viewport, setViewport] = useState<Viewport>({ scale: 1, x: 0, y: 0 });
  const [pageView, setPageView] = useState(false);
  const [loadingPages, setLoadingPages] = useState(false);
  const [loadingGlyphs, setLoadingGlyphs] = useState(false);
  const [filter, setFilter] = useState<KeyFilter>('all');
  const [menuOpen, setMenuOpen] = useState(false);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const pkInput = useRef<HTMLInputElement>(null);
  const backfillAbort = useRef<AbortController | null>(null);
  const backfillPromise = useRef<Promise<Chart | null> | null>(null);
  const chartRef = useRef(chart);
  chartRef.current = chart;

  const backfillFromPdf = (): Promise<Chart | null> => {
    if (backfillPromise.current) return backfillPromise.current;
    const ac = new AbortController();
    backfillAbort.current = ac;
    const run = (async (): Promise<Chart | null> => {
      try {
        const pdf = await getPdf(chartId);
        if (ac.signal.aborted || !pdf || typeof pdf.arrayBuffer !== 'function') return null;
        const parsed = await parseInWorker(await pdf.arrayBuffer(), undefined, ac.signal);
        if (ac.signal.aborted || parsed.kind !== 'chart') return null;
        const cur = chartRef.current;
        const pages = cur.pages ?? parsed.chart.pages;
        const glyphPaths = cur.glyphPaths ?? parsed.chart.glyphPaths;
        if (pages === cur.pages && glyphPaths === cur.glyphPaths) return cur;
        const next: Chart = {
          ...cur,
          ...(pages ? { pages } : {}),
          ...(glyphPaths ? { glyphPaths } : {}),
        };
        await updateChart({ ...stored, chart: next }).catch(() => {});
        if (ac.signal.aborted) return null;
        setChart(next);
        return next;
      } catch {
        return null;
      } finally {
        if (backfillAbort.current === ac) {
          backfillPromise.current = null;
          backfillAbort.current = null;
        }
      }
    })();
    backfillPromise.current = run;
    return run;
  };

  // Automatically extract original PDF glyph paths (and pages) once for older stored charts.
  useEffect(() => {
    if (!chartRef.current.glyphPaths) {
      setLoadingGlyphs(true);
      void backfillFromPdf().finally(() => setLoadingGlyphs(false));
    }
    return () => {
      backfillAbort.current?.abort();
      backfillAbort.current = null;
      backfillPromise.current = null;
    };
  }, [chartId]);

  const pageLayout = useMemo(
    () => (pageView && chart.pages && chart.pages.length > 0 ? buildPageLayout(chart) : null),
    [pageView, chart],
  );

  const togglePageView = async () => {
    if (pageView) {
      setPageView(false);
      return;
    }
    if (chart.pages && chart.pages.length > 0) {
      setPageView(true);
      return;
    }
    setLoadingPages(true);
    try {
      const updated = await backfillFromPdf();
      if (updated?.pages && updated.pages.length > 0) {
        setPageView(true);
      } else if (!backfillAbort.current?.signal.aborted) {
        setNotice({ kind: 'error', text: 'Не удалось определить границы листов' });
      }
    } finally {
      setLoadingPages(false);
    }
  };

  const pending = stroke && stroke.value !== null ? { value: stroke.value, cells: stroke.cells } : undefined;
  const renderState: RenderState = { chart, colors, progress, viewport, selected, highlight, pending, pageLayout };
  const highlightRow = highlight === null ? undefined : rows.find((r) => r.index === highlight);

  const onTap = (cell: Cell | null) => (cell ? session.tap(cell.col, cell.row) : session.clearSelection());
  const onStroke = (phase: StrokePhase, cell?: Cell) => {
    if (phase === 'end') session.strokeEnd();
    else if (cell && phase === 'start') session.strokeStart(cell.col, cell.row);
    else if (cell) session.strokeMove(cell.col, cell.row);
  };

  useEffect(() => {
    if (!menuOpen && !dialog) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setMenuOpen(false);
      if (!busy) setDialog(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menuOpen, dialog, busy]);

  const pick = (input: HTMLInputElement | null) => {
    setMenuOpen(false);
    if (!input) return;
    input.value = '';
    input.click();
  };

  const onOwnFile = async (file: File | undefined) => {
    if (!file) return;
    const r = await importProgress(file, chart);
    if ('error' in r) setNotice({ kind: 'error', text: r.error });
    else setDialog({ kind: 'import', source: 'file', ...r, found: countOnes(r.stitched) });
  };

  const onPkFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      const pk = readPkProgress(new Uint8Array(await file.arrayBuffer()));
      if ('error' in pk) return setNotice({ kind: 'error', text: pk.error });
      const a = alignPk(pk, chart);
      if ('error' in a) return setNotice({ kind: 'error', text: a.error });
      const r = pkToProgress(pk, chart, a);
      setDialog({ kind: 'import', source: 'pk', ...r, found: countOnes(r.stitched) });
    } catch {
      setNotice({ kind: 'error', text: 'Не удалось прочитать файл' });
    } finally {
      setBusy(false);
    }
  };

  const confirmImport = (d: Extract<Dialog, { kind: 'import' }>) => {
    session.replace(d.stitched, d.markedAt);
    setDialog(null);
    setNotice({
      kind: 'info',
      text: `${d.source === 'pk' ? 'Прогресс перенесён' : 'Прогресс загружен'}: вышито ${formatCount(d.found)}.`,
    });
  };

  const confirmDelete = async () => {
    setBusy(true);
    try {
      // Nothing may be pending once the record is gone, or a later save would
      // recreate it. The dialog blocks marking until onDeleted.
      await session.flush();
      await deleteChart(chartId);
    } catch {
      setBusy(false);
      setDialog(null);
      setNotice({ kind: 'error', text: 'Не удалось удалить схему' });
      return;
    }
    session.stopSaving();
    onDeleted();
  };

  const menu: { label: string; run(): void; danger?: boolean }[] = [
    {
      label: 'Сохранить прогресс в файл',
      run: () => {
        setMenuOpen(false);
        saveFile(exportProgress(chart, progress), progressFileName(chart, new Date())).catch(() =>
          setNotice({ kind: 'error', text: 'Не удалось сохранить файл' }),
        );
      },
    },
    { label: 'Загрузить прогресс из файла', run: () => pick(fileInput.current) },
    { label: 'Перенести прогресс из Pattern Keeper', run: () => pick(pkInput.current) },
    {
      label: 'Править ключ',
      run: () => {
        setMenuOpen(false);
        onEditKey();
      },
    },
    {
      label: 'Удалить схему',
      danger: true,
      run: () => {
        setMenuOpen(false);
        setDialog({ kind: 'delete' });
      },
    },
  ];

  return (
    <div className="cs">
      <header className="cs__head">
        <button type="button" className="btn btn--icon cs__back" aria-label="К списку схем" onClick={onBack}>
          ‹
        </button>
        <div className="cs__titles">
          <h1 className="cs__title">{chart.title}</h1>
          <p className="cs__progress">
            вышито {formatCount(done)} из {formatCount(total)} ({formatPercent(done, total)} %)
          </p>
        </div>
        <button
          type="button"
          className="btn btn--icon"
          aria-label="Меню схемы"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen(true)}
        >
          ⋯
        </button>
      </header>

      <div className="cs__tabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'scheme'} onClick={() => onTabChange('scheme')}>
          Схема
        </button>
        <button type="button" role="tab" aria-selected={tab === 'key'} onClick={() => onTabChange('key')}>
          Ключ
        </button>
      </div>

      {session.saveFailed && (
        <div className="banner banner--error" role="status">
          Не удалось сохранить прогресс, пробую снова…
        </div>
      )}
      {notice && (
        <div className={`banner banner--${notice.kind}`} role="status">
          <span>{notice.text}</span>
          <button type="button" className="btn btn--icon" aria-label="Закрыть" onClick={() => setNotice(null)}>
            ×
          </button>
        </div>
      )}
      {busy && !dialog && (
        <div className="banner banner--info" role="status">
          Читаю файл…
        </div>
      )}
      {loadingPages && (
        <div className="banner banner--info" role="status">
          Определяю границы листов…
        </div>
      )}
      {!loadingPages && loadingGlyphs && (
        <div className="banner banner--info" role="status">
          Загружаю символы схемы…
        </div>
      )}

      {/* The scheme stays mounted on the key tab so zoom and position survive. */}
      <section className="cs__scheme" hidden={tab !== 'scheme'}>
        <div className="toolbar">
          <div className="segmented" role="group" aria-label="Режим">
            <button type="button" aria-pressed={mode === 'view'} onClick={() => session.setMode('view')}>
              Смотреть
            </button>
            <button
              type="button"
              aria-pressed={mode === 'mark'}
              disabled={highlight === null}
              title={highlight === null ? 'Сначала выберите цвет' : undefined}
              onClick={() => session.setMode('mark')}
            >
              Отмечать
            </button>
          </div>
          <div className="toolbar__right">
            <button
              type="button"
              className="btn btn--toggle"
              aria-pressed={pageView}
              disabled={loadingPages}
              onClick={() => void togglePageView()}
            >
              Листы
            </button>
            <button type="button" className="btn" disabled={!canUndo(progress)} onClick={session.undo}>
              Отменить
            </button>
          </div>
        </div>
        <div className="cs__canvas">
          <ChartCanvas state={renderState} mode={mode} onViewport={setViewport} onTap={onTap} onStroke={onStroke} />
        </div>
        {highlightRow && (
          <BottomPanel
            row={highlightRow}
            glyphPath={chart.glyphPaths?.[highlightRow.symbol]}
            onReset={session.clearSelection}
          />
        )}
      </section>

      {tab === 'key' && (
        <section className="cs__key">
          <KeyTable
            rows={rows}
            glyphPaths={chart.glyphPaths}
            filter={filter}
            onFilter={setFilter}
            onEditKey={onEditKey}
            onPick={(index) => {
              session.focusSymbol(index);
              onTabChange('scheme');
            }}
          />
        </section>
      )}

      <input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={(e) => void onOwnFile(e.target.files?.[0])} />
      <input ref={pkInput} type="file" hidden onChange={(e) => void onPkFile(e.target.files?.[0])} />

      {menuOpen && (
        <div className="overlay" onClick={() => setMenuOpen(false)}>
          <div className="sheet" role="menu" aria-label="Меню схемы" onClick={(e) => e.stopPropagation()}>
            {menu.map((m) => (
              <button
                key={m.label}
                type="button"
                role="menuitem"
                className={`sheet__item${m.danger ? ' sheet__item--danger' : ''}`}
                onClick={m.run}
              >
                {m.label}
              </button>
            ))}
            <button type="button" className="sheet__item sheet__item--cancel" onClick={() => setMenuOpen(false)}>
              Закрыть
            </button>
          </div>
        </div>
      )}

      {dialog && (
        <div className="overlay" onClick={() => !busy && setDialog(null)}>
          <div className="dialog" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            {dialog.kind === 'import' ? (
              <>
                {dialog.title !== undefined && <p>Файл от схемы «{dialog.title}»</p>}
                {dialog.title !== undefined && dialog.title !== chart.title && (
                  <p className="dialog__warning">Название не совпадает с этой схемой. Проверьте, что это нужный файл.</p>
                )}
                <p>
                  {dialog.source === 'pk' ? 'Найдено' : 'В файле'} {formatCount(dialog.found)} вышитых клеток. Текущие
                  отметки ({formatCount(done)}) будут заменены.
                </p>
                <div className="dialog__actions">
                  <button type="button" className="btn" onClick={() => setDialog(null)}>
                    Отмена
                  </button>
                  <button type="button" className="btn btn--primary" onClick={() => confirmImport(dialog)}>
                    {dialog.source === 'pk' ? 'Перенести' : 'Загрузить'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>
                  Удалить схему «{chart.title}»? Отметки тоже удалятся. Сохранить их можно через «Сохранить прогресс в
                  файл».
                </p>
                <div className="dialog__actions">
                  <button type="button" className="btn" disabled={busy} onClick={() => setDialog(null)}>
                    Отмена
                  </button>
                  <button type="button" className="btn btn--danger" disabled={busy} onClick={() => void confirmDelete()}>
                    Удалить
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
