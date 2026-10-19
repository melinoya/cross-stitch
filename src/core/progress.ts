const UNDO_DEPTH = 100;

/** Prior values of the cells touched by one action. */
export interface UndoAction {
  readonly cells: readonly number[];
  readonly stitched: Uint8Array;
  readonly markedAt: Uint32Array;
}

/** Immutable snapshot: the arrays must never be mutated, functions return new ones. */
export interface Progress {
  /** 0/1 per cell. */
  readonly stitched: Uint8Array;
  /** Unix seconds, 0 when not stitched. */
  readonly markedAt: Uint32Array;
  /** Number of stitched cells. */
  readonly count: number;
  /** Oldest first, at most UNDO_DEPTH. */
  readonly undo: readonly UndoAction[];
}

/** Copies the inputs and forces stitched to 0/1 so count, isStitched and deltas agree. */
export function createProgress(size: number, stitched?: Uint8Array, markedAt?: Uint32Array): Progress {
  if ((stitched && stitched.length !== size) || (markedAt && markedAt.length !== size)) {
    throw new Error(
      `createProgress: expected ${size} cells, got ${stitched?.length ?? size}/${markedAt?.length ?? size}`,
    );
  }
  return normalised(stitched ? stitched.slice() : new Uint8Array(size), markedAt ? markedAt.slice() : new Uint32Array(size), []);
}

/** Normalises `stitched` in place (it must be a fresh copy) and counts it. */
function normalised(stitched: Uint8Array, markedAt: Uint32Array, undo: readonly UndoAction[]): Progress {
  let count = 0;
  for (let i = 0; i < stitched.length; i++) {
    const v = stitched[i] ? 1 : 0;
    stitched[i] = v;
    count += v;
  }
  return { stitched, markedAt, count, undo };
}

export function isStitched(p: Progress, i: number): boolean {
  return p.stitched[i] === 1;
}

export function applyMarks(p: Progress, cells: readonly number[], value: boolean, now: number): Progress {
  if (cells.length === 0) return p;
  const stitched = p.stitched.slice();
  const markedAt = p.markedAt.slice();
  const action: UndoAction = {
    cells: cells.slice(),
    stitched: new Uint8Array(cells.length),
    markedAt: new Uint32Array(cells.length),
  };
  const v = value ? 1 : 0;
  let count = p.count;
  cells.forEach((c, k) => {
    action.stitched[k] = stitched[c];
    action.markedAt[k] = markedAt[c];
    count += v - stitched[c];
    stitched[c] = v;
    markedAt[c] = value ? now : 0;
  });
  const undo = [...p.undo, action];
  if (undo.length > UNDO_DEPTH) undo.shift();
  return { stitched, markedAt, count, undo };
}

export function undoLast(p: Progress): { progress: Progress; cells: number[] } | null {
  const action = p.undo[p.undo.length - 1];
  if (!action) return null;
  const stitched = p.stitched.slice();
  const markedAt = p.markedAt.slice();
  let count = p.count;
  // Restore in reverse so repeated indexes end at their earliest prior value.
  for (let k = action.cells.length - 1; k >= 0; k--) {
    const c = action.cells[k];
    count += action.stitched[k] - stitched[c];
    stitched[c] = action.stitched[k];
    markedAt[c] = action.markedAt[k];
  }
  return {
    progress: { stitched, markedAt, count, undo: p.undo.slice(0, -1) },
    cells: action.cells.slice(),
  };
}

export function replaceProgress(p: Progress, stitched: Uint8Array, markedAt: Uint32Array): Progress {
  if (stitched.length !== p.stitched.length || markedAt.length !== p.markedAt.length) {
    throw new Error(
      `replaceProgress: expected ${p.stitched.length} cells, got ${stitched.length}/${markedAt.length}`,
    );
  }
  return normalised(stitched.slice(), markedAt.slice(), []);
}

export function canUndo(p: Progress): boolean {
  return p.undo.length > 0;
}

export function countBySymbol(p: Progress, cells: Uint16Array): Map<number, { done: number; total: number }> {
  const result = new Map<number, { done: number; total: number }>();
  for (let i = 0; i < cells.length; i++) {
    const s = cells[i];
    if (s === 0) continue;
    let e = result.get(s);
    if (!e) result.set(s, (e = { done: 0, total: 0 }));
    e.total++;
    if (p.stitched[i]) e.done++;
  }
  return result;
}
