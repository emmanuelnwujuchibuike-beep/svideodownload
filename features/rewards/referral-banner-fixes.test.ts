import { readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import { markSharedToday, sharedToday } from "./referral-shared-today";

/** Owner, 2026-10-08 — the referral banner after downloads. */
const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

function fakeStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("shared once → quiet until tomorrow", () => {
  it("is silent for the rest of the day after a share, and back the next day", () => {
    vi.stubGlobal("localStorage", fakeStorage());
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 9, 8, 15, 0));
    expect(sharedToday()).toBe(false);
    markSharedToday();
    expect(sharedToday()).toBe(true);
    vi.setSystemTime(new Date(2026, 9, 8, 23, 59));
    expect(sharedToday()).toBe(true);
    vi.setSystemTime(new Date(2026, 9, 9, 0, 1));
    expect(sharedToday()).toBe(false);
  });

  it("no storage (private mode) never breaks — it just may show again", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    expect(() => markSharedToday()).not.toThrow();
    expect(sharedToday()).toBe(false);
  });

  it("a share or copy marks the day; the trigger checks it before and after waiting", () => {
    expect(src("features/rewards/referral-banner.tsx")).toMatch(/if \(out === "shared" \|\| out === "copied"\) \{\s*markSharedToday\(\);/);
    const t = src("features/rewards/referral-banner-trigger.tsx");
    expect(t).toContain("|| sharedToday()) return;");
    expect(t).toContain("setShow(true);");
  });
});

describe("the Skip / X actually closes it", () => {
  it("the button sits on its own layer above the later, relative content block", () => {
    expect(src("features/rewards/referral-banner.tsx")).toContain('className="absolute right-2.5 top-2.5 z-10 inline-flex');
  });
});

describe("owner, 2026-11-29: on the 3rd COMPLETED download, once a week, never with the download card", () => {
  const t = () => src("features/rewards/referral-banner-trigger.tsx");
  it("counts completed downloads; waits until the download card (and its bubble) has left the screen", () => {
    expect(t()).toContain("window.addEventListener(DOWNLOAD_COMPLETED_EVENT, onCompleted);");
    expect(t()).toContain("const next = countCompleted(readWeek(localStorage.getItem(WEEK_KEY)), new Date());");
    expect(t()).toContain("if (adOpen() || downloadCardOnScreen() || document.hidden) {");
    // the card and the bubble both carry the mark the trigger looks for
    expect(src("features/downloads/floating-progress.tsx").match(/data-download-card=""/g)?.length).toBe(2);
    // a new download's card about to appear closes an open one; the preparing stage never OPENS it
    const preparing = t().slice(t().indexOf("const onPreparing = "), t().indexOf("const onLimit = "));
    expect(preparing).toContain("setShowState(false)");
    expect(preparing).not.toContain("setShow(true)");
  });
  it("the card check is real: a page with the card says so, a page without it does not (teeth)", async () => {
    const { downloadCardOnScreen } = await import("./referral-banner-trigger");
    expect(downloadCardOnScreen({ querySelector: () => ({}) as Element } as unknown as Document)).toBe(true);
    expect(downloadCardOnScreen({ querySelector: () => null } as unknown as Document)).toBe(false);
  });
  it("closing it in any way snoozes a week (owner, 2026-11-29)", () => {
    const b = src("features/rewards/referral-banner.tsx");
    expect(b).toContain("I understood, don&apos;t show this again this week");
    expect(b).toContain("localStorage.setItem(SNOOZE_KEY, String(snoozeUntil(new Date())));");
    expect(t()).toContain("isSnoozed(localStorage.getItem(SNOOZE_KEY), new Date())");
  });
  it("is a docked card with no dimming backdrop, and Skip works at once (owner 2026-10-16: no countdown)", () => {
    const b = src("features/rewards/referral-banner.tsx");
    expect(b).not.toContain("SKIP_AFTER_S");
    expect(b).not.toContain("Skip in {left}");
    expect(b).toContain('aria-modal="false"');
    expect(b).not.toContain("bg-slate-950/55");
  });
});
