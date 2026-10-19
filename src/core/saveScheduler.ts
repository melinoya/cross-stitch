export function createSaveScheduler(
  save: () => Promise<void>,
  delayMs = 400,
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

  return {
    touch() {
      dirty = true;
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        flush().catch(() => {});
      }, delayMs);
    },
    flush,
  };
}
