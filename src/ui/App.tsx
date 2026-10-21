// Routes to screens. Navigation is the URL hash (router.ts); screens get
// callbacks (Ruling 6). Persistent storage is requested once on start.
import { useEffect, useRef, useState } from 'react';
import { getChart } from '../core/storage';
import { requestPersistence, type Persistence } from './persist';
import { navigate, type Route, useRoute } from './router';
import { ChartList } from './screens/ChartList';
import { ChartScreen } from './screens/ChartScreen';
import { KeyEdit } from './screens/KeyEdit';
import { Upload } from './screens/Upload';

const MISSING = 'Схема не найдена. Возможно, её удалили.';

const routeId = (r: Route): string | null => (r.name === 'chart' || r.name === 'key-edit' ? r.id : null);

export function App() {
  const route = useRoute();
  const [persistence, setPersistence] = useState<Persistence | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // The tab key editing was opened from, to return to it.
  const returnTab = useRef<'scheme' | 'key'>('scheme');
  // The list pushed the current entry (chart or upload), so going back to the
  // list pops it instead of stacking a second list entry.
  const fromList = useRef(false);
  const toList = () => {
    if (fromList.current) {
      fromList.current = false;
      history.back();
    } else navigate({ name: 'list' }, true);
  };

  useEffect(() => {
    void requestPersistence().then(setPersistence);
  }, []);

  // A chart link to a chart that is gone (deleted, other device) goes back to the list.
  const id = routeId(route);
  useEffect(() => {
    if (id === null) return;
    let live = true;
    getChart(id).then(
      (stored) => {
        if (live && !stored) {
          setNotice(MISSING);
          navigate({ name: 'list' }, true);
        }
      },
      () => undefined, // the screen itself shows «Не удалось открыть схему.»
    );
    return () => {
      live = false;
    };
  }, [id]);

  switch (route.name) {
    case 'list':
      return (
        <ChartList
          persistence={persistence}
          notice={notice}
          onDismissNotice={() => setNotice(null)}
          onOpen={(chartId) => {
            setNotice(null);
            fromList.current = true;
            navigate({ name: 'chart', id: chartId, tab: 'scheme' });
          }}
          onUpload={() => {
            setNotice(null);
            fromList.current = true;
            navigate({ name: 'upload' });
          }}
        />
      );
    case 'upload':
      return (
        <Upload
          onOpen={(chartId) => navigate({ name: 'chart', id: chartId, tab: 'scheme' }, true)}
          onCancel={toList}
        />
      );
    case 'chart':
      return (
        <ChartScreen
          key={route.id}
          chartId={route.id}
          tab={route.tab}
          onTabChange={(tab) => navigate({ name: 'chart', id: route.id, tab }, true)}
          onEditKey={() => {
            returnTab.current = route.tab;
            // Replaced, not pushed: after «Готово» the history holds one chart entry, not two.
            navigate({ name: 'key-edit', id: route.id }, true);
          }}
          onDeleted={toList}
          onBack={toList}
        />
      );
    case 'key-edit': {
      const back = () => navigate({ name: 'chart', id: route.id, tab: returnTab.current }, true);
      return <KeyEdit key={route.id} mode="existing" chartId={route.id} onDone={back} onCancel={back} />;
    }
  }
}
