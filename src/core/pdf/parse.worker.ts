// Web Worker: parses a chart PDF off the main thread.
// Protocol: in  { type: 'parse', data: ArrayBuffer }
//           out { type: 'progress', done, total } (per page), then { type: 'result', result }.
//
// Importing pdf.js's worker module first sets globalThis.pdfjsWorker, so pdf.js
// runs its worker code in this thread ("fake worker") instead of spawning a
// nested worker. Side effect: on load that module also binds a pdf.js
// message handler to this worker's port and posts a pdf.js 'ready' message to
// the main thread, so both sides must ignore messages that are not ours
// (parseInWorker does; pdf.js ignores our messages).
import 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import type { ParseResult } from '../types';
import { parseChartPdf } from './parseChart';

export type ParseRequest = { type: 'parse'; data: ArrayBuffer };
export type ParseMessage =
  | { type: 'progress'; done: number; total: number }
  | { type: 'result'; result: ParseResult };

const post = (message: ParseMessage) => self.postMessage(message);

self.onmessage = async (event: MessageEvent<ParseRequest>) => {
  if (event.data?.type !== 'parse') return;
  let result: ParseResult;
  try {
    result = await parseChartPdf(event.data.data, (done, total) => post({ type: 'progress', done, total }));
  } catch (e) {
    // parseChartPdf is not supposed to throw; the client must still get an answer.
    const detail = e instanceof Error ? e.message : String(e);
    result = { kind: 'error', message: `Не удалось разобрать схему: непредвиденная ошибка (${detail})` };
  }
  post({ type: 'result', result });
};
