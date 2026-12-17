/**
 * Secure key-value storage for the auth session.
 *
 * iOS Keychain / Android Keystore through expo-secure-store. A Supabase session
 * (access + refresh token + user) is often larger than SecureStore's ~2 KB per
 * value, so values are split into chunks: `<key>.n` holds the count and
 * `<key>.0…n-1` the pieces. Nothing here ever touches AsyncStorage.
 *
 * On web (the development preview only) there is no Keychain; the session lives
 * in the browser's localStorage, which is what supabase-js does on the website.
 */
import { Platform } from "react-native";

export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/** The minimal SecureStore surface we use (injectable for tests). */
export interface SecureBackend {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

export const CHUNK_SIZE = 1800;

/** SecureStore keys allow only [A-Za-z0-9._-]. */
export function safeKey(key: string): string {
  return key.replace(/[^A-Za-z0-9._-]/g, "_");
}

export function chunk(value: string, size = CHUNK_SIZE): string[] {
  if (value.length === 0) return [""];
  const out: string[] = [];
  for (let i = 0; i < value.length; i += size) out.push(value.slice(i, i + size));
  return out;
}

export function createChunkedStore(backend: SecureBackend, size = CHUNK_SIZE): KeyValueStore {
  async function count(base: string): Promise<number> {
    const raw = await backend.getItemAsync(`${base}.n`);
    const n = raw === null ? 0 : Number.parseInt(raw, 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  async function removeAll(base: string): Promise<void> {
    const n = await count(base);
    for (let i = 0; i < n; i++) await backend.deleteItemAsync(`${base}.${i}`);
    await backend.deleteItemAsync(`${base}.n`);
  }

  return {
    async getItem(key) {
      const base = safeKey(key);
      const n = await count(base);
      if (n === 0) return null;
      const parts: string[] = [];
      for (let i = 0; i < n; i++) {
        const part = await backend.getItemAsync(`${base}.${i}`);
        if (part === null) return null; // torn write → treat as signed out, never a corrupt session
        parts.push(part);
      }
      return parts.join("");
    },
    async setItem(key, value) {
      const base = safeKey(key);
      await removeAll(base);
      const parts = chunk(value, size);
      for (let i = 0; i < parts.length; i++) await backend.setItemAsync(`${base}.${i}`, parts[i] ?? "");
      await backend.setItemAsync(`${base}.n`, String(parts.length)); // count last: a half-written value reads as absent
    },
    async removeItem(key) {
      await removeAll(safeKey(key));
    },
  };
}

function webStore(): KeyValueStore {
  const ls = (): Storage | null => {
    try {
      return typeof window !== "undefined" ? window.localStorage : null;
    } catch {
      return null;
    }
  };
  return {
    async getItem(key) {
      return ls()?.getItem(key) ?? null;
    },
    async setItem(key, value) {
      ls()?.setItem(key, value);
    },
    async removeItem(key) {
      ls()?.removeItem(key);
    },
  };
}

let store: KeyValueStore | null = null;

export function secureStore(): KeyValueStore {
  if (store) return store;
  if (Platform.OS === "web") {
    store = webStore();
  } else {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const SecureStore = require("expo-secure-store") as typeof import("expo-secure-store");
    store = createChunkedStore({
      getItemAsync: (k) => SecureStore.getItemAsync(k),
      setItemAsync: (k, v) => SecureStore.setItemAsync(k, v, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }),
      deleteItemAsync: (k) => SecureStore.deleteItemAsync(k),
    });
  }
  return store;
}
