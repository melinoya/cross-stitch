// Pure chart-session transitions: view/mark mode, selection, highlight and
// strokes. The screen drives them through useReducer. ChartCanvas already
// fills the cells a fast finger skipped (cellLine), so strokeMove does not
// interpolate again.
import { applyMarks, isStitched, replaceProgress, undoLast, type Progress } from '../core/progress';
import type { Chart } from '../core/types';
import type { Mode } from './chart/gestures';

export interface ChartSessionState {
  readonly mode: Mode;
  readonly selected: { readonly col: number; readonly row: number } | null;
  /** Symbol index of the highlighted colour. */
  readonly highlight: number | null;
  readonly progress: Progress;
  /**
   * Pending stroke: not yet in `progress`, applied by strokeEnd. `value` is
   * null until the stroke reaches its first highlight-symbol cell, which sets
   * the direction (unstitched -> mark, stitched -> unmark).
   */
  readonly stroke: { readonly value: boolean | null; readonly cells: readonly number[] } | null;
}

export function initialSession(progress: Progress): ChartSessionState {
  return { mode: 'view', selected: null, highlight: null, progress, stroke: null };
}

const inChart = (chart: Chart, col: number, row: number) =>
  col >= 0 && row >= 0 && col < chart.width && row < chart.height;

export function tap(s: ChartSessionState, chart: Chart, col: number, row: number, now: number): ChartSessionState {
  if (!inChart(chart, col, row)) return s;
  const i = row * chart.width + col;
  const sym = chart.cells[i];
  if (s.mode === 'view') {
    if (sym === 0) return { ...s, selected: null, highlight: null };
    return { ...s, selected: { col, row }, highlight: sym };
  }
  if (s.highlight === null || sym !== s.highlight) return s;
  return { ...s, progress: applyMarks(s.progress, [i], !isStitched(s.progress, i), now) };
}

export function strokeStart(s: ChartSessionState, chart: Chart, col: number, row: number): ChartSessionState {
  if (s.mode !== 'mark' || s.highlight === null || !inChart(chart, col, row)) return s;
  const empty: ChartSessionState = { ...s, stroke: { value: null, cells: [] } };
  return add(empty, chart, col, row);
}

export function strokeMove(s: ChartSessionState, chart: Chart, col: number, row: number): ChartSessionState {
  if (!s.stroke || !inChart(chart, col, row)) return s;
  return add(s, chart, col, row);
}

function add(s: ChartSessionState, chart: Chart, col: number, row: number): ChartSessionState {
  const stroke = s.stroke!;
  const i = row * chart.width + col;
  if (chart.cells[i] !== s.highlight) return s;
  const value = stroke.value ?? !isStitched(s.progress, i);
  if (isStitched(s.progress, i) === value) return s;
  if (stroke.cells.includes(i)) return s;
  return { ...s, stroke: { value, cells: [...stroke.cells, i] } };
}

export function strokeEnd(s: ChartSessionState, now: number): ChartSessionState {
  if (!s.stroke) return s;
  const { value, cells } = s.stroke;
  if (value === null) return { ...s, stroke: null };
  return { ...s, stroke: null, progress: applyMarks(s.progress, cells, value, now) };
}

/**
 * setMode, clearSelection and undo can arrive while a finger is still down
 * (another button, a second pointer): the pending stroke is committed first,
 * exactly as strokeEnd would, so it is never silently dropped.
 */
export function setMode(s: ChartSessionState, mode: Mode, now: number): ChartSessionState {
  if (mode === 'mark' && s.highlight === null) return s;
  return { ...strokeEnd(s, now), mode };
}

export function clearSelection(s: ChartSessionState, now: number): ChartSessionState {
  return { ...strokeEnd(s, now), selected: null, highlight: null, mode: 'view' };
}

export function undo(s: ChartSessionState, now: number): ChartSessionState {
  const committed = strokeEnd(s, now);
  const r = undoLast(committed.progress);
  return r ? { ...committed, progress: r.progress } : committed;
}

/** Highlight a symbol picked outside the canvas (key tab): view mode, no selected cell. */
export function focusSymbol(s: ChartSessionState, index: number): ChartSessionState {
  return { ...s, highlight: index, selected: null, mode: 'view', stroke: null };
}

/** Replace all marks (file import); clears undo history and any pending stroke. */
export function replaceMarks(s: ChartSessionState, stitched: Uint8Array, markedAt: Uint32Array): ChartSessionState {
  return { ...s, progress: replaceProgress(s.progress, stitched, markedAt), stroke: null };
}
