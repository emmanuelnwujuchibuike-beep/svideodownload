import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/*
  Owner, 2026-11-01: "exclusive post of above 3 minutes still takes too long, exclusive post should upload fast without
  any round trip so it can carry large file like 20 minutes". A big video goes up in pieces, several at once, each
  retried on its own; the upload starts at pick and Post reuses it.
*/

const puts: { url: string; size: number }[] = [];
let failOnce = new Set<string>();
let failAlways = new Set<string>();
// a piece whose connection hangs: no progress, no error — it ends only when it is aborted
let hangOnce = new Set<string>();
// every piece takes this long (fake time) when set, so pieces overlap and the lanes can be counted
let pieceMs = 0;
let inFlight = 0;
let maxInFlight = 0;
vi.mock("@/lib/storage/client-upload", async (orig) => {
  const real = await orig<typeof import("@/lib/storage/client-upload")>();
  return {
    ...real,
    putSigned: vi.fn(async (url: string, data: Blob, _h: Record<string, string>, opts: { onProgress?: (f: number) => void; signal?: AbortSignal } = {}) => {
      if (failOnce.has(url) || failAlways.has(url)) {
        failOnce.delete(url);
        throw new real.UploadError("The upload was interrupted.", "put", 0, "NetworkError");
      }
      if (hangOnce.has(url)) {
        hangOnce.delete(url);
        await new Promise((_, reject) => opts.signal?.addEventListener("abort", () => reject(new real.UploadError("Upload cancelled.", "put", 0, "AbortError"))));
      }
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      if (pieceMs) await new Promise((r) => setTimeout(r, pieceMs));
      inFlight--;
      puts.push({ url, size: data.size });
      opts.onProgress?.(1);
    }),
  };
});

const calls: Record<string, unknown>[] = [];
beforeEach(() => {
  puts.length = 0;
  calls.length = 0;
  failOnce = new Set();
  hangOnce = new Set();
  failAlways = new Set();
  pieceMs = 0;
  inFlight = 0;
  maxInFlight = 0;
  vi.useFakeTimers();
  vi.stubGlobal("window", { setTimeout: (f: () => void, ms: number) => setTimeout(f, ms), clearTimeout, addEventListener: () => {}, removeEventListener: () => {} });
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: { body: string }) => {
      const body = JSON.parse(init.body) as Record<string, unknown>;
      calls.push({ url, ...body });
      if (url === "/api/sub/posts/upload") return new Response(JSON.stringify({ ok: true, key: "sub/me/one.mp4", uploadUrl: "https://r2/one" }));
      if (body.action === "start") {
        const n = Math.ceil((body.size as number) / (16 * 1024 * 1024));
        return new Response(JSON.stringify({ ok: true, key: "sub/me/big.mp4", uploadId: "U1", partBytes: 16 * 1024 * 1024, parts: Array.from({ length: n }, (_, i) => `https://r2/part${i + 1}`) }));
      }
      return new Response(JSON.stringify({ ok: true, key: "sub/me/big.mp4" }));
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

/** A file of `mb` megabytes without allocating them (slice + size are all the uploader reads). */
function bigFile(mb: number, name = "clip.mp4"): File {
  const size = mb * 1024 * 1024;
  return { name, type: "video/mp4", size, slice: (a: number, b: number) => ({ size: Math.max(0, Math.min(b, size) - a) }) } as unknown as File;
}

describe("an exclusive original goes up fast", () => {
  it("a big video goes in 16 MB pieces, every piece once, then the upload is finished", async () => {
    const { originalUpload } = await import("./sub-upload");
    const key = await originalUpload(bigFile(100), "video");
    expect(key).toBe("sub/me/big.mp4");
    expect(puts.map((p) => p.url).sort()).toEqual(["https://r2/part1", "https://r2/part2", "https://r2/part3", "https://r2/part4", "https://r2/part5", "https://r2/part6", "https://r2/part7"].sort());
    expect(puts.reduce((a, p) => a + p.size, 0)).toBe(100 * 1024 * 1024);
    expect(calls.at(-1)).toMatchObject({ action: "complete", key: "sub/me/big.mp4", uploadId: "U1", parts: 7 });
  });

  it("a dropped piece is sent again on its own — the others are not resent", async () => {
    const { originalUpload } = await import("./sub-upload");
    failOnce = new Set(["https://r2/part3"]);
    const done = originalUpload(bigFile(64), "video");
    await vi.runAllTimersAsync();
    await done;
    const counts = new Map<string, number>();
    for (const p of puts) counts.set(p.url, (counts.get(p.url) ?? 0) + 1);
    expect([...counts.values()].every((n) => n === 1)).toBe(true); // part3 succeeded once, after its retry
    expect(counts.size).toBe(4);
  });

  it("starts at pick; Post reuses that upload rather than sending the file twice (teeth: a second start would)", async () => {
    const { beginOriginalUpload, originalUpload } = await import("./sub-upload");
    const f = bigFile(64);
    beginOriginalUpload(f, "video");
    await vi.runAllTimersAsync();
    await originalUpload(f, "video");
    expect(calls.filter((c) => c.action === "start")).toHaveLength(1);
    expect(puts).toHaveLength(4);
  });

  it("a piece whose connection hangs is cut off and sent again — the upload never waits forever (owner: 'just stuck')", async () => {
    const { originalUpload, PART_STALL_MS } = await import("./sub-upload");
    hangOnce = new Set(["https://r2/part2"]);
    let key: string | null = null;
    void originalUpload(bigFile(64), "video").then((k) => (key = k));
    await vi.advanceTimersByTimeAsync(PART_STALL_MS - 1000);
    expect(key).toBeNull(); // still waiting on the hung piece
    await vi.advanceTimersByTimeAsync(5000); // the watchdog fires, the pause passes, the piece is resent
    expect(key).toBe("sub/me/big.mp4");
    expect(puts.filter((p) => p.url === "https://r2/part2")).toHaveLength(1);
  });

  it("two big videos share four connections, never eight (teeth: per-file lanes would open 8)", async () => {
    const { originalUpload, LANES } = await import("./sub-upload");
    pieceMs = 1000;
    const both = Promise.all([originalUpload(bigFile(128, "a.mp4"), "video"), originalUpload(bigFile(128, "b.mp4"), "video")]);
    await vi.runAllTimersAsync();
    await both;
    expect(puts).toHaveLength(16);
    expect(maxInFlight).toBe(LANES);
  });

  it("a piece that keeps failing ends in an error, not a frozen bar", async () => {
    const { originalUpload } = await import("./sub-upload");
    failAlways = new Set(["https://r2/part1"]);
    const done = originalUpload(bigFile(64), "video").then(() => "ok", (e: Error) => e.message);
    await vi.runAllTimersAsync();
    expect(await done).toMatch(/interrupted/);
    expect(calls.some((c) => c.action === "abort")).toBe(true);
    expect(calls.some((c) => c.action === "complete")).toBe(false);
  });

  it("a small file is still one request", async () => {
    const { originalUpload } = await import("./sub-upload");
    expect(await originalUpload(bigFile(5), "video")).toBe("sub/me/one.mp4");
    expect(puts).toEqual([{ url: "https://r2/one", size: 5 * 1024 * 1024 }]);
    expect(calls.some((c) => c.action === "start")).toBe(false);
  });
});

describe("the server side of pieces", () => {
  beforeEach(() => vi.useRealTimers());
  it("only the creator's own folder, a real video type, and at most 4 GB", async () => {
    vi.doMock("server-only", () => ({}));
    vi.doMock("@/lib/storage/r2", async (orig) => ({
      ...(await orig<typeof import("@/lib/storage/r2")>()),
      hasPrivateR2: true,
      startPrivateMultipart: vi.fn(async () => "UP"),
      presignPrivatePart: vi.fn(async (_k: string, _u: string, n: number) => `https://r2/p${n}`),
      completePrivateMultipart: vi.fn(async () => true),
      abortPrivateMultipart: vi.fn(async () => {}),
    }));
    const posts = await import("@/lib/sub/posts");
    const me = "00000000-0000-4000-8000-000000000001";
    const ok = await posts.subMultipartStart(me, "mp4", 40 * 1024 * 1024, "video/mp4");
    expect(ok.ok && ok.parts).toHaveLength(3);
    expect(ok.ok && ok.key).toMatch(new RegExp(`^sub/${me}/[0-9a-f-]{36}\\.mp4$`));
    expect((await posts.subMultipartStart(me, "exe", 10, "video/mp4")).ok).toBe(false);
    expect((await posts.subMultipartStart(me, "mp4", 5 * 1024 * 1024 * 1024, "video/mp4")).ok).toBe(false);
    // someone else's folder is refused
    expect((await posts.subMultipartComplete(me, "sub/00000000-0000-4000-8000-000000000002/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.mp4", "UP", 3)).ok).toBe(false);
    expect((await posts.subMultipartComplete(me, ok.ok ? ok.key : "", "UP", 3)).ok).toBe(true);
  });
});

describe("finishing a pieced upload (lib/storage/r2.ts)", () => {
  async function storage(listXml: string) {
    vi.useRealTimers();
    // the real module — the server test above replaced it for its own case
    vi.doUnmock("@/lib/storage/r2");
    vi.stubEnv("R2_ACCOUNT_ID", "acct");
    vi.stubEnv("R2_ACCESS_KEY_ID", "AKID");
    vi.stubEnv("R2_SECRET_ACCESS_KEY", "secret");
    vi.stubEnv("R2_BUCKET", "public-bucket");
    vi.stubEnv("R2_PUBLIC_BASE_URL", "https://media.example");
    vi.stubEnv("R2_PRIVATE_BUCKET", "private-bucket");
    const sent: { method: string; url: string; body?: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: { method?: string; body?: string } = {}) => {
        sent.push({ method: init.method ?? "GET", url, body: init.body });
        return new Response((init.method ?? "GET") === "GET" ? listXml : "<CompleteMultipartUploadResult/>");
      }),
    );
    vi.resetModules();
    const r2 = await import("@/lib/storage/r2");
    return { r2, sent };
  }
  afterEach(() => vi.unstubAllEnvs());

  const part = (n: number, etag: string) => `<Part><PartNumber>${n}</PartNumber><ETag>&quot;${etag}&quot;</ETag><Size>1</Size></Part>`;

  it("finishes from storage's own list of pieces, in order", async () => {
    const { r2, sent } = await storage(`<ListPartsResult>${part(2, "b")}${part(1, "a")}</ListPartsResult>`);
    expect(await r2.completePrivateMultipart("sub/me/x.mp4", "U1", 2)).toBe(true);
    const done = sent.find((s) => s.method === "POST")!;
    expect(done.url).toContain("/private-bucket/sub/me/x.mp4?uploadId=U1");
    expect(done.body).toBe("<CompleteMultipartUpload><Part><PartNumber>1</PartNumber><ETag>&quot;a&quot;</ETag></Part><Part><PartNumber>2</PartNumber><ETag>&quot;b&quot;</ETag></Part></CompleteMultipartUpload>");
  });

  it("has teeth: a missing piece is never finished into a broken file", async () => {
    const { r2, sent } = await storage(`<ListPartsResult>${part(1, "a")}${part(3, "c")}</ListPartsResult>`);
    expect(await r2.completePrivateMultipart("sub/me/x.mp4", "U1", 3)).toBe(false);
    expect(sent.some((s) => s.method === "POST")).toBe(false);
  });
});
