/**
 * Keeps the Supabase session in the phone's secure storage (Android Keystore,
 * iOS Keychain) instead of plain app storage.
 *
 * A session is a few kilobytes, more than one secure-storage entry should hold
 * (Expo warns above 2048 bytes), so each value is split into chunks:
 *   <key>.count = "3", <key>.0, <key>.1, <key>.2
 */

/** The part of expo-secure-store this needs, so tests can pass a stand-in. */
export interface SecureKeyValueStore {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

/** The storage interface supabase-js expects. */
export interface SessionStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/** Characters per chunk. Session JSON is ASCII, so this stays under 2048 bytes. */
export const CHUNK_SIZE = 1800;

/** Secure-storage keys may only use letters, digits, ".", "-" and "_". */
function safeKey(key: string): string {
  return key.replace(/[^A-Za-z0-9._-]/g, '_');
}

export function createChunkedSecureStorage(store: SecureKeyValueStore): SessionStorage {
  const countKey = (key: string) => `${safeKey(key)}.count`;
  const chunkKey = (key: string, i: number) => `${safeKey(key)}.${i}`;

  async function chunkCount(key: string): Promise<number> {
    const raw = await store.getItemAsync(countKey(key));
    const count = raw === null ? 0 : Number.parseInt(raw, 10);
    return Number.isInteger(count) && count > 0 ? count : 0;
  }

  async function removeChunks(key: string, from: number, to: number) {
    for (let i = from; i < to; i += 1) await store.deleteItemAsync(chunkKey(key, i));
  }

  return {
    async getItem(key) {
      const count = await chunkCount(key);
      if (count === 0) return null;
      const chunks: string[] = [];
      for (let i = 0; i < count; i += 1) {
        const chunk = await store.getItemAsync(chunkKey(key, i));
        // A chunk went missing: treat the whole value as gone rather than return half of it.
        if (chunk === null) return null;
        chunks.push(chunk);
      }
      return chunks.join('');
    },

    async setItem(key, value) {
      const previous = await chunkCount(key);
      const count = Math.max(1, Math.ceil(value.length / CHUNK_SIZE));
      for (let i = 0; i < count; i += 1) {
        await store.setItemAsync(chunkKey(key, i), value.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE));
      }
      await store.setItemAsync(countKey(key), String(count));
      // A shorter value leaves chunks from the longer one behind; remove them.
      await removeChunks(key, count, previous);
    },

    async removeItem(key) {
      const count = await chunkCount(key);
      await store.deleteItemAsync(countKey(key));
      await removeChunks(key, 0, count);
    },
  };
}
