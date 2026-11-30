import { describe, expect, it } from 'vitest';
import { CHUNK_SIZE, type SecureKeyValueStore, createChunkedSecureStorage } from './secure-storage.ts';

/** An in-memory stand-in for expo-secure-store that enforces its key rules and size limit. */
function memoryStore() {
  const items = new Map<string, string>();
  const store: SecureKeyValueStore = {
    getItemAsync: async (key) => items.get(key) ?? null,
    setItemAsync: async (key, value) => {
      if (!/^[A-Za-z0-9._-]+$/.test(key)) throw new Error(`invalid key: ${key}`);
      if (new TextEncoder().encode(value).length > 2048) throw new Error(`value over 2048 bytes for ${key}`);
      items.set(key, value);
    },
    deleteItemAsync: async (key) => {
      items.delete(key);
    },
  };
  return { store, items };
}

const KEY = 'sb-127-auth-token';
const session = (length: number) => JSON.stringify({ access_token: 'x'.repeat(length) });

describe('chunked secure storage', () => {
  it('returns null for a key never written', async () => {
    const storage = createChunkedSecureStorage(memoryStore().store);
    expect(await storage.getItem(KEY)).toBeNull();
  });

  it.each([10, CHUNK_SIZE - 20, CHUNK_SIZE * 3 + 7])('round-trips a %i-character session', async (length) => {
    const storage = createChunkedSecureStorage(memoryStore().store);
    const value = session(length);
    await storage.setItem(KEY, value);
    expect(await storage.getItem(KEY)).toBe(value);
  });

  it('keeps every entry within the secure-storage limit', async () => {
    const { store, items } = memoryStore();
    await createChunkedSecureStorage(store).setItem(KEY, session(10_000));
    for (const value of items.values()) expect(value.length).toBeLessThanOrEqual(CHUNK_SIZE);
  });

  it('removes leftover chunks when a value gets shorter', async () => {
    const { store, items } = memoryStore();
    const storage = createChunkedSecureStorage(store);
    await storage.setItem(KEY, session(CHUNK_SIZE * 4));
    await storage.setItem(KEY, session(5));
    expect([...items.keys()].sort()).toEqual([`${KEY}.0`, `${KEY}.count`]);
    expect(await storage.getItem(KEY)).toBe(session(5));
  });

  it('removes every chunk on sign-out', async () => {
    const { store, items } = memoryStore();
    const storage = createChunkedSecureStorage(store);
    await storage.setItem(KEY, session(CHUNK_SIZE * 2));
    await storage.removeItem(KEY);
    expect(items.size).toBe(0);
    expect(await storage.getItem(KEY)).toBeNull();
  });

  it('treats a value with a missing chunk as gone, never half a session', async () => {
    const { store, items } = memoryStore();
    const storage = createChunkedSecureStorage(store);
    await storage.setItem(KEY, session(CHUNK_SIZE * 2));
    items.delete(`${KEY}.1`);
    expect(await storage.getItem(KEY)).toBeNull();
  });

  it('makes any key safe for secure storage', async () => {
    const { store } = memoryStore();
    const storage = createChunkedSecureStorage(store);
    await storage.setItem('sb:auth/token key', 'v');
    expect(await storage.getItem('sb:auth/token key')).toBe('v');
  });
});
