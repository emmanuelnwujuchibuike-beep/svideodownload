import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

import { clearSessionMedia, getSessionMedia, pendingSessionMedia, warmSessionMedia } from "./session-media";

/*
  Owner 2026-12-16: "every media moved to private redownload again and make users wait as they watch 1 to 2 to 3 … they
  should warm up immediately they are moved to private … and as they watch the next one prefetch".
*/
const blob = (n: number) => new Blob([new Uint8Array(n)]);
/** A fetch the test finishes by hand, recording the order warms start in. */
function manual(started: string[], key: string) {
  let finish!: (b: Blob | null) => void;
  const fn = (signal: AbortSignal) => {
    started.push(key);
    return new Promise<Blob | null>((r) => {
      finish = r;
      signal.addEventListener("abort", () => r(null));
    });
  };
  return { fn, finish: (b: Blob | null) => finish(b) };
}
const tick = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => clearSessionMedia());

describe("Private media warms into memory, one at a time", () => {
  it("a warmed file is held, and the player waits for an in-flight warm instead of fetching again", async () => {
    const started: string[] = [];
    const a = manual(started, "a");
    warmSessionMedia("a", a.fn);
    const waiting = pendingSessionMedia("a");
    expect(waiting).not.toBeNull();
    a.finish(blob(10));
    expect((await waiting)?.size).toBe(10);
    expect(getSessionMedia("a")?.size).toBe(10);
    expect(pendingSessionMedia("a")).toBeNull();
  });

  it("one at a time, never twice for one file, and the one being opened jumps the line", async () => {
    const started: string[] = [];
    const a = manual(started, "a");
    const b = manual(started, "b");
    const c = manual(started, "c");
    warmSessionMedia("a", a.fn);
    warmSessionMedia("b", b.fn);
    warmSessionMedia("c", c.fn);
    warmSessionMedia("a", a.fn); // a second ask is ignored
    await tick();
    expect(started).toEqual(["a"]);
    void pendingSessionMedia("c"); // c is tapped while a downloads
    a.finish(blob(1));
    await tick();
    await tick();
    expect(started).toEqual(["a", "c"]);
  });

  it("teeth: a lock stops every warm, queued or running, and releases whoever waits", async () => {
    const started: string[] = [];
    const a = manual(started, "a");
    const b = manual(started, "b");
    warmSessionMedia("a", a.fn);
    warmSessionMedia("b", b.fn);
    const waitingB = pendingSessionMedia("b");
    await tick();
    clearSessionMedia();
    expect(await waitingB).toBeNull();
    await tick();
    expect(started).toEqual(["a"]);
    expect(getSessionMedia("a")).toBeNull();
  });
});

describe("wired where it matters", () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
  const client = read("features/history/private/client.ts");
  const player = read("features/downloads/download-player.tsx");
  const view = read("features/history/private/private-view.tsx");
  const ok = (c: string, p: string, v: string) =>
    // the device's own copy goes to memory as it is moved, before the device copy is deleted
    c.includes("if (file && file.size > 0) keepSessionMedia(key, file);") &&
    c.indexOf("keepSessionMedia(key, file)") < c.lastIndexOf("await Promise.all(gone.map((r) => wipeDevice(r)));") &&
    // from the member's private storage only, never the original link
    c.includes("const res = await fetchVaultCopy(rec, signal);") &&
    // the player waits for a warm, and warms the next two private items
    p.includes("(getSessionMedia(key) ?? (await pendingSessionMedia(key)))") &&
    p.includes("if (rec.private) return warmPrivate(rec);") &&
    p.includes("if (next?.private && after) void prefetchMedia(after);") &&
    // unlocking warms the first few
    v.includes("for (const r of records.slice(0, PRIVATE_WARM_FIRST)) warmPrivate(r);");
  it("is wired", () => {
    expect(ok(client, player, view)).toBe(true);
  });
  it("teeth: skipping private items in the player again, or no warm on move, fails", () => {
    expect(ok(client, player.replace("if (rec.private) return warmPrivate(rec);", "if (rec.private) return;"), view)).toBe(false);
    expect(ok(client.replace("if (file && file.size > 0) keepSessionMedia(key, file);", ""), player, view)).toBe(false);
    expect(ok(client, player.replace("(getSessionMedia(key) ?? (await pendingSessionMedia(key)))", "getSessionMedia(key)"), view)).toBe(false);
  });
});
