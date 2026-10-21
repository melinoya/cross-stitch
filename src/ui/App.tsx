// TEMPORARY (Task 13): opens ChartScreen for the first stored chart, or lets
// you parse and store a PDF when there is none. Task 15 replaces this App
// with the chart list and the router.
import { useEffect, useState } from 'react';
import { parseInWorker } from '../core/pdf/parseInWorker';
import { listCharts, saveChart, sha256 } from '../core/storage';
import { type ChartTab, ChartScreen } from './screens/ChartScreen';

async function storePdf(data: ArrayBuffer, setStatus: (s: string) => void): Promise<string | null> {
  const hash = await sha256(data);
  const pdf = new Blob([data], { type: 'application/pdf' });
  setStatus('Разбираю схему...');
  // parseInWorker transfers its buffer, so it gets a copy.
  const r = await parseInWorker(data.slice(0), (done, total) => setStatus(`Лист ${done} из ${total}`));
  if (r.kind !== 'chart') {
    setStatus(r.kind === 'error' ? r.message : 'Это схема-картинка (скан или фото). Такие схемы пока не поддерживаются.');
    return null;
  }
  const id = crypto.randomUUID();
  await saveChart({ id, pdfHash: hash, chart: r.chart, createdAt: Date.now() }, pdf);
  setStatus('');
  return id;
}

async function sampleBytes(): Promise<ArrayBuffer> {
  // Dev only: the ternary keeps the fixture out of the production bundle.
  const url = import.meta.env.DEV ? (await import('../../tests/fixtures/what-dwells.pdf?url')).default : '';
  return (await fetch(url)).arrayBuffer();
}

export function App() {
  const [chartId, setChartId] = useState<string | null | undefined>(undefined);
  const [tab, setTab] = useState<ChartTab>('scheme');
  const [editKey, setEditKey] = useState(false);
  const [status, setStatus] = useState('');

  const reload = () => {
    void listCharts().then((list) => setChartId(list[0]?.id ?? null));
  };
  useEffect(reload, []);

  const open = async (data: Promise<ArrayBuffer>) => {
    const id = await storePdf(await data, setStatus);
    if (id) setChartId(id);
  };

  if (chartId === undefined) return <p className="screen-msg">Загрузка…</p>;
  if (editKey) {
    return (
      <main style={{ padding: 16 }}>
        <p>Правка ключа появится в задаче 14.</p>
        <button type="button" className="btn" onClick={() => setEditKey(false)}>
          Назад
        </button>
      </main>
    );
  }
  if (chartId) {
    return (
      <ChartScreen
        chartId={chartId}
        tab={tab}
        onTabChange={setTab}
        onEditKey={() => setEditKey(true)}
        onDeleted={reload}
      />
    );
  }
  return (
    <main style={{ padding: 16 }}>
      <h1>Крестик</h1>
      <p>Временный экран (задача 13): загрузите PDF схемы.</p>
      <input
        type="file"
        accept="application/pdf"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void open(file.arrayBuffer());
        }}
      />
      {import.meta.env.DEV && (
        <p>
          <button type="button" className="btn" onClick={() => void open(sampleBytes())}>
            Открыть What Dwells (dev)
          </button>
        </p>
      )}
      <p>{status}</p>
    </main>
  );
}
