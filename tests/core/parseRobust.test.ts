import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseChartPdf } from '../../src/core/pdf/parseChart';
import { parseInWorker } from '../../src/core/pdf/parseInWorker';

describe('parseChartPdf never rejects', () => {
  it('empty input', async () => {
    const r = await parseChartPdf(new ArrayBuffer(0));
    expect(r.kind).toBe('error');
  });

  it('a detached buffer', async () => {
    const buf = new ArrayBuffer(8);
    structuredClone(buf, { transfer: [buf] });
    const r = await parseChartPdf(buf);
    expect(r).toMatchObject({ kind: 'error', message: expect.stringMatching(/^Не удалось разобрать схему: /) });
  });

  it('a truncated PDF header', async () => {
    const r = await parseChartPdf(new TextEncoder().encode('%PDF-1.4\n%%EOF').buffer as ArrayBuffer);
    expect(r.kind).toBe('error');
  });
});

/** Fake Worker: records the instance so a test can drive its handlers. */
type FakeWorker = {
  onmessage: ((e: { data: unknown }) => void) | null;
  onerror: ((e: { preventDefault(): void }) => void) | null;
  onmessageerror: ((e: unknown) => void) | null;
  postMessage: ReturnType<typeof vi.fn>;
  terminate: ReturnType<typeof vi.fn>;
};

function stubWorker(): { last: () => FakeWorker } {
  let last: FakeWorker | null = null;
  vi.stubGlobal('Worker', function FakeWorkerCtor() {
    last = { onmessage: null, onerror: null, onmessageerror: null, postMessage: vi.fn(), terminate: vi.fn() };
    return last;
  });
  return { last: () => last! };
}

describe('parseInWorker', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('ignores foreign messages, reports progress, resolves the result and terminates', async () => {
    const w = stubWorker();
    const progress = vi.fn();
    const p = parseInWorker(new ArrayBuffer(4), progress);
    const worker = w.last();
    worker.onmessage!({ data: { type: 'ready' } });
    worker.onmessage!({ data: { type: 'progress', done: 1, total: 2 } });
    worker.onmessage!({ data: { type: 'result', result: { kind: 'image-only' } } });
    await expect(p).resolves.toEqual({ kind: 'image-only' });
    expect(progress).toHaveBeenCalledWith(1, 2);
    expect(worker.terminate).toHaveBeenCalled();
  });

  it('resolves with an error and terminates on worker error', async () => {
    const w = stubWorker();
    const p = parseInWorker(new ArrayBuffer(4));
    w.last().onerror!({ preventDefault() {} });
    await expect(p).resolves.toMatchObject({ kind: 'error' });
    expect(w.last().terminate).toHaveBeenCalled();
  });

  it('resolves with an error and terminates on messageerror', async () => {
    const w = stubWorker();
    const p = parseInWorker(new ArrayBuffer(4));
    w.last().onmessageerror!({});
    await expect(p).resolves.toMatchObject({ kind: 'error' });
    expect(w.last().terminate).toHaveBeenCalled();
  });

  it('terminates the worker when the signal aborts, and ignores a later result', async () => {
    const w = stubWorker();
    const ctrl = new AbortController();
    const progress = vi.fn();
    const p = parseInWorker(new ArrayBuffer(4), progress, ctrl.signal);
    const worker = w.last();
    expect(worker.terminate).not.toHaveBeenCalled();
    ctrl.abort();
    expect(worker.terminate).toHaveBeenCalledTimes(1);
    await expect(p).resolves.toEqual({ kind: 'error', message: 'Разбор отменён' });
    worker.onmessage?.({ data: { type: 'progress', done: 1, total: 2 } });
    expect(progress).not.toHaveBeenCalled();
    expect(worker.terminate).toHaveBeenCalledTimes(1);
  });

  it('does not start a worker for an already aborted signal', async () => {
    const created = vi.fn();
    vi.stubGlobal('Worker', function CountingWorker() {
      created();
      return { onmessage: null, onerror: null, onmessageerror: null, postMessage: vi.fn(), terminate: vi.fn() };
    });
    const ctrl = new AbortController();
    ctrl.abort();
    await expect(parseInWorker(new ArrayBuffer(4), undefined, ctrl.signal)).resolves.toMatchObject({ kind: 'error' });
    expect(created).not.toHaveBeenCalled();
  });

  it('resolves with an error when posting fails', async () => {
    vi.stubGlobal('Worker', function FailingWorker() {
      const fake = { onmessage: null, onerror: null, onmessageerror: null, terminate: vi.fn(), postMessage: vi.fn(() => { throw new Error('DataCloneError'); }) };
      return fake;
    });
    await expect(parseInWorker(new ArrayBuffer(4))).resolves.toMatchObject({ kind: 'error' });
  });
});
