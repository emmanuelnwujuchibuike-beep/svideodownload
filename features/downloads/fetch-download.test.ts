import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/supabase/client-lazy", () => ({
  getClient: async () => ({ auth: { getSession: async () => ({ data: { session: sessionToken ? { access_token: sessionToken } : null } }) } }),
}));
let sessionToken: string | null = null;
/*
  The phone's signals, explicit (owner 2026-12-01: a MEMBER's download now carries them too — one "new account" per phone).
  The URL tests below run on a phone that reported none; the test at the end proves a member's request carries them.
*/
let signals: { deviceId: string | null; fingerprint: string | null } = { deviceId: null, fingerprint: null };
vi.mock("@/lib/security/device-signals", () => ({ deviceSignals: async () => ({ ...signals, details: {} }) }));

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { fetchDownload, fetchRecordMedia } from "@/features/downloads/fetch-download";
import { directDownloadBody, DOWNLOAD_ORIGIN } from "@/features/downloads/worker-direct";

/*
  2026-11-27 (owner): History's player, its preloads, the Continue Watching warm-up and Publish-as-sound fetched
  `/api/download` from VERCEL. That broke when the new DOWNLOAD_WORKER_URL lacked https:// ("old downloads in history
  failed to reload"), and before that it let a free visitor at the daily limit get the file from History — Vercel
  counts a guest by a different IP than the worker does, so the limit spent on one counter was fresh on the other.
*/
describe("history media goes through the download door (the worker), never a Vercel GET", () => {
  it("a record without its own file is POSTed to the worker, with the record id as the quota receipt", async () => {
    const calls: { u: string; init?: RequestInit }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      calls.push({ u, init });
      return new Response("bytes");
    }));
    const res = await fetchRecordMedia({ id: "rec-1", url: "https://x.com/a", formatId: "f1", kind: "video", title: "A" });
    expect(await res.text()).toBe("bytes");
    expect(calls.map((c) => c.u)).toEqual([`${DOWNLOAD_ORIGIN}/api/download`]);
    expect(JSON.parse(String(calls[0]!.init?.body))).toMatchObject({ url: "https://x.com/a", formatId: "f1", kind: "video", t: "rec-1" });
  });

  it("the daily limit's 429 comes back to the caller as a 429 (the player says so) — not retried, not bypassed", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      calls.push(u);
      return new Response(JSON.stringify({ error: "Daily limit reached. Upgrade to Pro to continue.", code: "RATE_LIMITED" }), {
        status: 429,
        headers: { "content-type": "application/json", "access-control-allow-origin": "https://frenzsave.com" },
      });
    }));
    const res = await fetchRecordMedia({ id: "rec-2", url: "https://x.com/b", formatId: "f", kind: "video" });
    expect(res.status).toBe(429);
    expect(calls).toEqual([`${DOWNLOAD_ORIGIN}/api/download`]);
    expect(calls.some((u) => u.startsWith("/api/download"))).toBe(false);
  });

  it("a record that names its own file (AI result, wallpaper, post) is fetched from it as-is", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      calls.push(u);
      return new Response("bytes");
    }));
    await fetchRecordMedia({ id: "r", url: "x", formatId: "frenz-ai", kind: "video", directUrl: "/api/ai/jobs/j/result?download=1&redirect=1" });
    expect(calls).toEqual(["/api/ai/jobs/j/result?download=1&redirect=1"]);
  });

  it("teeth: no history loader fetches the download route itself", () => {
    const strip = (p: string) => readFileSync(join(process.cwd(), p), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
    for (const file of ["features/downloads/download-player.tsx", "features/downloads/local-media.ts", "features/history/publish-sound-sheet.tsx"]) {
      const src = strip(file);
      expect(src, file).not.toMatch(/fetch\(\s*(rec\.directUrl\s*\|\|\s*)?downloadUrl\(/);
      expect(src, file).toContain("fetchRecordMedia(");
    }
  });
});

/**
 * FOT brief (owner, 2026-10-06): a download's bytes come from the worker
 * directly when the server hands out a ticket. Owner, 2026-10-08: a failure is
 * retried at the worker with a fresh ticket — never through the Vercel proxy.
 */

const TICKET = "https://worker.example/api/download/direct?ticket=abc";

function ticketResponse(url: unknown = TICKET): Response {
  return new Response(JSON.stringify({ url, expiresAt: "x" }), {
    status: 200,
    headers: { "content-type": "application/json", "x-frenz-direct": "1" },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  sessionToken = null;
});

/*
  2026-10-08: the default is now browser → worker in ONE request (no ticket,
  no Vercel). The ticket tests below describe the kill-switch path
  (NEXT_PUBLIC_DOWNLOAD_DIRECT=0), which must still never touch Vercel's proxy.
*/
describe("worker-direct (the default): one request to the worker, never Vercel", () => {
  const WORKER = `${DOWNLOAD_ORIGIN}/api/download`;

  it("POSTs the download as a CORS-simple text/plain body to the worker", async () => {
    const calls: { u: string; init?: RequestInit }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      calls.push({ u, init });
      return new Response("bytes");
    }));
    const res = await fetchDownload("/api/download?url=https%3A%2F%2Fx.com%2Fa&formatId=f1&kind=video&t=T1&hevc=1", new AbortController().signal);
    expect(await res.text()).toBe("bytes");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.u).toBe(WORKER);
    expect(calls[0]!.init?.method).toBe("POST");
    expect(calls[0]!.init?.headers).toEqual({ "Content-Type": "text/plain;charset=UTF-8" });
    expect(JSON.parse(String(calls[0]!.init?.body))).toEqual({ url: "https://x.com/a", formatId: "f1", kind: "video", t: "T1", hevc: true });
  });

  it("a signed-in member's token rides in the BODY, never the URL", async () => {
    sessionToken = "eyJ.member.token";
    const calls: { u: string; init?: RequestInit }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string, init?: RequestInit) => {
      calls.push({ u, init });
      return new Response("bytes");
    }));
    await fetchDownload("/api/download?url=u&formatId=f&kind=video", new AbortController().signal);
    expect(calls[0]!.u).not.toContain("token");
    expect(JSON.parse(String(calls[0]!.init?.body)).accessToken).toBe("eyJ.member.token");
  });

  it("worker unreachable (or a pre-direct worker mid-deploy): the ticket door — bytes still from the worker, never via the Vercel proxy", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      calls.push(u);
      if (u === WORKER) throw new TypeError("Failed to fetch");
      if (u === TICKET) return new Response("bytes");
      return ticketResponse();
    }));
    const res = await fetchDownload("/api/download?url=u&formatId=f", new AbortController().signal);
    expect(await res.text()).toBe("bytes");
    expect(calls).toEqual([WORKER, "/api/download?url=u&formatId=f&direct=1", TICKET]);
    expect(calls).not.toContain("/api/download?url=u&formatId=f");
  });

  it("a pre-direct worker's 403 (no CORS header) is recognised and routed to the ticket door", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      calls.push(u);
      if (u === WORKER) return new Response(JSON.stringify({ error: "Forbidden", code: "INTERNAL" }), { status: 403, headers: { "content-type": "application/json" } });
      if (u === TICKET) return new Response("bytes");
      return ticketResponse();
    }));
    const res = await fetchDownload("/api/download?url=u&formatId=f", new AbortController().signal);
    expect(await res.text()).toBe("bytes");
    expect(calls).toEqual([WORKER, "/api/download?url=u&formatId=f&direct=1", TICKET]);
  });

  it("our JSON refusal (429 daily cap) is returned as-is, not retried", async () => {
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async () => {
      n += 1;
      return new Response(JSON.stringify({ error: "Daily download limit reached" }), { status: 429, headers: { "content-type": "application/json" } });
    }));
    const res = await fetchDownload("/api/download?url=u&formatId=f", new AbortController().signal);
    expect(res.status).toBe(429);
    expect(n).toBe(1);
  });

  it("an ANONYMOUS reward download takes the ticket door (the reward is owned by the site's view of the IP)", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      calls.push(u);
      return u === TICKET ? new Response("bytes") : ticketResponse();
    }));
    await fetchDownload("/api/download?rewardToken=R&itemIndex=0&t=1", new AbortController().signal);
    expect(calls).toEqual(["/api/download?rewardToken=R&itemIndex=0&t=1&direct=1", TICKET]);
  });

  it("a SIGNED-IN reward download goes direct (owned by account, not IP)", async () => {
    sessionToken = "eyJ.member.token";
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      calls.push(u);
      return new Response("bytes");
    }));
    await fetchDownload("/api/download?rewardToken=R&itemIndex=0&t=1", new AbortController().signal);
    expect(calls).toEqual([WORKER]);
  });

  it("forwards only the manager's own parameters", () => {
    expect(directDownloadBody("/api/download?rewardToken=R&itemIndex=2&b=B&evil=1&direct=1", null)).toEqual({ rewardToken: "R", itemIndex: "2", b: "B" });
  });
});

describe("fetchDownload — the kill switch (NEXT_PUBLIC_DOWNLOAD_DIRECT=0), ticket path", () => {
  beforeEach(() => vi.stubEnv("NEXT_PUBLIC_DOWNLOAD_DIRECT", "0"));
  it("asks for a ticket and takes it straight to the worker", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      calls.push(u);
      return u === TICKET ? new Response("bytes") : ticketResponse();
    }));
    const res = await fetchDownload("/api/download?url=x&t=1", new AbortController().signal);
    expect(await res.text()).toBe("bytes");
    expect(calls).toEqual(["/api/download?url=x&t=1&direct=1", TICKET]);
  });

  it("a server with the switch off streams as before — one request, no second hop", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      calls.push(u);
      return new Response("bytes", { headers: { "content-type": "video/mp4" } });
    }));
    const res = await fetchDownload("/api/download?url=x", new AbortController().signal);
    expect(await res.text()).toBe("bytes");
    expect(calls).toHaveLength(1);
  });

  it("worker unreachable: ONE fresh ticket and the worker again — never the Vercel proxy (owner, 2026-10-08)", async () => {
    const calls: string[] = [];
    let workerTries = 0;
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      calls.push(u);
      if (u === TICKET) {
        workerTries += 1;
        if (workerTries === 1) throw new TypeError("Failed to fetch");
        return new Response("bytes");
      }
      return ticketResponse();
    }));
    const res = await fetchDownload("/api/download?url=x", new AbortController().signal);
    expect(await res.text()).toBe("bytes");
    expect(calls).toEqual(["/api/download?url=x&direct=1", TICKET, "/api/download?url=x&direct=1", TICKET]);
  });

  it("worker unreachable twice: an honest 503 JSON error, still no request without direct=1", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      calls.push(u);
      if (u === TICKET) throw new TypeError("Failed to fetch");
      return ticketResponse();
    }));
    const res = await fetchDownload("/api/download?url=x", new AbortController().signal);
    expect(res.status).toBe(503);
    expect((await res.json()).code).toBe("DOWNLOAD_FAILED");
    expect(calls.filter((u) => u === "/api/download?url=x")).toHaveLength(0);
  });

  it("never follows a ticket that is not https", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      calls.push(u);
      return ticketResponse("javascript:alert(1)");
    }));
    const res = await fetchDownload("/api/download?url=x", new AbortController().signal);
    expect(res.status).toBe(503);
    expect(calls.every((u) => u === "/api/download?url=x&direct=1")).toBe(true);
  });

  it("passes a refusal (429) straight back for its own message", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "Daily download limit reached" }), { status: 429 })));
    const res = await fetchDownload("/api/download?url=x", new AbortController().signal);
    expect(res.status).toBe(429);
  });

  it("leaves a same-origin wallpaper path alone", async () => {
    const calls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (u: string) => {
      calls.push(u);
      return new Response("img");
    }));
    await fetchDownload("/api/wallpaper?id=a&dl=1", new AbortController().signal);
    expect(calls).toEqual(["/api/wallpaper?id=a&dl=1"]);
  });
});

describe("a broken direct door gets one more ticket, never Vercel", () => {
  beforeEach(() => vi.stubEnv("NEXT_PUBLIC_DOWNLOAD_DIRECT", "0"));
  it("a 404 / gateway page from the worker is retried once with a fresh ticket", async () => {
    for (const bad of [
      new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } }),
      new Response("<html>502</html>", { status: 502, headers: { "content-type": "text/html" } }),
    ]) {
      const calls: string[] = [];
      let n = 0;
      vi.stubGlobal("fetch", vi.fn(async (u: string) => {
        calls.push(u);
        if (u === TICKET) return n++ === 0 ? bad : new Response("bytes");
        return ticketResponse();
      }));
      const res = await fetchDownload("/api/download?url=x", new AbortController().signal);
      expect(await res.text()).toBe("bytes");
      expect(calls).toHaveLength(4);
      expect(calls).not.toContain("/api/download?url=x");
    }
  });

  it("our own JSON refusal from the worker is shown, not retried through Vercel", async () => {
    vi.stubGlobal("fetch", vi.fn(async (u: string) =>
      u === TICKET
        ? new Response(JSON.stringify({ error: "too large", code: "FILE_TOO_LARGE" }), { status: 413, headers: { "content-type": "application/json" } })
        : ticketResponse(),
    ));
    const res = await fetchDownload("/api/download?url=x", new AbortController().signal);
    expect(res.status).toBe(413);
  });
});

describe("owner 2026-12-01: a member's download names the phone (one new account per phone)", () => {
  afterEach(() => {
    signals = { deviceId: null, fingerprint: null };
  });
  it("the device id and fingerprint ride on a signed-in member's download too", async () => {
    signals = { deviceId: "DEV1", fingerprint: "FP1" };
    const { withDevice } = await import("@/features/downloads/fetch-download");
    expect(await withDevice("/api/download?url=x")).toBe("/api/download?url=x&d=DEV1&f=FP1");
    // never twice
    expect(await withDevice("/api/download?url=x&d=DEV1&f=FP1")).toBe("/api/download?url=x&d=DEV1&f=FP1");
  });
});

/*
  Owner, 2026-12-14: "member should never have to download again, even snapchat". A signed-in member's history media
  comes from the copy the worker kept (lib/vault/vault.ts) before the original link — which a Snapchat story outlives
  by a day at most.
*/
describe("a member's history media comes from their vault first", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
    delete (globalThis as { document?: unknown }).document;
  });
  const asMember = () => {
    (globalThis as { document?: unknown }).document = { cookie: "sb-proj-auth-token=x" };
  };

  it("the kept copy is used, and the original link is never asked", async () => {
    asMember();
    const calls: string[] = [];
    globalThis.fetch = (async (u: string) => {
      calls.push(u);
      if (u.startsWith("/api/vault?")) return new Response(JSON.stringify({ url: "https://r2.example/vault/k?sig" }), { status: 200 });
      return new Response("bytes", { status: 200 });
    }) as typeof fetch;
    const res = await fetchRecordMedia({ id: "r", url: "https://www.snapchat.com/add/x", formatId: "snap-abc", kind: "video" });
    expect(await res.text()).toBe("bytes");
    expect(calls[0]).toBe("/api/vault?url=https%3A%2F%2Fwww.snapchat.com%2Fadd%2Fx&formatId=snap-abc&kind=video");
    expect(calls).toEqual([calls[0], "https://r2.example/vault/k?sig"]);
  });

  it("teeth: nothing kept falls back to the original link through the worker", async () => {
    asMember();
    const calls: string[] = [];
    globalThis.fetch = (async (u: string) => {
      calls.push(u);
      if (u.startsWith("/api/vault?")) return new Response(JSON.stringify({ error: "Not kept." }), { status: 404 });
      return new Response("bytes", { status: 200 });
    }) as typeof fetch;
    await fetchRecordMedia({ id: "r", url: "https://x.com/a", formatId: "f1", kind: "video" });
    expect(calls.at(-1)).toBe(`${DOWNLOAD_ORIGIN}/api/download`);
  });

  it("teeth: a guest never asks the vault", async () => {
    (globalThis as { document?: unknown }).document = { cookie: "" };
    const calls: string[] = [];
    globalThis.fetch = (async (u: string) => {
      calls.push(u);
      return new Response("bytes", { status: 200 });
    }) as typeof fetch;
    await fetchRecordMedia({ id: "r", url: "https://x.com/a", formatId: "f1", kind: "video" });
    expect(calls.some((u) => u.startsWith("/api/vault"))).toBe(false);
  });
});
