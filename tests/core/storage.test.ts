import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { applyMarks, createProgress } from '../../src/core/progress';
import {
  _resetDbForTests, deleteChart, findChartByHash, getChart, getPdf, listCharts, loadProgress,
  saveChart, saveProgress, sha256, updateChart, type StoredChart,
} from '../../src/core/storage';
import { createSaveScheduler } from '../../src/core/saveScheduler';

const stored: StoredChart = {
  id: 'c1', pdfHash: 'abc', createdAt: 1,
  chart: { title: 't', width: 2, height: 2, symbols: [''], cells: new Uint16Array(4), key: [] },
};

describe('storage', () => {
  beforeEach(async () => { await _resetDbForTests(); });

  it('round-trips chart and progress, deletes all', async () => {
    await saveChart(stored, new Blob(['pdf']));
    expect(await findChartByHash('abc')).toMatchObject({ id: 'c1' });
    expect(await findChartByHash('zzz')).toBeUndefined();
    expect(await getChart('c1')).toMatchObject({ id: 'c1', chart: { title: 't' } });
    expect(await getChart('nope')).toBeUndefined();
    const p = applyMarks(createProgress(10), [1, 2], true, 5);
    await saveProgress('c1', p);
    const q = await loadProgress('c1', 10);
    expect(q.count).toBe(2);
    expect(q.markedAt[1]).toBe(5);
    expect((await loadProgress('c1', 11)).count).toBe(0);
    expect((await loadProgress('nope', 3)).count).toBe(0);
    await deleteChart('c1');
    expect(await listCharts()).toEqual([]);
    expect((await loadProgress('c1', 10)).count).toBe(0);
  });

  it('updateChart replaces the chart record and keeps the pdf and progress', async () => {
    await saveChart(stored, new Blob(['pdf']));
    await saveProgress('c1', applyMarks(createProgress(4), [0], true, 1));
    const key = [{ symbol: 'ursa:A', brand: 'DMC', code: '310', name: 'Black' }];
    await updateChart({ ...stored, chart: { ...stored.chart, key } });
    expect((await getChart('c1'))?.chart.key).toEqual(key);
    expect(await (await getPdf('c1'))?.text()).toBe('pdf');
    expect(await listCharts()).toHaveLength(1);
    expect((await loadProgress('c1', 4)).count).toBe(1);
  });

  it('sha256 gives lowercase hex', async () => {
    expect(await sha256(new TextEncoder().encode('abc').buffer as ArrayBuffer))
      .toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});

describe('saveScheduler', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('flush saves immediately; timer saves after delay', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const s = createSaveScheduler(save);
    s.touch(); await s.flush();
    expect(save).toHaveBeenCalledTimes(1);
    await s.flush();
    expect(save).toHaveBeenCalledTimes(1);
    s.touch(); vi.advanceTimersByTime(400); await Promise.resolve();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('touch during a save triggers another save', async () => {
    let release!: () => void;
    const save = vi.fn()
      .mockImplementationOnce(() => new Promise<void>((r) => { release = r; }))
      .mockResolvedValue(undefined);
    const s = createSaveScheduler(save);
    s.touch(); vi.advanceTimersByTime(400);
    expect(save).toHaveBeenCalledTimes(1);
    s.touch();
    release();
    await s.flush();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('recovers after a failed save', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue(undefined);
    const s = createSaveScheduler(save);
    s.touch();
    await expect(s.flush()).rejects.toThrow('x');
    await s.flush();
    expect(save).toHaveBeenCalledTimes(2);
  });

  it('debounces touches', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const s = createSaveScheduler(save);
    s.touch();
    vi.advanceTimersByTime(300);
    s.touch();
    vi.advanceTimersByTime(399);
    expect(save).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('reports a failed timer save and retries', async () => {
    const save = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue(undefined);
    const onError = vi.fn();
    const s = createSaveScheduler(save, 400, onError);
    s.touch();
    await vi.advanceTimersByTimeAsync(400);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2000);
    expect(save).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(5000);
    expect(save).toHaveBeenCalledTimes(2);
  });
});

describe('saveScheduler dispose', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('cancels a pending timer and makes later touches and flushes no-ops', async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    const s = createSaveScheduler(save);
    s.touch();
    s.dispose();
    await vi.advanceTimersByTimeAsync(1000);
    s.touch();
    await s.flush();
    await vi.advanceTimersByTimeAsync(1000);
    expect(save).not.toHaveBeenCalled();
  });

  it('stops the retry loop after a failed save', async () => {
    const save = vi.fn().mockRejectedValue(new Error('boom'));
    const s = createSaveScheduler(save, 400, () => {});
    s.touch();
    await vi.advanceTimersByTimeAsync(400);
    expect(save).toHaveBeenCalledTimes(1);
    s.dispose();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(save).toHaveBeenCalledTimes(1);
  });
});
