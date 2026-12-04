import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GUEST_SIGN_IN_EVENT, guestLockedToday, guestMustSignIn, markGuestLocked, recordGuestDownload, requestGuestSignIn } from "@/lib/downloads/guest-gate";

/*
  Owner, 2026-11-27: "make anonymous users see a sign in prompt … after the 1st download so they have to sign in or
  login to continue." One free download for a guest; the next one waits for an account.
*/

let cookie = "";
let store: Record<string, string> = {};
const events: string[] = [];

beforeEach(() => {
  cookie = "";
  store = {};
  events.length = 0;
  vi.stubGlobal("document", {
    get cookie() {
      return cookie;
    },
  });
  vi.stubGlobal("window", {
    localStorage: {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => void (store[k] = v),
    },
    dispatchEvent: (e: Event) => void events.push(e.type),
  });
});
afterEach(() => vi.unstubAllGlobals());

const MEMBER = "sb-abcdefgh-auth-token=base64-xyz";

describe("a guest's second download asks them to sign up", () => {
  it("the first download is free", () => {
    expect(guestMustSignIn()).toBe(false);
  });

  it("after one completed download, the next one must wait for an account", () => {
    recordGuestDownload();
    expect(guestMustSignIn()).toBe(true);
  });

  it("a guest who downloaded before this shipped (History only) is asked too", () => {
    expect(guestMustSignIn({ completedInHistory: 1 })).toBe(true);
    expect(guestMustSignIn({ completedInHistory: 0 })).toBe(false);
  });

  it("the other files of the FIRST batch are the same download — not refused mid-batch", () => {
    recordGuestDownload("batch-1");
    expect(guestMustSignIn({ batchId: "batch-1", completedInHistory: 1 })).toBe(false);
    // teeth: a different batch, or no batch, is a second download
    expect(guestMustSignIn({ batchId: "batch-2" })).toBe(true);
    expect(guestMustSignIn()).toBe(true);
  });

  it("a member is never asked, and a member's download is not counted as a guest's", () => {
    cookie = MEMBER;
    recordGuestDownload();
    expect(store).toEqual({});
    expect(guestMustSignIn({ completedInHistory: 50 })).toBe(false);
  });

  it("signing out makes them a guest again — with their downloads already counted", () => {
    cookie = MEMBER;
    expect(guestMustSignIn({ completedInHistory: 3 })).toBe(false);
    cookie = "";
    expect(guestMustSignIn({ completedInHistory: 3 })).toBe(true);
  });

  it("blocked storage fails OPEN for a first-ever visitor (no crash, no refusal)", () => {
    vi.stubGlobal("window", {
      localStorage: {
        getItem: () => {
          throw new Error("SecurityError");
        },
        setItem: () => {
          throw new Error("SecurityError");
        },
      },
      dispatchEvent: () => true,
    });
    expect(() => recordGuestDownload()).not.toThrow();
    expect(guestMustSignIn()).toBe(false);
  });

  it("requestGuestSignIn fires the event the app shell listens for", () => {
    requestGuestSignIn();
    expect(events).toEqual([GUEST_SIGN_IN_EVENT]);
  });
});

describe("wired where every download passes", () => {
  const code = (p: string) => readFileSync(join(process.cwd(), p), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  it("startDownload refuses, and only a COMPLETED download is counted", () => {
    const m = code("features/downloads/manager.ts");
    const start = m.slice(m.indexOf("export function startDownload("));
    expect(start.slice(0, start.indexOf("const id = crypto.randomUUID()"))).toContain("if (guestSignInRequired(input.batchId)) return null;");
    expect(m).toContain("recordGuestDownload(task.batchId);");
    // teeth: counted right after the completed record, never in the failure path
    const done = m.indexOf("recordGuestDownload(task.batchId);");
    expect(m.lastIndexOf("addDownload({", done)).toBeGreaterThan(-1);
    expect(m.slice(m.lastIndexOf("addDownload({", done), done)).not.toContain('status: "failed"');
  });

  it("every screen asks BEFORE a reward ad, and the prompt is mounted app-wide", () => {
    for (const f of ["features/downloader/preview-card.tsx", "features/downloads/download-box.tsx", "features/history/use-gated-retry.ts", "features/downloader/multi-link/multi-link-panel.tsx"]) {
      expect(code(f), f).toContain("if (guestSignInRequired()) return;");
    }
    const pc = code("features/downloader/preview-card.tsx");
    const fn = pc.slice(pc.indexOf("const startDownload = (formatId: string, kind: MediaKind) => {"));
    expect(fn.indexOf("guestSignInRequired()")).toBeLessThan(fn.indexOf("rewardAdsFor("));
    expect(code("features/app-shell/deferred-shell.tsx")).toContain("<GuestSignInTrigger />");
  });

  it("the prompt says what the owner wrote, and signs in right there with the way back (owner 2026-11-28)", () => {
    const p = readFileSync(join(process.cwd(), "features/downloads/guest-sign-in-prompt.tsx"), "utf8");
    // the download sheet's own words are its defaults (the same sheet asks a referred advertiser to sign in, 2026-11-29)
    expect(p).toContain('title = "Sign up to keep downloading",');
    expect(p).toContain('body = "Sign up so you don\u2019t lose your downloads across devices, and use other features with faster repeated downloads.",');
    // the /login buttons themselves, in the sheet — not links to another page
    expect(p).toContain("<AuthPanel next={here} showX={showX} />");
    expect(p).not.toContain("/login?next=");
    expect(p).not.toMatch(/>s*Log ins*</);
    // X only on the same answer /login uses, and that route is declared
    expect(p).toContain('fetch("/api/auth/providers"');
    expect(readFileSync(join(process.cwd(), "app/api/auth/providers/route.ts"), "utf8")).toContain("oauthButtons()");
  });
});

describe("owner 2026-12-04: a guest the SERVER refused is asked at once on the next tap (34 refused retries)", () => {
  const NOW = Date.parse("2026-12-04T10:00:00Z");
  it("a fresh-looking browser the server locked: the next tap asks to sign in, with no download finished here", () => {
    expect(guestMustSignIn()).toBe(false);
    markGuestLocked(NOW);
    expect(guestLockedToday(NOW)).toBe(true);
    vi.setSystemTime(NOW);
    expect(guestMustSignIn()).toBe(true);
    vi.useRealTimers();
  });
  it("the lock lasts the UTC day only, and a signed-in member is never asked", () => {
    markGuestLocked(NOW);
    expect(guestLockedToday(NOW + 86_400_000)).toBe(false);
    cookie = "sb-abc-auth-token=x";
    expect(guestMustSignIn()).toBe(false);
  });
  it("the manager remembers the refusal, and the prompt opens above the download ad and says why", () => {
    const mgr = readFileSync(join(process.cwd(), "features/downloads/manager.ts"), "utf8");
    expect(mgr).toMatch(/markGuestLocked\(\);\s*requestGuestSignIn\(\);/);
    const trigger = readFileSync(join(process.cwd(), "features/downloads/guest-sign-in-trigger.tsx"), "utf8");
    expect(trigger).toContain('zClass="z-[160]"');
    // owner 2026-12-04: the anonymous limit is not daily — the prompt invites a sign-in, never "today's free download"
    expect(trigger).toContain('title="Sign in to keep downloading"');
    expect(trigger).toContain("watch your downloads on any device, and explore everything else on Frenz");
    expect(trigger).not.toMatch(/title="[^"]*today/i);
  });
});
