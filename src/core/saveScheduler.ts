const RETRY_MS = 2000;

export function createSaveScheduler(
  save: () => Promise<void>,
  delayMs = 400,
  onError?: (e: unknown) => void,
): { touch(): void; flush(): Promise<void>; dispose(): void } {
  let dirty = false;
  let disposed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let inflight: Promise<void> | null = null;

  const startSave = (): Promise<void> => {
    dirty = false;
    const run = (async () => {
      try {
        await save();
      } catch (e) {
        dirty = true; // retry on next touch/flush
        throw e;
      } finally {
        inflight = null;
      }
    })();
    inflight = run;
    return run;
  };

  const flush = async (): Promise<void> => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    while ((dirty && !disposed) || inflight) {
      if (inflight) await inflight;
      else await startSave();
    }
  };

  const arm = (ms: number): void => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      flush().catch((e) => {
        onError?.(e);
        if (dirty && timer === null && !disposed) arm(RETRY_MS);
      });
    }, ms);
  };

  return {
    touch() {
      if (disposed) return;
      dirty = true;
      arm(delayMs);
    },
    flush,
    /** Cancel any pending or retry timer; later touches and flushes do nothing. */
    dispose() {
      disposed = true;
      dirty = false;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
    },
  };
}
