// Asks the browser not to evict our IndexedDB under storage pressure (iOS
// in particular). The result decides whether the list shows the export hint.
export type Persistence = 'granted' | 'denied' | 'unsupported';

type PersistApi = Partial<Pick<StorageManager, 'persist' | 'persisted'>>;

export async function requestPersistence(
  storage: PersistApi | null | undefined = globalThis.navigator?.storage,
): Promise<Persistence> {
  if (!storage?.persist) return 'unsupported';
  try {
    if (storage.persisted && (await storage.persisted())) return 'granted';
    return (await storage.persist()) ? 'granted' : 'denied';
  } catch {
    return 'unsupported';
  }
}
