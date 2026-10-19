import { decode, ExtensionCodec } from '@msgpack/msgpack';
import type { Chart } from './types';

export interface PkProgress {
  cells: { stitched: boolean; at: number }[];
  stitchedCount: number;
}
export interface PkAlignment {
  width: number;
  height: number;
  dx: number;
  dy: number;
}

const NOT_PK = 'Это не файл прогресса Pattern Keeper';
const NO_FIT = 'Файл Pattern Keeper не подходит к этой схеме';
const MAX_UINT32 = 0xffffffff;

/** msgpack timestamp payload (4/8/12 bytes) to Unix seconds; anything odd becomes 0. */
function timestampSeconds(data: Uint8Array): number {
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let sec: number;
  if (data.length === 4) {
    sec = v.getUint32(0);
  } else if (data.length === 8) {
    sec = (v.getUint32(0) & 0x3) * 2 ** 32 + v.getUint32(4);
  } else if (data.length === 12) {
    const big = v.getBigInt64(4);
    if (big < 0n || big > BigInt(MAX_UINT32)) return 0;
    sec = Number(big);
  } else {
    return 0;
  }
  return sec >= 0 && sec <= MAX_UINT32 ? sec : 0;
}

const codec = new ExtensionCodec();
codec.register({
  type: -1,
  encode: () => null,
  decode: (data) => timestampSeconds(data),
});

export function readPkProgress(data: Uint8Array): PkProgress | { error: string } {
  let root: unknown;
  try {
    root = decode(data, { extensionCodec: codec });
  } catch {
    return { error: NOT_PK };
  }
  if (!Array.isArray(root) || root[0] !== 'PatternKeeperAndroid' || root[1] !== 'chart_progress') {
    return { error: NOT_PK };
  }
  const body: unknown = root[3];
  const raw: unknown = Array.isArray(body) ? body[3] : undefined;
  if (!Array.isArray(raw)) return { error: NOT_PK };
  const cells: PkProgress['cells'] = new Array(raw.length);
  let stitchedCount = 0;
  for (let i = 0; i < raw.length; i++) {
    const c: unknown = raw[i];
    if (!Array.isArray(c) || typeof c[1] !== 'boolean') return { error: NOT_PK };
    const stitched = c[1];
    const at = typeof c[0] === 'number' ? c[0] : 0;
    cells[i] = { stitched, at };
    if (stitched) stitchedCount++;
  }
  return { cells, stitchedCount };
}

export function alignPk(pk: PkProgress, chart: Chart): PkAlignment | { error: string } {
  const len = pk.cells.length;
  const widths: number[] = [];
  for (let w = chart.width; w <= len; w++) {
    if (len % w === 0 && len / w >= chart.height) widths.push(w);
  }
  if (widths.length === 0) return { error: NO_FIT };

  if (pk.stitchedCount === 0) {
    const w = widths[0];
    const h = len / w;
    return {
      width: w,
      height: h,
      dx: Math.floor((w - chart.width) / 2),
      dy: Math.floor((h - chart.height) / 2),
    };
  }

  const stitched: number[] = [];
  for (let i = 0; i < len; i++) if (pk.cells[i].stitched) stitched.push(i);

  const seen = new Uint32Array(chart.symbols.length);
  let stamp = 0;
  const scored: { score: number; a: PkAlignment }[] = [];

  for (const w of widths) {
    const h = len / w;
    const xs = new Int32Array(stitched.length);
    const ys = new Int32Array(stitched.length);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (let k = 0; k < stitched.length; k++) {
      const x = stitched[k] % w;
      const y = (stitched[k] - x) / w;
      xs[k] = x;
      ys[k] = y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    // chart origin inside the PK grid; every stitched cell must land inside the chart
    const dxLo = Math.max(0, maxX - chart.width + 1);
    const dxHi = Math.min(w - chart.width, minX);
    const dyLo = Math.max(0, maxY - chart.height + 1);
    const dyHi = Math.min(h - chart.height, minY);
    for (let dy = dyLo; dy <= dyHi; dy++) {
      for (let dx = dxLo; dx <= dxHi; dx++) {
        stamp++;
        let distinct = 0;
        for (let k = 0; k < xs.length; k++) {
          const s = chart.cells[(ys[k] - dy) * chart.width + (xs[k] - dx)];
          if (seen[s] !== stamp) {
            seen[s] = stamp;
            distinct++;
          }
        }
        scored.push({ score: distinct, a: { width: w, height: h, dx, dy } });
      }
    }
  }

  if (scored.length === 0) return { error: NO_FIT };
  let best = 0;
  for (let i = 1; i < scored.length; i++) if (scored[i].score < scored[best].score) best = i;
  let second = Infinity;
  for (let i = 0; i < scored.length; i++) {
    if (i !== best && scored[i].score < second) second = scored[i].score;
  }
  if (second < 1.3 * scored[best].score) return { error: NO_FIT };
  return scored[best].a;
}

export function pkToProgress(
  pk: PkProgress,
  chart: Chart,
  a: { width: number; dx: number; dy: number },
): { stitched: Uint8Array; markedAt: Uint32Array } {
  const size = chart.width * chart.height;
  const stitched = new Uint8Array(size);
  const markedAt = new Uint32Array(size);
  for (let i = 0; i < pk.cells.length; i++) {
    const c = pk.cells[i];
    if (!c.stitched) continue;
    const x = (i % a.width) - a.dx;
    const y = Math.floor(i / a.width) - a.dy;
    if (x < 0 || y < 0 || x >= chart.width || y >= chart.height) continue;
    const j = y * chart.width + x;
    stitched[j] = 1;
    markedAt[j] = c.at;
  }
  return { stitched, markedAt };
}
