// Main-thread client for parse.worker.ts: one worker per parse.
import type { ParseResult } from '../types';
import type { ParseMessage, ParseRequest } from './parse.worker';

export function parseInWorker(
  data: ArrayBuffer,
  onProgress?: (done: number, total: number) => void,
): Promise<ParseResult> {
  const worker = new Worker(new URL('./parse.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<ParseResult>((resolve) => {
    worker.onmessage = (event: MessageEvent<ParseMessage | undefined>) => {
      // pdf.js's worker module also talks over the worker port (it announces
      // itself with a 'ready' message on load); only our messages count.
      const message = event.data;
      if (message?.type === 'progress') {
        onProgress?.(message.done, message.total);
      } else if (message?.type === 'result') {
        resolve(message.result);
        worker.terminate();
      }
    };
    worker.onerror = (event) => {
      event.preventDefault();
      resolve({ kind: 'error', message: 'Не удалось разобрать схему: сбой фонового обработчика' });
      worker.terminate();
    };
    const request: ParseRequest = { type: 'parse', data };
    worker.postMessage(request, [data]);
  });
}
