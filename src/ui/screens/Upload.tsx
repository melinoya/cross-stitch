// «Новая схема»: pick a PDF, skip parsing when the same file is already
// stored, parse it in the worker with a per-sheet progress bar, then let the
// author check the key. «Готово» stores the chart and the PDF and opens it.
import { useEffect, useRef, useState } from 'react';
import { parseInWorker } from '../../core/pdf/parseInWorker';
import { findChartByHash, saveChart, sha256 } from '../../core/storage';
import type { Chart, ParseReport } from '../../core/types';
import { KeyEdit } from './KeyEdit';
import './chartScreen.css';
import './keyEdit.css';

export interface UploadProps {
  onOpen(id: string): void;
  onCancel(): void;
}

type Step =
  | { step: 'pick' }
  | { step: 'reading' }
  | { step: 'parsing'; done: number; total: number }
  | { step: 'failed'; message: string }
  | { step: 'edit'; chart: Chart; report: ParseReport; hash: string; bytes: ArrayBuffer };

const IMAGE_ONLY = 'Это схема-картинка (скан или фото). Такие схемы пока не поддерживаются.';
const READ_FAILED = 'Не удалось прочитать файл.';

export function Upload({ onOpen, onCancel }: UploadProps) {
  const [state, setState] = useState<Step>({ step: 'pick' });
  // Bumped on cancel and unmount: a parse that finishes later is ignored.
  const run = useRef(0);
  // Aborts the running parse: «Отмена», unmount and a new file stop its worker.
  const parse = useRef<AbortController | null>(null);
  const stop = () => {
    run.current++;
    parse.current?.abort();
    parse.current = null;
  };
  useEffect(() => stop, []);

  const start = async (file: File) => {
    stop();
    const id = run.current;
    const current = () => run.current === id;
    setState({ step: 'reading' });
    try {
      const bytes = await file.arrayBuffer();
      // Hash first: parseInWorker transfers (detaches) the buffer it gets.
      const hash = await sha256(bytes);
      const existing = await findChartByHash(hash);
      if (!current()) return;
      if (existing) {
        onOpen(existing.id);
        return;
      }
      setState({ step: 'parsing', done: 0, total: 0 });
      const ctrl = new AbortController();
      parse.current = ctrl;
      const result = await parseInWorker(
        bytes.slice(0),
        (done, total) => {
          if (current()) setState({ step: 'parsing', done, total });
        },
        ctrl.signal,
      );
      if (!current()) return;
      if (result.kind === 'chart') setState({ step: 'edit', chart: result.chart, report: result.report, hash, bytes });
      else setState({ step: 'failed', message: result.kind === 'image-only' ? IMAGE_ONLY : result.message });
    } catch {
      if (current()) setState({ step: 'failed', message: READ_FAILED });
    }
  };

  const cancel = () => {
    stop();
    onCancel();
  };

  if (state.step === 'edit') {
    const { hash, bytes, report } = state;
    const save = async (chart: Chart) => {
      // The same file may have been stored meanwhile (another tab).
      const existing = await findChartByHash(hash);
      if (existing) {
        onOpen(existing.id);
        return;
      }
      const id = crypto.randomUUID();
      await saveChart({ id, pdfHash: hash, chart, createdAt: Date.now() }, new Blob([bytes], { type: 'application/pdf' }));
      onOpen(id);
    };
    return <KeyEdit mode="new" chart={state.chart} report={report} onDone={save} onCancel={cancel} />;
  }

  const busy = state.step === 'reading' || state.step === 'parsing';
  return (
    <main className="ke up">
      <header className="ke__head">
        <h1 className="ke__title">Новая схема</h1>
        <button type="button" className="btn btn--ghost" onClick={cancel}>
          Отмена
        </button>
      </header>
      <div className="ke__body">
        <p className="up__hint">
          Выберите PDF схемы из MacStitch или WinStitch. Файл разбирается на этом устройстве и никуда не отправляется.
        </p>
        <label className={`btn btn--primary up__pick${busy ? ' up__pick--disabled' : ''}`}>
          {state.step === 'failed' ? 'Выбрать другой файл' : 'Выбрать PDF'}
          <input
            type="file"
            accept="application/pdf"
            disabled={busy}
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void start(file);
            }}
          />
        </label>
        {state.step === 'reading' && <p className="up__status">Читаю файл…</p>}
        {state.step === 'parsing' && (
          <div className="up__status" role="status">
            <progress className="up__bar" max={state.total || 1} value={state.done} />
            <p>{state.total > 0 ? `Лист ${state.done} из ${state.total}` : 'Открываю файл…'}</p>
          </div>
        )}
        {state.step === 'failed' && (
          <p className="banner banner--error up__error" role="alert">
            <span>{state.message}</span>
          </p>
        )}
      </div>
    </main>
  );
}
