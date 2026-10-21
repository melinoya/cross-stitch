// «Мои схемы»: stored charts newest first with size and stitched percent,
// «Загрузить PDF», delete with an in-page confirmation, and the export hint
// when persistent storage was refused or is unavailable, and the CC BY 4.0
// credit for the thread colours.
import { useEffect, useState } from 'react';
import { countBySymbol } from '../../core/progress';
import { deleteChart, listCharts, loadProgress, type StoredChart } from '../../core/storage';
import { formatPercent, stitchTotals } from '../chart/keyRows';
import type { Persistence } from '../persist';
import './chartScreen.css';
import './chartList.css';

export interface ChartListProps {
  persistence: Persistence | null;
  /** A one-off message from navigation (e.g. the opened chart no longer exists). */
  notice: string | null;
  onDismissNotice(): void;
  onOpen(id: string): void;
  onUpload(): void;
}

interface Item {
  id: string;
  title: string;
  width: number;
  height: number;
  createdAt: number;
  percent: string;
}

type Loaded = readonly Item[] | 'failed' | null;

export const DENIED_TEXT =
  'Телефон может удалить данные приложения при нехватке места. Сохраняйте прогресс в файл время от времени.';

async function toItem(s: StoredChart): Promise<Item> {
  const { title, width, height, cells } = s.chart;
  const { done, total } = stitchTotals(countBySymbol(await loadProgress(s.id, width * height), cells));
  return { id: s.id, title, width, height, createdAt: s.createdAt, percent: formatPercent(done, total) };
}

async function loadItems(): Promise<Item[]> {
  const items = await Promise.all((await listCharts()).map(toItem));
  return items.sort((a, b) => b.createdAt - a.createdAt);
}

export function ChartList({ persistence, notice, onDismissNotice, onOpen, onUpload }: ChartListProps) {
  const [loaded, setLoaded] = useState<Loaded>(null);
  const [reloads, setReloads] = useState(0);
  const [confirm, setConfirm] = useState<Item | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    loadItems().then(
      (items) => live && setLoaded(items),
      () => live && setLoaded('failed'),
    );
    return () => {
      live = false;
    };
  }, [reloads]);

  const remove = async (item: Item) => {
    setBusy(true);
    try {
      await deleteChart(item.id);
      setConfirm(null);
      setError(null);
      setReloads((n) => n + 1);
    } catch {
      setConfirm(null);
      setError('Не удалось удалить схему.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="cl">
      <header className="cl__head">
        <h1 className="cl__title">Крестик</h1>
        <button type="button" className="btn btn--primary" onClick={onUpload}>
          Загрузить PDF
        </button>
      </header>
      {(persistence === 'denied' || persistence === 'unsupported') && (
        <div className="banner banner--warn cl__banner" role="note">
          <span>
            {DENIED_TEXT}
            <br />
            Сохранить прогресс в файл можно в меню схемы (⋯).
          </span>
        </div>
      )}
      {notice && (
        <div className="banner banner--info" role="status">
          <span>{notice}</span>
          <button type="button" className="btn btn--icon" aria-label="Закрыть" onClick={onDismissNotice}>
            ×
          </button>
        </div>
      )}
      {error && (
        <div className="banner banner--error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn btn--icon" aria-label="Закрыть" onClick={() => setError(null)}>
            ×
          </button>
        </div>
      )}
      <div className="cl__body">
        {loaded === null && <p className="screen-msg">Загрузка…</p>}
        {loaded === 'failed' && <p className="screen-msg">Не удалось прочитать список схем.</p>}
        {Array.isArray(loaded) && loaded.length === 0 && (
          <p className="cl__empty">
            Схем пока нет. Нажмите «Загрузить PDF» и выберите схему из MacStitch или WinStitch.
          </p>
        )}
        {Array.isArray(loaded) && loaded.length > 0 && (
          <ul className="cl__list">
            {loaded.map((item) => (
              <li key={item.id} className="cl__item">
                <button type="button" className="cl__open" onClick={() => onOpen(item.id)}>
                  <span className="cl__name">{item.title || 'Без названия'}</span>
                  <span className="cl__meta">
                    {item.width}×{item.height} · вышито {item.percent} %
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn--ghost cl__delete"
                  aria-label={`Удалить схему ${item.title}`}
                  onClick={() => setConfirm(item)}
                >
                  Удалить
                </button>
              </li>
            ))}
          </ul>
        )}
        <footer className="cl__credit">
          Цвета ниток:{' '}
          <a href="https://github.com/makebead/craft-color-codes" target="_blank" rel="noopener noreferrer">
            craft-color-codes
          </a>{' '}
          (MakeBead),{' '}
          <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">
            CC BY 4.0
          </a>
        </footer>
      </div>
      {confirm && (
        <div className="overlay" onClick={() => !busy && setConfirm(null)}>
          <div className="dialog" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
            <p>
              Удалить схему «{confirm.title}»? Отметки тоже удалятся. Сохранить их можно через «Сохранить прогресс в
              файл» в меню схемы.
            </p>
            <div className="dialog__actions">
              <button type="button" className="btn" disabled={busy} onClick={() => setConfirm(null)}>
                Отмена
              </button>
              <button type="button" className="btn btn--danger" disabled={busy} onClick={() => void remove(confirm)}>
                Удалить
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
