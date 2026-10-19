import { useLayoutEffect, useRef } from 'react';
import { type Theme, drawRuler } from './renderer';
import type { Viewport } from './viewport';

export interface RulerProps {
  /** 'x': top ruler (columns), 'y': left ruler (rows). */
  axis: 'x' | 'y';
  viewport: Viewport;
  /** Chart width (x) or height (y) in cells. */
  cells: number;
  /** Strip length in CSS px (the chart area's width or height). */
  length: number;
  /** Strip thickness in CSS px. */
  thickness: number;
  dpr: number;
  /** Selected column (x) or row (y), 0-based. */
  selected: number | null;
  theme: Theme;
}

/** A ruler strip drawn on a small canvas (thousands of DOM numbers would be too slow). */
export function Ruler({ axis, viewport, cells, length, thickness, dpr, selected, theme }: RulerProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const w = axis === 'x' ? length : thickness;
  const h = axis === 'x' ? thickness : length;

  useLayoutEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || length <= 0) return;
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (canvas.width !== pw) canvas.width = pw;
    if (canvas.height !== ph) canvas.height = ph;
    drawRuler(ctx, axis, viewport, cells, length, thickness, dpr, selected, theme);
  }, [axis, viewport, cells, length, thickness, dpr, selected, theme, w, h]);

  return <canvas ref={ref} className="chart-view__ruler" style={{ width: w, height: h }} aria-hidden="true" />;
}
