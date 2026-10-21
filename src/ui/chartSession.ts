// Pure chart-session transitions: view/mark mode, selection, highlight and
// strokes. The screen drives them through useReducer. ChartCanvas already
// fills the cells a fast finger skipped (cellLine), so strokeMove does not
// interpolate again.
import { applyMarks, isStitched, undoLast, type Progress } from '../core/progress';
import type { Chart } from '../core/types';
import type { Mode } from './chart/gestures';

export interface ChartSessionState {
  readonly mode: Mode;
  readonly selected: { readonly col: number; readonly row: number } | null;
  /** Symbol index of the highlighted colour. */
  readonly highlight: number | null;
  readonly progress: Progress;
  /** Pending stroke: not yet in `progress`, applied by strokeEnd. */
  readonly stroke: { readonly value: boolean; readonly cells: readonly number[] } | null;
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
  const i = row * chart.width + col;
  const value = !isStitched(s.progress, i);
  const empty: ChartSessionState = { ...s, stroke: { value, cells: [] } };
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
  if (isStitched(s.progress, i) === stroke.value) return s;
  if (stroke.cells.includes(i)) return s;
  return { ...s, stroke: { value: stroke.value, cells: [...stroke.cells, i] } };
}

export function strokeEnd(s: ChartSessionState, now: number): ChartSessionState {
  if (!s.stroke) return s;
  const { value, cells } = s.stroke;
  return { ...s, stroke: null, progress: applyMarks(s.progress, cells, value, now) };
}

export function setMode(s: ChartSessionState, mode: Mode): ChartSessionState {
  if (mode === 'mark' && s.highlight === null) return s;
  return { ...s, mode, stroke: null };
}

export function clearSelection(s: ChartSessionState): ChartSessionState {
  return { ...s, selected: null, highlight: null, mode: 'view', stroke: null };
}

export function undo(s: ChartSessionState): ChartSessionState {
  const r = undoLast(s.progress);
  return r ? { ...s, progress: r.progress, stroke: null } : s;
}
