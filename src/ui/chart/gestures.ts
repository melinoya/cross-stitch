export type Mode = 'view' | 'mark';

export type GestureEvent =
  | { type: 'tap'; px: number; py: number }
  | { type: 'pan'; dx: number; dy: number }
  | { type: 'pinch'; factor: number; px: number; py: number }
  | { type: 'stroke-start' | 'stroke-move'; px: number; py: number }
  | { type: 'stroke-end' };

const TAP_DISTANCE = 8;
const TAP_TIME = 300;

interface Pointer {
  x: number;
  y: number;
  startX: number;
  startY: number;
  startT: number;
}

type Phase =
  | 'idle'
  | 'pending' // one finger down, not yet decided
  | 'pan' // view mode, one finger moving
  | 'stroke' // mark mode, one finger drawing
  | 'multi' // two fingers
  | 'tail'; // one finger left after two; no tap/stroke

export function createGestureRecognizer(getMode: () => Mode) {
  const pointers = new Map<number, Pointer>();
  let phase: Phase = 'idle';
  let lastX = 0;
  let lastY = 0;
  let prevDist = 0;
  let prevMidX = 0;
  let prevMidY = 0;

  function pair(): [Pointer, Pointer] {
    const [a, b] = [...pointers.values()];
    return [a, b];
  }

  function syncPair(): void {
    const [a, b] = pair();
    prevDist = Math.hypot(b.x - a.x, b.y - a.y);
    prevMidX = (a.x + b.x) / 2;
    prevMidY = (a.y + b.y) / 2;
  }

  function down(id: number, x: number, y: number, t: number): GestureEvent[] {
    if (pointers.has(id) || pointers.size >= 2) return [];
    pointers.set(id, { x, y, startX: x, startY: y, startT: t });
    if (pointers.size === 1) {
      phase = 'pending';
      return [];
    }
    const events: GestureEvent[] = phase === 'stroke' ? [{ type: 'stroke-end' }] : [];
    phase = 'multi';
    syncPair();
    return events;
  }

  function move(id: number, x: number, y: number, _t: number): GestureEvent[] {
    const p = pointers.get(id);
    if (!p) return [];
    p.x = x;
    p.y = y;
    switch (phase) {
      case 'pending': {
        if (Math.hypot(x - p.startX, y - p.startY) < TAP_DISTANCE) return [];
        if (getMode() === 'mark') {
          phase = 'stroke';
          return [
            { type: 'stroke-start', px: p.startX, py: p.startY },
            { type: 'stroke-move', px: x, py: y },
          ];
        }
        phase = 'pan';
        lastX = x;
        lastY = y;
        return [{ type: 'pan', dx: x - p.startX, dy: y - p.startY }];
      }
      case 'stroke':
        return [{ type: 'stroke-move', px: x, py: y }];
      case 'pan':
      case 'tail': {
        if (phase === 'tail' && getMode() === 'mark') return [];
        const dx = x - lastX;
        const dy = y - lastY;
        lastX = x;
        lastY = y;
        return dx === 0 && dy === 0 ? [] : [{ type: 'pan', dx, dy }];
      }
      case 'multi': {
        const [a, b] = pair();
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        const events: GestureEvent[] = [];
        if (prevDist > 0 && dist > 0 && dist !== prevDist) {
          events.push({ type: 'pinch', factor: dist / prevDist, px: mx, py: my });
        }
        if (mx !== prevMidX || my !== prevMidY) {
          events.push({ type: 'pan', dx: mx - prevMidX, dy: my - prevMidY });
        }
        prevDist = dist;
        prevMidX = mx;
        prevMidY = my;
        return events;
      }
      default:
        return [];
    }
  }

  function release(id: number, x: number, y: number, t: number, cancelled: boolean): GestureEvent[] {
    const p = pointers.get(id);
    if (!p) return [];
    pointers.delete(id);
    const wasPhase = phase;
    if (pointers.size === 0) phase = 'idle';
    switch (wasPhase) {
      case 'pending': {
        const moved = Math.hypot(x - p.startX, y - p.startY);
        if (cancelled || moved >= TAP_DISTANCE) return [];
        // Mark mode: a deliberate slow press is still a tap. View mode: 300 ms limit.
        return getMode() === 'mark' || t - p.startT < TAP_TIME ? [{ type: 'tap', px: x, py: y }] : [];
      }
      case 'stroke':
        return [{ type: 'stroke-end' }];
      case 'multi': {
        phase = 'tail';
        const [rest] = [...pointers.values()];
        lastX = rest.x;
        lastY = rest.y;
        return [];
      }
      default:
        return [];
    }
  }

  function up(id: number, x: number, y: number, t: number): GestureEvent[] {
    return release(id, x, y, t, false);
  }

  /** Pointer lost without `up` (pointercancel etc.). Never emits a tap. */
  function cancel(id?: number): GestureEvent[] {
    if (id !== undefined) return release(id, 0, 0, 0, true);
    const open = phase === 'stroke';
    pointers.clear();
    phase = 'idle';
    return open ? [{ type: 'stroke-end' }] : [];
  }

  return { down, move, up, cancel };
}
