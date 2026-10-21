import { describe, it, expect } from 'vitest';
import { exportProgress, importProgress, progressFileName } from '../../src/core/progressFile';
import { createProgress } from '../../src/core/progress';
import type { Chart } from '../../src/core/types';

function stub(width: number, height: number, title = 'Схема'): Chart {
  return { title, width, height, symbols: [''], cells: new Uint16Array(width * height), key: [] };
}
const text = (b: Blob) => b.text();
const blobOf = (s: string) => new Blob([s], { type: 'application/json' });

describe('progress file', () => {
  it('round-trips a 386x500 chart', async () => {
    const chart = stub(386, 500);
    const size = 386 * 500;
    const stitched = new Uint8Array(size);
    const markedAt = new Uint32Array(size);
    for (const i of [0, 1, 7, 8, 9, 385, 100000, size - 1]) {
      stitched[i] = 1;
      markedAt[i] = 1_700_000_000 + i;
    }
    markedAt[3] = 0;
    const p = createProgress(size, stitched, markedAt);
    const blob = exportProgress(chart, p);
    expect(blob.type).toBe('application/json');
    const r = await importProgress(blob, chart);
    if ('error' in r) throw new Error(r.error);
    expect(r.stitched).toEqual(p.stitched);
    expect(r.markedAt).toEqual(p.markedAt);
  });

  it('writes the documented format', async () => {
    const chart = stub(3, 3, 'T');
    const stitched = new Uint8Array(9);
    stitched[0] = 1;
    stitched[8] = 1;
    const markedAt = new Uint32Array(9);
    markedAt[0] = 1;
    const p = createProgress(9, stitched, markedAt);
    const j = JSON.parse(await text(exportProgress(chart, p)));
    expect(j.app).toBe('krestik-progress');
    expect(j.version).toBe(1);
    expect(j.chart).toEqual({ title: 'T', width: 3, height: 3 });
    expect(atob(j.stitched)).toBe(String.fromCharCode(0x01, 0x01));
    expect(atob(j.markedAt).length).toBe(36);
  });

  it('rejects another chart size', async () => {
    const blob = exportProgress(stub(320, 400), createProgress(320 * 400));
    expect(await importProgress(blob, stub(386, 500))).toEqual({
      error: 'Файл прогресса от другой схемы (320×400), а эта 386×500',
    });
  });

  it('accepts a renamed chart of the same size', async () => {
    const blob = exportProgress(stub(4, 4, 'Старое'), createProgress(16));
    expect('error' in (await importProgress(blob, stub(4, 4, 'Новое')))).toBe(false);
  });

  it("returns the file's chart title", async () => {
    const blob = exportProgress(stub(4, 4, 'Старое'), createProgress(16));
    const r = await importProgress(blob, stub(4, 4, 'Новое'));
    if ('error' in r) throw new Error(r.error);
    expect(r.title).toBe('Старое');
  });

  it('returns an empty title when the file has none', async () => {
    const chart = stub(4, 4);
    const good = JSON.parse(await text(exportProgress(chart, createProgress(16))));
    const r = await importProgress(blobOf(JSON.stringify({ ...good, chart: { width: 4, height: 4 } })), chart);
    if ('error' in r) throw new Error(r.error);
    expect(r.title).toBe('');
  });

  it('returns an error for garbage', async () => {
    const e = { error: 'Файл не похож на файл прогресса Крестика' };
    const chart = stub(4, 4);
    expect(await importProgress(blobOf('not json {'), chart)).toEqual(e);
    expect(await importProgress(blobOf('null'), chart)).toEqual(e);
    expect(await importProgress(blobOf('{"app":"other"}'), chart)).toEqual(e);
    const good = JSON.parse(await text(exportProgress(chart, createProgress(16))));
    expect(await importProgress(blobOf(JSON.stringify({ ...good, stitched: 'AAAAAAAA' })), chart)).toEqual(e);
    expect(await importProgress(blobOf(JSON.stringify({ ...good, markedAt: '!!!' })), chart)).toEqual(e);
    expect(await importProgress(blobOf(JSON.stringify({ ...good, markedAt: undefined })), chart)).toEqual(e);
    expect(await importProgress(blobOf(JSON.stringify({ ...good, chart: undefined })), chart)).toEqual(e);
  });

  it('rejects a newer version', async () => {
    const chart = stub(4, 4);
    const good = JSON.parse(await text(exportProgress(chart, createProgress(16))));
    expect(await importProgress(blobOf(JSON.stringify({ ...good, version: 2 })), chart)).toEqual({
      error: 'Файл прогресса от более новой версии приложения',
    });
  });

  it('builds a file name', () => {
    expect(progressFileName(stub(1, 1, 'What: Dwells/1?'), new Date(2026, 0, 5, 23, 30))).toBe(
      'What Dwells1 2026-01-05.krestik.json',
    );
  });
});
