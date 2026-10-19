// TEMPORARY (Task 12): a bare harness to try ChartCanvas by hand.
// Task 15 replaces this App with the real screens and router.
import { useEffect, useMemo, useState } from 'react';
import { parseInWorker } from '../core/pdf/parseInWorker';
import { type Progress, applyMarks, createProgress } from '../core/progress';
import type { Chart } from '../core/types';
import { ChartCanvas } from './chart/ChartCanvas';
import type { Mode } from './chart/gestures';
import { createRenderCache, drawChart, symbolColors } from './chart/renderer';
import type { Cell, Viewport } from './chart/viewport';

async function openBytes(data: ArrayBuffer, setChart: (c: Chart) => void, setStatus: (s: string) => void) {
  setStatus('Разбираю схему...');
  const r = await parseInWorker(data, (done, total) => setStatus(`Разбираю схему: ${done} из ${total}`));
  if (r.kind === 'chart') {
    setChart(r.chart);
    setStatus('');
  } else {
    setStatus(r.kind === 'error' ? r.message : 'Схема-картинка пока не поддерживается');
  }
}

async function openSample(setChart: (c: Chart) => void, setStatus: (s: string) => void) {
  // Dev: the fixture through Vite. Built bench: a what-dwells.pdf copied next to index.html by hand.
  const url = import.meta.env.DEV
    ? (await import('../../tests/fixtures/what-dwells.pdf?url')).default
    : 'what-dwells.pdf';
  const data = await (await fetch(url)).arrayBuffer();
  await openBytes(data, setChart, setStatus);
}

export function App() {
  const [chart, setChart] = useState<Chart | null>(null);
  const [status, setStatus] = useState('');
  const bench = new URLSearchParams(location.search).has('bench');

  useEffect(() => {
    if (bench) void openSample(setChart, setStatus);
  }, [bench]);

  if (chart) return <Harness chart={chart} bench={bench} />;
  return (
    <main style={{ padding: 16, fontFamily: 'system-ui' }}>
      <h1>Крестик</h1>
      <p>Временная проверка полотна (задача 12).</p>
      <input
        type="file"
        accept="application/pdf"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (file) await openBytes(await file.arrayBuffer(), setChart, setStatus);
        }}
      />
      {import.meta.env.DEV && (
        <button type="button" onClick={() => void openSample(setChart, setStatus)}>
          Открыть What Dwells (dev)
        </button>
      )}
      <p>{status}</p>
    </main>
  );
}

function Harness({ chart, bench }: { chart: Chart; bench: boolean }) {
  const colors = useMemo(() => symbolColors(chart), [chart]);
  const [progress, setProgress] = useState<Progress>(() => createProgress(chart.cells.length));
  const [viewport, setViewport] = useState<Viewport>({ scale: 1, x: 0, y: 0 });
  const [selected, setSelected] = useState<Cell | null>(null);
  const [highlight, setHighlight] = useState<number | null>(null);
  const [mode, setMode] = useState<Mode>('view');
  const [stroke, setStroke] = useState<{ value: boolean; cells: number[] } | null>(null);
  const state = { chart, colors, progress, viewport, selected, highlight };

  const index = (c: Cell) => c.row * chart.width + c.col;
  const onTap = (cell: Cell | null) => {
    if (!cell) {
      setSelected(null);
      setHighlight(null);
      setMode('view');
      return;
    }
    const i = index(cell);
    if (mode === 'mark') {
      if (chart.cells[i] === highlight) setProgress((p) => applyMarks(p, [i], !p.stitched[i], Date.now() / 1000));
      return;
    }
    setSelected(cell);
    setHighlight(chart.cells[i]);
  };
  const onStroke = (phase: 'start' | 'move' | 'end', cell?: Cell) => {
    if (phase === 'start' && cell) {
      const i = index(cell);
      setStroke({ value: !progress.stitched[i], cells: chart.cells[i] === highlight ? [i] : [] });
    } else if (phase === 'move' && cell && stroke) {
      const i = index(cell);
      if (chart.cells[i] === highlight) setStroke({ ...stroke, cells: [...stroke.cells, i] });
    } else if (phase === 'end' && stroke) {
      setProgress((p) => applyMarks(p, stroke.cells, stroke.value, Date.now() / 1000));
      setStroke(null);
    }
  };

  useEffect(() => {
    if (bench) void runBench(state, { setViewport, setProgress, setHighlight, setSelected });
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}>
      <div style={{ padding: 8, fontFamily: 'system-ui', display: 'flex', gap: 8, alignItems: 'center' }}>
        <button type="button" onClick={() => setMode(mode === 'view' ? 'mark' : 'view')} disabled={highlight === null}>
          {mode === 'view' ? 'Смотреть' : 'Отмечать'}
        </button>
        <span>
          {chart.title} {chart.width}x{chart.height}, вышито {progress.count}, масштаб {viewport.scale.toFixed(1)}
        </span>
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>
        <ChartCanvas state={state} mode={mode} onViewport={setViewport} onTap={onTap} onStroke={onStroke} />
      </div>
    </div>
  );
}

declare global {
  interface Window {
    __bench?: unknown;
  }
}

/** ?bench: pans at several zoom levels and records frame intervals and drawChart times. */
async function runBench(
  s: { chart: Chart; colors: string[]; progress: Progress; selected: Cell | null; highlight: number | null },
  set: {
    setViewport: (v: Viewport) => void;
    setProgress: (p: Progress) => void;
    setHighlight: (h: number) => void;
    setSelected: (c: Cell) => void;
  },
) {
  const frame = () => new Promise<number>((r) => requestAnimationFrame(r));
  const viewW = innerWidth;
  const viewH = innerHeight - 40;
  // Mark a third of the chart and highlight a symbol so every layer is drawn.
  const marked: number[] = [];
  for (let i = 0; i < s.chart.cells.length; i += 3) marked.push(i);
  const progress = applyMarks(s.progress, marked, true, 1);
  set.setProgress(progress);
  set.setHighlight(s.chart.cells[0]);
  set.setSelected({ col: 50, row: 60 });
  const gl = document.createElement('canvas').getContext('webgl');
  const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
  const results: Record<string, unknown> = {
    viewW,
    viewH,
    dpr: devicePixelRatio,
    gpu: gl && dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'none',
  };
  for (const scale of [2, 6, 12, 24]) {
    const intervals: number[] = [];
    let last = await frame();
    for (let k = 0; k < 120; k++) {
      set.setViewport({ scale, x: -((k * 7) % (s.chart.width * scale - viewW / 2)), y: -((k * 5) % 400) });
      const t = await frame();
      intervals.push(t - last);
      last = t;
    }
    // Direct drawChart timing on an offscreen-sized canvas.
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewW * devicePixelRatio);
    canvas.height = Math.round(viewH * devicePixelRatio);
    const ctx = canvas.getContext('2d')!;
    const cache = createRenderCache();
    const state = { ...s, progress, highlight: s.chart.cells[0], selected: { col: 50, row: 60 } };
    drawChart(ctx, { ...state, viewport: { scale, x: 0, y: 0 } }, viewW, viewH, devicePixelRatio, undefined, cache);
    const draws: number[] = [];
    const cpu: number[] = [];
    for (let k = 0; k < 60; k++) {
      const t0 = performance.now();
      drawChart(ctx, { ...state, viewport: { scale, x: -k * 9, y: -k * 4 } }, viewW, viewH, devicePixelRatio, undefined, cache);
      cpu.push(performance.now() - t0);
      ctx.getImageData(0, 0, 1, 1); // force the GPU work to finish
      draws.push(performance.now() - t0);
    }
    const stat = (a: number[]) => {
      const sorted = [...a].sort((x, y) => x - y);
      return {
        avg: +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(2),
        p95: +sorted[Math.floor(a.length * 0.95)].toFixed(2),
        max: +sorted[a.length - 1].toFixed(2),
      };
    };
    results[`scale${scale}`] = { frameInterval: stat(intervals.slice(5)), drawChart: stat(draws), drawCpuOnly: stat(cpu) };
  }
  window.__bench = results;
  document.title = 'bench-done';
}
