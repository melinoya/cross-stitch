// React binding of the pure chart session (chartSession.ts): a reducer over
// its transitions plus saving. Every progress change schedules a save
// (≤ 400 ms later); hiding the page, pagehide and unmount flush at once.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import type { Progress } from '../core/progress';
import { createSaveScheduler } from '../core/saveScheduler';
import { saveProgress } from '../core/storage';
import type { Chart } from '../core/types';
import type { Mode } from './chart/gestures';
import * as S from './chartSession';

type Action =
  | { type: 'tap'; col: number; row: number; now: number }
  | { type: 'strokeStart'; col: number; row: number }
  | { type: 'strokeMove'; col: number; row: number }
  | { type: 'strokeEnd'; now: number }
  | { type: 'setMode'; mode: Mode; now: number }
  | { type: 'clearSelection'; now: number }
  | { type: 'undo'; now: number }
  | { type: 'focusSymbol'; index: number }
  | { type: 'replace'; stitched: Uint8Array; markedAt: Uint32Array };

function reducer(chart: Chart) {
  return (s: S.ChartSessionState, a: Action): S.ChartSessionState => {
    switch (a.type) {
      case 'tap':
        return S.tap(s, chart, a.col, a.row, a.now);
      case 'strokeStart':
        return S.strokeStart(s, chart, a.col, a.row);
      case 'strokeMove':
        return S.strokeMove(s, chart, a.col, a.row);
      case 'strokeEnd':
        return S.strokeEnd(s, a.now);
      case 'setMode':
        return S.setMode(s, a.mode, a.now);
      case 'clearSelection':
        return S.clearSelection(s, a.now);
      case 'undo':
        return S.undo(s, a.now);
      case 'focusSymbol':
        return S.focusSymbol(s, a.index);
      case 'replace':
        return S.replaceMarks(s, a.stitched, a.markedAt);
    }
  };
}

/** Unix seconds, as stored in Progress.markedAt. */
const nowSeconds = () => Math.floor(Date.now() / 1000);

export interface ChartSessionApi {
  state: S.ChartSessionState;
  tap(col: number, row: number): void;
  strokeStart(col: number, row: number): void;
  strokeMove(col: number, row: number): void;
  strokeEnd(): void;
  setMode(m: Mode): void;
  clearSelection(): void;
  undo(): void;
  focusSymbol(index: number): void;
  /** Replace all marks (file import) and save right away. */
  replace(stitched: Uint8Array, markedAt: Uint32Array): void;
  /** Save pending changes now; rejects if the save fails. */
  flush(): Promise<void>;
  /** Stop saving for good: call only after the chart has been deleted. */
  stopSaving(): void;
  /** The last background save failed; retrying every 2 s. */
  saveFailed: boolean;
}

export function useChartSession(chartId: string, chart: Chart, initialProgress: Progress): ChartSessionApi {
  const reduce = useMemo(() => reducer(chart), [chart]);
  const [state, dispatch] = useReducer(reduce, initialProgress, S.initialSession);
  const [saveFailed, setSaveFailed] = useState(false);

  const latest = useRef(state.progress);
  latest.current = state.progress;
  const stopped = useRef(false);
  const flushNext = useRef(false);
  const scheduler = useRef<ReturnType<typeof createSaveScheduler> | null>(null);

  const flush = useCallback(() => {
    scheduler.current?.flush().catch(() => setSaveFailed(true));
  }, []);

  // One scheduler per mount (StrictMode remounts get a fresh one). Hiding the
  // page and pagehide flush; unmount flushes and then disposes, so a failing
  // save's retry loop cannot outlive the screen.
  useEffect(() => {
    const s = createSaveScheduler(
      async () => {
        if (stopped.current) return;
        await saveProgress(chartId, latest.current);
        setSaveFailed(false);
      },
      400,
      () => setSaveFailed(true),
    );
    scheduler.current = s;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flush);
      if (scheduler.current === s) scheduler.current = null;
      s.flush()
        .catch(() => {})
        .finally(() => s.dispose());
    };
  }, [chartId, flush]);

  // Save after every progress change (not for the initial snapshot).
  const saved = useRef(initialProgress);
  useEffect(() => {
    if (state.progress === saved.current) return;
    saved.current = state.progress;
    scheduler.current?.touch();
    if (flushNext.current) {
      flushNext.current = false;
      flush();
    }
  }, [state.progress, flush]);

  return useMemo(
    () => ({
      state,
      tap: (col, row) => dispatch({ type: 'tap', col, row, now: nowSeconds() }),
      strokeStart: (col, row) => dispatch({ type: 'strokeStart', col, row }),
      strokeMove: (col, row) => dispatch({ type: 'strokeMove', col, row }),
      strokeEnd: () => dispatch({ type: 'strokeEnd', now: nowSeconds() }),
      setMode: (mode) => dispatch({ type: 'setMode', mode, now: nowSeconds() }),
      clearSelection: () => dispatch({ type: 'clearSelection', now: nowSeconds() }),
      undo: () => dispatch({ type: 'undo', now: nowSeconds() }),
      focusSymbol: (index) => dispatch({ type: 'focusSymbol', index }),
      replace: (stitched, markedAt) => {
        flushNext.current = true;
        dispatch({ type: 'replace', stitched, markedAt });
      },
      flush: async () => {
        await scheduler.current?.flush();
      },
      stopSaving: () => {
        stopped.current = true;
      },
      saveFailed,
    }),
    [state, saveFailed],
  );
}
