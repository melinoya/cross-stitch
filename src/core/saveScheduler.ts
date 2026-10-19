const RETRY_MS = 2000;

export function createSaveScheduler(
  save: () => Promise<void>,
  delayMs = 400,
  onError?: (e: unknown) => void,
): { touch(): void; flush(): Promise<void> } {
  let dirty = false;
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
    while (dirty || inflight) {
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
        if (dirty && timer === null) arm(RETRY_MS);
      });
    }, ms);
  };

  return {
    touch() {
      dirty = true;
      arm(delayMs);
    },
    flush,
  };
}
