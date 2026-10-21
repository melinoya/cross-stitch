// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { createProgress } from '../../src/core/progress';
import { _resetDbForTests, loadProgress } from '../../src/core/storage';
import type { Chart } from '../../src/core/types';
import { useChartSession } from '../../src/ui/useChartSession';

const chart: Chart = {
  title: 't', width: 3, height: 1, symbols: ['', 'courier:A', 'courier:B'], cells: Uint16Array.from([1, 2, 1]), key: [],
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const stored = async () => [...(await loadProgress('c1', 3)).stitched];

function mount() {
  const r = renderHook(() => useChartSession('c1', chart, createProgress(3)));
  act(() => r.result.current.tap(0, 0));
  act(() => r.result.current.setMode('mark'));
  return r;
}

describe('useChartSession saving', () => {
  beforeEach(async () => {
    await _resetDbForTests();
  });

  it('saves a mark within the debounce delay', async () => {
    const r = mount();
    act(() => r.result.current.tap(2, 0));
    expect(r.result.current.state.progress.count).toBe(1);
    await sleep(100);
    expect(await stored()).toEqual([0, 0, 0]); // not yet: debounced
    await sleep(450);
    expect(await stored()).toEqual([0, 0, 1]);
    r.unmount();
  });

  it('pagehide flushes without waiting for the timer', async () => {
    const r = mount();
    act(() => r.result.current.tap(0, 0));
    window.dispatchEvent(new Event('pagehide'));
    await sleep(50);
    expect(await stored()).toEqual([1, 0, 0]);
    r.unmount();
  });

  it('visibilitychange to hidden flushes', async () => {
    const r = mount();
    act(() => r.result.current.tap(2, 0));
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    await sleep(50);
    expect(await stored()).toEqual([0, 0, 1]);
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
    r.unmount();
  });

  it('unmount flushes', async () => {
    const r = mount();
    act(() => r.result.current.tap(0, 0));
    r.unmount();
    await sleep(50);
    expect(await stored()).toEqual([1, 0, 0]);
  });

  it('replace saves immediately', async () => {
    const r = mount();
    act(() => r.result.current.replace(Uint8Array.from([1, 1, 1]), new Uint32Array(3)));
    await sleep(50);
    expect(await stored()).toEqual([1, 1, 1]);
    r.unmount();
  });

  it('stopSaving makes later changes not reach storage', async () => {
    const r = mount();
    act(() => r.result.current.stopSaving());
    act(() => r.result.current.tap(0, 0));
    r.unmount();
    await sleep(500);
    expect(await stored()).toEqual([0, 0, 0]);
  });
});
