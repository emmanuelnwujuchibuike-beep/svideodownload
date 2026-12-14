import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/storage/r2", () => ({
  abortPrivateMultipart: vi.fn(),
  completePrivateMultipart: vi.fn(),
  deletePrivate: vi.fn(),
  hasPrivateR2: true,
  listPrivatePrefix: vi.fn(),
  putPrivatePart: vi.fn(),
  startPrivateMultipart: vi.fn(),
}));

const { teeIntoVault, vaultKey, vaultFolder } = await import("./vault");
type Io = Parameters<typeof teeIntoVault>[3];

/*
  Owner, 2026-12-14: "member should never have to download again, even snapchat, the media shouldnt expire on the
  server and device". The worker copies a member's download into their vault as it streams to the phone.
*/

const USER = "5b0c3d8e-1f2a-4b5c-9d6e-7f8091a2b3c4";

function source(chunks: number[][], failAt?: number): ReadableStream<Uint8Array> {
  let i = 0;
  return new ReadableStream<Uint8Array>({
    pull(c) {
      if (failAt !== undefined && i === failAt) return c.error(new Error("source broke"));
      if (i >= chunks.length) return c.close();
      c.enqueue(new Uint8Array(chunks[i++]!));
    },
  });
}

async function readAll(s: ReadableStream<Uint8Array>): Promise<number[]> {
  const out: number[] = [];
  const r = s.getReader();
  for (;;) {
    const { done, value } = await r.read();
    if (done) return out;
    out.push(...value);
  }
}

function fakeIo(opts: { refusePart?: number; failStart?: boolean } = {}) {
  const parts = new Map<number, number[]>();
  const log: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const io: Io = {
    start: async () => {
      log.push("start");
      if (opts.failStart) throw new Error("no storage");
      return "up-1";
    },
    put: async (_k, _id, n, bytes) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 2));
      inFlight--;
      if (n === opts.refusePart) return false;
      parts.set(n, [...bytes]);
      return true;
    },
    complete: async (_k, _id, n) => {
      log.push(`complete:${n}`);
      return parts.size === n;
    },
    abort: async () => {
      log.push("abort");
    },
  };
  const stored = () => [...parts.keys()].sort((a, b) => a - b).flatMap((n) => parts.get(n)!);
  return { io, log, stored, maxInFlight: () => maxInFlight };
}

const settle = () => new Promise((r) => setTimeout(r, 30));
const bytes = (n: number, from = 0) => Array.from({ length: n }, (_, i) => (from + i) % 251);

describe("the member's download vault", () => {
  it("the phone gets every byte, and the vault gets the same bytes in pieces", async () => {
    const f = fakeIo();
    const chunks = [bytes(7), bytes(7, 7), bytes(7, 14), bytes(3, 21)];
    const got = await readAll(teeIntoVault(source(chunks), "k", "video/mp4", f.io, 10));
    await settle();
    expect(got).toEqual(chunks.flat());
    expect(f.stored()).toEqual(chunks.flat());
    // 7+7 → piece 1 (14), 7+3 → piece 2 (10)
    expect(f.log).toEqual(["start", "complete:2"]);
    // never more than one piece sending at once: memory stays bounded however big the file
    expect(f.maxInFlight()).toBe(1);
  });

  it("teeth: storage refusing a piece never touches the phone's file — the copy is abandoned", async () => {
    const f = fakeIo({ refusePart: 1 });
    const chunks = [bytes(12), bytes(12, 12), bytes(5, 24)];
    expect(await readAll(teeIntoVault(source(chunks), "k", "video/mp4", f.io, 10))).toEqual(chunks.flat());
    await settle();
    expect(f.log).toContain("abort");
    expect(f.log.some((l) => l.startsWith("complete"))).toBe(false);
  });

  it("teeth: no storage at all still streams the whole file", async () => {
    const f = fakeIo({ failStart: true });
    const chunks = [bytes(20), bytes(20, 20)];
    expect(await readAll(teeIntoVault(source(chunks), "k", "video/mp4", f.io, 10))).toEqual(chunks.flat());
    await settle();
    expect(f.log.some((l) => l.startsWith("complete"))).toBe(false);
  });

  it("teeth: a phone that hangs up leaves no half file in the vault", async () => {
    const f = fakeIo();
    const s = teeIntoVault(source([bytes(12), bytes(12), bytes(12)]), "k", "video/mp4", f.io, 10);
    const r = s.getReader();
    await r.read();
    await r.cancel();
    await settle();
    expect(f.log).toContain("abort");
    expect(f.log.some((l) => l.startsWith("complete"))).toBe(false);
  });

  it("teeth: a source that breaks mid-file fails the phone's stream and keeps nothing", async () => {
    const f = fakeIo();
    await expect(readAll(teeIntoVault(source([bytes(12), bytes(12)], 1), "k", "video/mp4", f.io, 10))).rejects.toThrow("source broke");
    await settle();
    expect(f.log).toContain("abort");
    expect(f.log.some((l) => l.startsWith("complete"))).toBe(false);
  });

  it("one key per member and download — the same download overwrites, another member never shares it", () => {
    const a = vaultKey(USER, "https://www.snapchat.com/add/x", "snap-abc", "video");
    expect(a).toBe(vaultKey(USER, "https://www.snapchat.com/add/x", "snap-abc", "video"));
    expect(a.startsWith(vaultFolder(USER))).toBe(true);
    expect(a).not.toBe(vaultKey(USER, "https://www.snapchat.com/add/x", "snap-def", "video"));
    expect(a).not.toBe(vaultKey("00000000-0000-4000-8000-000000000000", "https://www.snapchat.com/add/x", "snap-abc", "video"));
  });

  it("teeth: a folder is only ever a real user id", () => {
    for (const bad of ["", "../other", "abc", `${USER}/..`]) expect(() => vaultFolder(bad), bad).toThrow();
  });
});
