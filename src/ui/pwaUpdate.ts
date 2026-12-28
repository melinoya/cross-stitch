// Reloads the page once when a new service worker replaces an existing one,
// and checks for updates whenever the app returns to the foreground (important
// for standalone iOS/Android PWAs that stay open between sessions).

export interface SwLike {
  readonly controller: unknown;
  addEventListener(type: 'controllerchange', listener: () => void): void;
  removeEventListener(type: 'controllerchange', listener: () => void): void;
  getRegistration(): Promise<{ update(): Promise<unknown> } | undefined>;
}

export interface VisibilityLike {
  readonly visibilityState: DocumentVisibilityState;
  addEventListener(type: 'visibilitychange', listener: () => void): void;
  removeEventListener(type: 'visibilitychange', listener: () => void): void;
}

/**
 * Watches for service worker updates. Returns a cleanup function.
 * - First install (no previous controller): does not reload, arms future updates.
 * - Subsequent update (new SW takes control): calls `reload` at most once.
 * - Returning to foreground (`visibilityState === 'visible'`): asks the
 *   registration to check for a new service worker.
 */
export const watchPwaUpdates = (
  sw: SwLike | undefined = globalThis.navigator?.serviceWorker,
  doc: VisibilityLike | undefined = globalThis.document,
  reload: () => void = () => globalThis.location.reload(),
): (() => void) => {
  if (!sw) return () => {};
  let hadController = Boolean(sw.controller);
  let reloading = false;

  const onControllerChange = () => {
    if (!hadController) {
      hadController = true;
      return;
    }
    if (reloading) return;
    reloading = true;
    reload();
  };

  const onVisibilityChange = () => {
    if (doc?.visibilityState !== 'visible') return;
    sw.getRegistration()
      .then((reg) => reg?.update())
      .catch(() => {});
  };

  sw.addEventListener('controllerchange', onControllerChange);
  doc?.addEventListener('visibilitychange', onVisibilityChange);

  return () => {
    sw.removeEventListener('controllerchange', onControllerChange);
    doc?.removeEventListener('visibilitychange', onVisibilityChange);
  };
}
