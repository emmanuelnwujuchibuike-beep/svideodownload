import { describe, expect, it, vi } from "vitest";

import { chunk, createChunkedStore, safeKey, type SecureBackend } from "./secure-storage";

// vi.mock is hoisted above the imports by vitest.
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));

function memoryBackend(): SecureBackend & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    async getItemAsync(k) {
      return map.get(k) ?? null;
    },
    async setItemAsync(k, v) {
      if (!/^[A-Za-z0-9._-]+$/.test(k)) throw new Error(`invalid key ${k}`);
      if (v.length > 2048) throw new Error("value too large for SecureStore");
      map.set(k, v);
    },
    async deleteItemAsync(k) {
      map.delete(k);
    },
  };
}

describe("chunked secure storage", () => {
  it("round-trips a session larger than one SecureStore value", async () => {
    const backend = memoryBackend();
    const store = createChunkedStore(backend);
    const session = JSON.stringify({ access_token: "a".repeat(3000), refresh_token: "r".repeat(400), user: { id: "u" } });
    await store.setItem("sb-x-auth-token", session);
    expect(await store.getItem("sb-x-auth-token")).toBe(session);
    expect(Number(backend.map.get("sb-x-auth-token.n"))).toBeGreaterThan(1);
  });

  it("leaves no stale chunks when a value shrinks, and removes everything on sign-out", async () => {
    const backend = memoryBackend();
    const store = createChunkedStore(backend, 10);
    await store.setItem("k", "x".repeat(55));
    await store.setItem("k", "short");
    expect(await store.getItem("k")).toBe("short");
    expect([...backend.map.keys()].sort()).toEqual(["k.0", "k.n"]);
    await store.removeItem("k");
    expect(backend.map.size).toBe(0);
    expect(await store.getItem("k")).toBeNull();
  });

  it("reads a torn write as absent, never as a partial session", async () => {
    const backend = memoryBackend();
    const store = createChunkedStore(backend, 10);
    await store.setItem("k", "y".repeat(30));
    backend.map.delete("k.1");
    expect(await store.getItem("k")).toBeNull();
  });

  it("makes keys SecureStore accepts", () => {
    expect(safeKey("sb-abc:auth/token")).toBe("sb-abc_auth_token");
    expect(chunk("abcdef", 4)).toEqual(["abcd", "ef"]);
  });
});
