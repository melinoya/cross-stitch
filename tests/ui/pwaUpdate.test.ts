import { describe, expect, it, vi } from 'vitest';
import { type SwLike, type VisibilityLike, watchPwaUpdates } from '../../src/ui/pwaUpdate';

const makeSw = (controller: unknown, update = vi.fn().mockResolvedValue(undefined)) => {
  const listeners = new Set<() => void>();
  const sw: SwLike = {
    controller,
    addEventListener: (_t, fn) => listeners.add(fn),
    removeEventListener: (_t, fn) => listeners.delete(fn),
    getRegistration: async () => ({ update }),
  };
  return {
    sw,
    update,
    fireChange: () => listeners.forEach((fn) => fn()),
    listenerCount: () => listeners.size,
  };
}

const makeDoc = (initial: DocumentVisibilityState = 'visible') => {
  let state = initial;
  const listeners = new Set<() => void>();
  const doc: VisibilityLike = {
    get visibilityState() {
      return state;
    },
    addEventListener: (_t, fn) => listeners.add(fn),
    removeEventListener: (_t, fn) => listeners.delete(fn),
  };
  return {
    doc,
    setState: (next: DocumentVisibilityState) => {
      state = next;
      listeners.forEach((fn) => fn());
    },
    listenerCount: () => listeners.size,
  };
}

describe('watchPwaUpdates', () => {
  it('reloads at most once when a new service worker replaces an existing one', () => {
    const { sw, fireChange } = makeSw({ scriptURL: '/sw.js' });
    const reload = vi.fn();
    watchPwaUpdates(sw, undefined, reload);

    fireChange();
    fireChange();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload on the first install, then reloads on a later update', () => {
    const { sw, fireChange } = makeSw(null);
    const reload = vi.fn();
    watchPwaUpdates(sw, undefined, reload);

    fireChange();
    expect(reload).not.toHaveBeenCalled();

    fireChange();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('checks for a service worker update when returning to the foreground', async () => {
    const { sw, update } = makeSw({});
    const { doc, setState } = makeDoc('hidden');
    watchPwaUpdates(sw, doc, vi.fn());

    setState('hidden');
    await Promise.resolve();
    expect(update).not.toHaveBeenCalled();

    setState('visible');
    await Promise.resolve();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('ignores offline update errors and cleans up listeners on dispose', async () => {
    const update = vi.fn().mockRejectedValue(new Error('offline'));
    const { sw, listenerCount: swCount } = makeSw({}, update);
    const { doc, setState, listenerCount: docCount } = makeDoc('hidden');
    const dispose = watchPwaUpdates(sw, doc, vi.fn());

    setState('visible');
    await Promise.resolve();
    expect(update).toHaveBeenCalledTimes(1);

    dispose();
    expect(swCount()).toBe(0);
    expect(docCount()).toBe(0);
  });

  it('is a no-op when serviceWorker is unavailable', () => {
    const dispose = watchPwaUpdates(undefined, undefined, vi.fn());
    expect(() => dispose()).not.toThrow();
  });
});
