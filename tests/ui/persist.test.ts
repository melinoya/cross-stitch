import { describe, expect, it } from 'vitest';
import { requestPersistence } from '../../src/ui/persist';

describe('requestPersistence', () => {
  it('is denied when the browser refuses', async () => {
    expect(await requestPersistence({ persist: async () => false, persisted: async () => false })).toBe('denied');
  });

  it('is granted when persist() agrees', async () => {
    expect(await requestPersistence({ persist: async () => true, persisted: async () => false })).toBe('granted');
  });

  it('is granted without asking again when already persisted', async () => {
    let asked = false;
    const storage = {
      persist: async () => ((asked = true), false),
      persisted: async () => true,
    };
    expect(await requestPersistence(storage)).toBe('granted');
    expect(asked).toBe(false);
  });

  it('is unsupported without storage or persist, or when it throws', async () => {
    expect(await requestPersistence(null)).toBe('unsupported');
    expect(await requestPersistence({})).toBe('unsupported');
    expect(
      await requestPersistence({
        persist: async () => {
          throw new Error('no');
        },
      }),
    ).toBe('unsupported');
  });

  it('asks persist() when persisted() is missing', async () => {
    expect(await requestPersistence({ persist: async () => true })).toBe('granted');
  });
});
