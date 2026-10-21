// TEMPORARY (Tasks 13-14): opens ChartScreen for the first stored chart, or
// the Upload screen when there is none (or with `?upload` in the URL, to try
// uploading another file). «Править ключ» opens KeyEdit for the chart.
// Task 15 replaces this App with the chart list and the router.
import { useEffect, useState } from 'react';
import { listCharts } from '../core/storage';
import { type ChartTab, ChartScreen } from './screens/ChartScreen';
import { KeyEdit } from './screens/KeyEdit';
import { Upload } from './screens/Upload';

const forceUpload = () => new URLSearchParams(location.search).has('upload');

export function App() {
  const [chartId, setChartId] = useState<string | null | undefined>(undefined);
  const [upload, setUpload] = useState(forceUpload);
  const [tab, setTab] = useState<ChartTab>('scheme');
  const [editKey, setEditKey] = useState(false);

  const reload = () => {
    void listCharts().then((list) => setChartId(list[0]?.id ?? null));
  };
  useEffect(reload, []);

  const open = (id: string) => {
    history.replaceState(null, '', location.pathname);
    setUpload(false);
    setChartId(id);
  };

  if (chartId === undefined) return <p className="screen-msg">Загрузка…</p>;
  if (upload || chartId === null) {
    return (
      <Upload
        onOpen={open}
        onCancel={() => {
          history.replaceState(null, '', location.pathname);
          setUpload(false);
        }}
      />
    );
  }
  if (editKey) {
    return <KeyEdit mode="existing" chartId={chartId} onDone={() => setEditKey(false)} onCancel={() => setEditKey(false)} />;
  }
  return (
    <ChartScreen
      key={chartId}
      chartId={chartId}
      tab={tab}
      onTabChange={setTab}
      onEditKey={() => setEditKey(true)}
      onDeleted={reload}
    />
  );
}
