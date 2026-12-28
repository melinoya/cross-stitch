import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import './chart.css';
import { type GestureEvent, type Mode, createGestureRecognizer } from './gestures';
import { type PageLayout, cellAtInPages, convertViewport } from './pageLayout';
import { type RenderState, type Theme, DEFAULT_THEME, createRenderCache, drawChart, readTheme } from './renderer';
import { Ruler } from './Rulers';
import {
  type Cell,
  type Viewport,
  MIN_SCALE,
  PAGE_MIN_SCALE,
  cellAt,
  cellLine,
  clampPan,
  fitViewport,
  zoomAt,
} from './viewport';

export type StrokePhase = 'start' | 'move' | 'end';

export interface ChartCanvasProps {
  state: RenderState;
  /** Decides what one finger does: 'view' pans, 'mark' draws strokes. */
  mode: Mode;
  /**
   * New viewport after pan, pinch, wheel, resize, or the initial fit (sent
   * once per chart as soon as the view size is known). Already clamped.
   */
  onViewport(v: Viewport): void;
  /** Tap on a cell, or null when the tap landed outside the chart. */
  onTap(cell: Cell | null): void;
  /**
   * Mark-mode stroke. 'start' comes with the first cell inside the chart,
   * then 'move' once per newly entered cell (cells skipped by a fast finger
   * are filled in), then 'end' without a cell. A stroke that never entered
   * the chart sends nothing.
   */
  onStroke(phase: StrokePhase, cell?: Cell): void;
}

const RULER_TOP = 20;
const RULER_LEFT = 30;

interface Size {
  w: number;
  h: number;
  dpr: number;
}

/** Chart canvas with rulers; redraws at most once per animation frame. */
export const ChartCanvas = ({ state, mode, onViewport, onTap, onStroke }: ChartCanvasProps) => {
  const rootRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<Size>({ w: 0, h: 0, dpr: 1 });
  const [theme, setTheme] = useState<Theme>(DEFAULT_THEME);
  const cache = useMemo(createRenderCache, []);

  // Latest values for event handlers and the frame callback.
  const live = useRef({ state, mode, size, theme, onViewport, onTap, onStroke });
  live.current = { state, mode, size, theme, onViewport, onTap, onStroke };
  // Viewport including changes emitted but not yet rendered back.
  const viewport = useRef(state.viewport);
  useLayoutEffect(() => {
    viewport.current = state.viewport;
  }, [state.viewport]);

  // ---- size and device pixel ratio
  useLayoutEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    const measure = () => {
      const r = area.getBoundingClientRect();
      const next = { w: r.width, h: r.height, dpr: window.devicePixelRatio || 1 };
      setSize((s) => (s.w === next.w && s.h === next.h && s.dpr === next.dpr ? s : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(area);
    let mq: MediaQueryList | null = null;
    const watchDpr = () => {
      mq?.removeEventListener('change', onDpr);
      mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
      mq.addEventListener('change', onDpr);
    };
    const onDpr = () => {
      measure();
      watchDpr();
    };
    watchDpr();
    return () => {
      ro.disconnect();
      mq?.removeEventListener('change', onDpr);
    };
  }, []);

  // ---- theme from CSS custom properties, re-read when the colour scheme flips
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const read = () => setTheme(readTheme(root));
    read();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', read);
    return () => mq.removeEventListener('change', read);
  }, []);

  // ---- canvas backing store
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = Math.round(size.w * size.dpr);
    canvas.height = Math.round(size.h * size.dpr);
  }, [size]);

  // ---- initial fit per chart, smooth conversion on pageLayout toggle, re-clamp on resize
  // Keyed on chart.cells so adding backfilled glyphPaths/pages does not reset pan/zoom.
  const fitted = useRef<Uint16Array | null>(null);
  const prevLayout = useRef<PageLayout | null>(state.pageLayout ?? null);
  useEffect(() => {
    if (size.w <= 0 || size.h <= 0) return;
    const { chart } = state;
    const layout = state.pageLayout ?? null;
    const worldW = layout ? layout.totalW : chart.width;
    const worldH = layout ? layout.totalH : chart.height;
    const minScale = layout ? PAGE_MIN_SCALE : MIN_SCALE;

    if (fitted.current !== chart.cells) {
      fitted.current = chart.cells;
      prevLayout.current = layout;
      emit(fitViewport(size.w, size.h, worldW, worldH, minScale));
      return;
    }
    if (prevLayout.current !== layout) {
      const from = prevLayout.current;
      prevLayout.current = layout;
      emit(convertViewport(viewport.current, size.w, size.h, from, layout, chart.width, chart.height));
      return;
    }
    const v = viewport.current;
    const clamped = clampPan(v, size.w, size.h, worldW, worldH);
    if (clamped !== v) emit(clamped);
  }, [state.chart.cells, state.chart.width, state.chart.height, state.pageLayout, size]);

  // ---- drawing
  const frame = useRef(0);
  useEffect(() => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d', { alpha: false });
      const { state: s, size: z, theme: t } = live.current;
      if (!ctx || z.w <= 0 || z.h <= 0) return;
      drawChart(ctx, s, z.w, z.h, z.dpr, t, cache);
    });
  });
  useEffect(
    () => () => {
      // Reset too: StrictMode unmounts and remounts, and a stale id would block all later frames.
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    },
    [],
  );

  // ---- gestures
  const emit = (v: Viewport) => {
    viewport.current = v;
    live.current.onViewport(v);
  };

  const stroke = useRef<{ started: boolean; last: Cell | null }>({ started: false, last: null });

  const cellOf = (px: number, py: number): Cell | null => {
    const { chart, pageLayout } = live.current.state;
    if (pageLayout) return cellAtInPages(viewport.current, px, py, pageLayout);
    return cellAt(viewport.current, px, py, chart.width, chart.height);
  };

  const handle = (events: GestureEvent[]) => {
    const { state: s, size: z, onTap: tap, onStroke: strokeCb } = live.current;
    const layout = s.pageLayout ?? null;
    const worldW = layout ? layout.totalW : s.chart.width;
    const worldH = layout ? layout.totalH : s.chart.height;
    const minScale = layout ? PAGE_MIN_SCALE : MIN_SCALE;
    for (const e of events) {
      switch (e.type) {
        case 'tap':
          tap(cellOf(e.px, e.py));
          break;
        case 'pan': {
          const v = viewport.current;
          emit(clampPan({ scale: v.scale, x: v.x + e.dx, y: v.y + e.dy }, z.w, z.h, worldW, worldH));
          break;
        }
        case 'pinch':
          emit(clampPan(zoomAt(viewport.current, e.factor, e.px, e.py, minScale), z.w, z.h, worldW, worldH));
          break;
        case 'stroke-start':
        case 'stroke-move': {
          if (e.type === 'stroke-start') stroke.current = { started: false, last: null };
          const cell = cellOf(e.px, e.py);
          const st = stroke.current;
          if (!cell) {
            st.last = null; // left the chart: do not bridge the gap on re-entry
          } else if (!st.started) {
            st.started = true;
            st.last = cell;
            strokeCb('start', cell);
          } else {
            const cells = st.last ? cellLine(st.last, cell) : [cell];
            st.last = cell;
            for (const c of cells) strokeCb('move', c);
          }
          break;
        }
        case 'stroke-end':
          if (stroke.current.started) strokeCb('end');
          stroke.current = { started: false, last: null };
          break;
      }
    }
  };

  const recognizer = useMemo(() => createGestureRecognizer(() => live.current.mode), []);
  const origin = useRef({ left: 0, top: 0 });

  const point = (e: React.PointerEvent): [number, number] => [
    e.clientX - origin.current.left,
    e.clientY - origin.current.top,
  ];

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const r = e.currentTarget.getBoundingClientRect();
    origin.current = { left: r.left, top: r.top };
    e.currentTarget.setPointerCapture(e.pointerId);
    handle(recognizer.down(e.pointerId, ...point(e), e.timeStamp));
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    handle(recognizer.move(e.pointerId, ...point(e), e.timeStamp));
  };
  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    handle(recognizer.up(e.pointerId, ...point(e), e.timeStamp));
  };
  const onPointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    handle(recognizer.cancel(e.pointerId));
  };

  // Wheel zooms at the cursor (desktop). Native listener: React's is passive.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { state: s, size: z } = live.current;
      const r = canvas.getBoundingClientRect();
      const unit = e.deltaMode === 1 ? 0.05 : e.deltaMode === 2 ? 1 : 0.0015;
      const factor = Math.exp(-e.deltaY * unit * (e.ctrlKey ? 4 : 1));
      const layout = s.pageLayout ?? null;
      const worldW = layout ? layout.totalW : s.chart.width;
      const worldH = layout ? layout.totalH : s.chart.height;
      const minScale = layout ? PAGE_MIN_SCALE : MIN_SCALE;
      const v = zoomAt(viewport.current, factor, e.clientX - r.left, e.clientY - r.top, minScale);
      emit(clampPan(v, z.w, z.h, worldW, worldH));
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    return () => canvas.removeEventListener('wheel', onWheel);
  }, []);

  const { chart, selected, pageLayout } = state;
  return (
    <div ref={rootRef} className="chart-view" style={{ gridTemplateColumns: `${RULER_LEFT}px minmax(0, 1fr)`, gridTemplateRows: `${RULER_TOP}px minmax(0, 1fr)` }}>
      <div className="chart-view__corner" />
      <Ruler
        axis="x"
        viewport={state.viewport}
        cells={chart.width}
        length={size.w}
        thickness={RULER_TOP}
        dpr={size.dpr}
        selected={selected ? selected.col : null}
        theme={theme}
        layout={pageLayout}
      />
      <Ruler
        axis="y"
        viewport={state.viewport}
        cells={chart.height}
        length={size.h}
        thickness={RULER_LEFT}
        dpr={size.dpr}
        selected={selected ? selected.row : null}
        theme={theme}
        layout={pageLayout}
      />
      <div ref={areaRef} className="chart-view__area">
        <canvas
          ref={canvasRef}
          className="chart-view__canvas"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerCancel}
          onLostPointerCapture={onPointerCancel}
          onContextMenu={(e) => e.preventDefault()}
        />
      </div>
    </div>
  );
}
