// Main-thread client for parse.worker.ts: one worker per parse. Never
// rejects: a crashed worker, an undeliverable message or a failed post all
// resolve with an error result, and the worker is always terminated.
import type { ParseResult } from '../types';
import type { ParseMessage, ParseRequest } from './parse.worker';

const WORKER_FAILED = 'Не удалось разобрать схему: сбой фонового обработчика';

/** Transfers `data`: the caller's ArrayBuffer is detached afterwards. */
export function parseInWorker(
  data: ArrayBuffer,
  onProgress?: (done: number, total: number) => void,
): Promise<ParseResult> {
  return new Promise<ParseResult>((resolve) => {
    let worker: Worker | null = null;
    const finish = (result: ParseResult) => {
      worker?.terminate();
      worker = null;
      resolve(result);
    };
    const fail = () => finish({ kind: 'error', message: WORKER_FAILED });
    try {
      const w = new Worker(new URL('./parse.worker.ts', import.meta.url), { type: 'module' });
      worker = w;
      w.onmessage = (event: MessageEvent<ParseMessage | undefined>) => {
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
