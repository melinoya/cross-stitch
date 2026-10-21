import type { Chart } from './types';
import type { Progress } from './progress';

const APP = 'krestik-progress';
const VERSION = 1;
const NOT_PROGRESS = 'Файл не похож на файл прогресса Крестика';
const TOO_NEW = 'Файл прогресса от более новой версии приложения';

/** `title` is the chart title stored in the file ('' if missing), for the confirmation dialog. */
export type ImportResult = { stitched: Uint8Array; markedAt: Uint32Array; title: string } | { error: string };

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function fromBase64(text: string): Uint8Array {
  const s = atob(text);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

function packBits(stitched: Uint8Array): Uint8Array {
  const out = new Uint8Array(Math.ceil(stitched.length / 8));
  for (let i = 0; i < stitched.length; i++) {
    if (stitched[i]) out[i >> 3] |= 1 << (i & 7);
  }
  return out;
}

function unpackBits(bytes: Uint8Array, size: number): Uint8Array {
  const out = new Uint8Array(size);
  for (let i = 0; i < size; i++) out[i] = (bytes[i >> 3] >> (i & 7)) & 1;
  return out;
}

function packTimes(times: Uint32Array): Uint8Array {
  const out = new Uint8Array(times.length * 4);
  const view = new DataView(out.buffer);
  for (let i = 0; i < times.length; i++) view.setUint32(i * 4, times[i], true);
  return out;
}

function unpackTimes(bytes: Uint8Array, size: number): Uint32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Uint32Array(size);
  for (let i = 0; i < size; i++) out[i] = view.getUint32(i * 4, true);
  return out;
}

export function exportProgress(chart: Chart, p: Progress): Blob {
  const data = {
    app: APP,
    version: VERSION,
    chart: { title: chart.title, width: chart.width, height: chart.height },
    stitched: toBase64(packBits(p.stitched)),
    markedAt: toBase64(packTimes(p.markedAt)),
  };
  return new Blob([JSON.stringify(data)], { type: 'application/json' });
}

export async function importProgress(file: Blob, chart: Chart): Promise<ImportResult> {
  try {
    const data = JSON.parse(await file.text());
    if (!data || typeof data !== 'object' || data.app !== APP) return { error: NOT_PROGRESS };
    if (typeof data.version !== 'number') return { error: NOT_PROGRESS };
    if (data.version > VERSION) return { error: TOO_NEW };
    if (data.version !== VERSION) return { error: NOT_PROGRESS };
    const c = data.chart;
    if (!c || !Number.isInteger(c.width) || !Number.isInteger(c.height)) return { error: NOT_PROGRESS };
    if (c.width !== chart.width || c.height !== chart.height) {
      return {
        error: `Файл прогресса от другой схемы (${c.width}×${c.height}), а эта ${chart.width}×${chart.height}`,
      };
    }
    if (typeof data.stitched !== 'string' || typeof data.markedAt !== 'string') {
      return { error: NOT_PROGRESS };
    }
    const size = chart.width * chart.height;
    const bits = fromBase64(data.stitched);
    const times = fromBase64(data.markedAt);
    if (bits.length !== Math.ceil(size / 8) || times.length !== size * 4) return { error: NOT_PROGRESS };
    const title = typeof c.title === 'string' ? c.title : '';
    return { stitched: unpackBits(bits, size), markedAt: unpackTimes(times, size), title };
  } catch {
    return { error: NOT_PROGRESS };
  }
}

/** `<title> <YYYY-MM-DD>.krestik.json`, local date, characters invalid in file names removed. */
export function progressFileName(chart: Chart, date: Date): string {
  const title = chart.title.replace(/[/\\:*?"<>|]/g, '').trim();
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return `${title} ${day}.krestik.json`;
}
