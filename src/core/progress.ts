const UNDO_DEPTH = 100;

interface UndoAction {
  cells: number[];
  stitched: Uint8Array;
  markedAt: Uint32Array;
}

export class Progress {
  readonly stitched: Uint8Array;
  readonly markedAt: Uint32Array;
  private count = 0;
  private undoStack: UndoAction[] = [];

  constructor(size: number, stitched?: Uint8Array, markedAt?: Uint32Array) {
    this.stitched = stitched ?? new Uint8Array(size);
    this.markedAt = markedAt ?? new Uint32Array(size);
    this.recount();
  }

  private recount(): void {
    let n = 0;
    for (let i = 0; i < this.stitched.length; i++) if (this.stitched[i]) n++;
    this.count = n;
  }

  isStitched(i: number): boolean {
    return this.stitched[i] === 1;
  }

  apply(cells: number[], value: boolean, now: number): void {
    if (cells.length === 0) return;
    const action: UndoAction = {
      cells: cells.slice(),
      stitched: new Uint8Array(cells.length),
      markedAt: new Uint32Array(cells.length),
    };
    const v = value ? 1 : 0;
    cells.forEach((c, k) => {
      action.stitched[k] = this.stitched[c];
      action.markedAt[k] = this.markedAt[c];
      this.count += v - this.stitched[c];
      this.stitched[c] = v;
      this.markedAt[c] = value ? now : 0;
    });
    this.undoStack.push(action);
    if (this.undoStack.length > UNDO_DEPTH) this.undoStack.shift();
  }

  replaceAll(stitched: Uint8Array, markedAt: Uint32Array): void {
    this.stitched.set(stitched);
    this.markedAt.set(markedAt);
    this.undoStack = [];
    this.recount();
  }

  undo(): number[] | null {
    const action = this.undoStack.pop();
    if (!action) return null;
    // Restore in reverse so repeated indexes end at their earliest prior value.
    for (let k = action.cells.length - 1; k >= 0; k--) {
      const c = action.cells[k];
      this.count += action.stitched[k] - this.stitched[c];
      this.stitched[c] = action.stitched[k];
      this.markedAt[c] = action.markedAt[k];
    }
    return action.cells;
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  countStitched(): number {
    return this.count;
  }

  countBySymbol(cells: Uint16Array): Map<number, { done: number; total: number }> {
    const result = new Map<number, { done: number; total: number }>();
    for (let i = 0; i < cells.length; i++) {
      const s = cells[i];
      if (s === 0) continue;
      let e = result.get(s);
      if (!e) result.set(s, (e = { done: 0, total: 0 }));
      e.total++;
      if (this.stitched[i]) e.done++;
    }
    return result;
  }
}
