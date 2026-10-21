// Main-thread client for parse.worker.ts: one worker per parse. Never
// rejects: a crashed worker, an undeliverable message, a failed post or an
// abort all resolve with an error result, and the worker is always terminated.
import type { ParseResult } from '../types';
import type { ParseMessage, ParseRequest } from './parse.worker';

const WORKER_FAILED = 'Не удалось разобрать схему: сбой фонового обработчика';
const CANCELLED = 'Разбор отменён';

/**
 * Transfers `data`: the caller's ArrayBuffer is detached afterwards.
 * Aborting `signal` terminates the worker at once; nothing is reported after that.
 */
export function parseInWorker(
  data: ArrayBuffer,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<ParseResult> {
  return new Promise<ParseResult>((resolve) => {
    let worker: Worker | null = null;
    let settled = false;
    const finish = (result: ParseResult) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', cancel);
      worker?.terminate();
      worker = null;
      resolve(result);
    };
    const fail = () => finish({ kind: 'error', message: WORKER_FAILED });
    const cancel = () => finish({ kind: 'error', message: CANCELLED });
    if (signal?.aborted) return cancel();
    signal?.addEventListener('abort', cancel);
    try {
      const w = new Worker(new URL('./parse.worker.ts', import.meta.url), { type: 'module' });
      worker = w;
      w.onmessage = (event: MessageEvent<ParseMessage | undefined>) => {
        if (settled) return;
        // pdf.js's worker module also talks over the worker port (it announces
        // itself with a 'ready' message on load); only our messages count.
        const message = event.data;
        if (message?.type === 'progress') {
          onProgress?.(message.done, message.total);
        } else if (message?.type === 'result') {
          finish(message.result);
        }
      };
      w.onerror = (event) => {
        event.preventDefault();
        fail();
      };
      w.onmessageerror = fail;
      const request: ParseRequest = { type: 'parse', data };
      w.postMessage(request, [data]);
    } catch {
      fail();
    }
  });
}
