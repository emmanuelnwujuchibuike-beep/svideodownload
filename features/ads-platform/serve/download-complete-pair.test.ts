import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { pickNextNoRepeat } from "@/lib/ads-platform/rotation";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

/**
 * Owner, 2026-12-01: "make the reward ad at Download complete show two different videos 15 s each — the first plays and ends, the
 * second 15 s ad starts at once", and "put an upgrade to Pro button below the skip button … that opens checkout directly; a guest on
 * their first Download gets the sign-in modal at once and after sign-up opens straight to checkout".
 */
describe("Download complete plays a PAIR of 15 s video ads", () => {
  const moments = read("features/ads-platform/serve/self-moments.tsx");
  const interstitial = read("features/ads-platform/serve/self-interstitial.tsx");

  const pairOk = (m: string, i: string) =>
    m.includes("const SEGMENT_SECONDS = 15;") &&
    // the second ad is a DIFFERENT video from the same pool
    m.includes('a.mediaType === "video" && a.cr !== picked.ad.cr') &&
    m.includes("pickNextNoRepeat(") &&
    // the first hands over to the second at once; after the second the ad closes
    m.includes("setShowing({ ...cur, ad: next, sequence: { next: null } });") &&
    m.includes("segment={showing.sequence ? { seconds: SEGMENT_SECONDS, onEnd: advance } : undefined}") &&
    // a segment is cut at its own length and does not loop
    i.includes("e.target.currentTime >= s.seconds") &&
    i.includes("loop={!reward && !segment}") &&
    i.includes("endSegment();");

  it("is wired: second different video, 15 s segments, hand-over, no loop", () => {
    expect(pairOk(moments, interstitial)).toBe(true);
  });
  it("teeth: a 30 s single ad, a repeat of the same ad, or a looping segment fails", () => {
    expect(pairOk(moments.replace("SEGMENT_SECONDS = 15", "SEGMENT_SECONDS = 30"), interstitial)).toBe(false);
    expect(pairOk(moments.replace('a.cr !== picked.ad.cr', "true"), interstitial)).toBe(false);
    expect(pairOk(moments, interstitial.replace("loop={!reward && !segment}", "loop={!reward}"))).toBe(false);
    expect(pairOk(moments, interstitial.split("endSegment();").join(""))).toBe(false);
  });

  it("the second ad is never the first, and none is chosen when only one video exists", () => {
    const pool = [{ cr: "a" }, { cr: "b" }, { cr: "c" }];
    for (let i = 0; i < 40; i += 1) expect(pickNextNoRepeat(pool.filter((x) => x.cr !== "a"), "a")?.cr).not.toBe("a");
    expect(pickNextNoRepeat([{ cr: "a" }].filter((x) => x.cr !== "a"), "a")).toBeNull();
  });
});

describe('"Skip forever with Pro" opens checkout — a guest signs up first', () => {
  const i = read("features/ads-platform/serve/self-interstitial.tsx");
  const page = read("app/(app)/account/upgrade/page.tsx");
  const start = read("features/monetization/upgrade-start.tsx");

  const ok = (src: string) =>
    src.includes("Skip forever with Pro") &&
    // the real Pro price (never a made-up one), from the shared offer read
    src.includes("useProOffer(") &&
    // a guest: the sign-up sheet at once, above the ad, returning to the checkout page
    src.includes("if (authEnabled && !user) {") &&
    src.includes('next="/account/upgrade"') &&
    src.includes('zClass="z-[140]"') &&
    // a member: straight to checkout, the ad counted as watched so a preparing download is safe
    src.includes('router.push("/account/upgrade");') &&
    src.indexOf("onWatched?.();") < src.indexOf('router.push("/account/upgrade");');

  it("is wired", () => {
    expect(ok(i)).toBe(true);
  });
  it("teeth: pricing instead of checkout, no guest sheet, or the sheet under the ad fails", () => {
    expect(ok(i.replace('router.push("/account/upgrade");', 'router.push("/pricing");'))).toBe(false);
    expect(ok(i.replace("if (authEnabled && !user) {", "if (false) {"))).toBe(false);
    expect(ok(i.replace('zClass="z-[140]"', 'zClass="z-[95]"'))).toBe(false);
  });
  it("it sits below the skip control, in the same corner", () => {
    expect(i.indexOf("{skipControl(true)}")).toBeGreaterThan(-1);
    expect(i.indexOf("{skipControl(true)}")).toBeLessThan(i.indexOf("{proButton}"));
  });
  it("/account/upgrade starts the Pro checkout by itself and sends a signed-out visitor back through sign-up", () => {
    expect(page).toContain('<UpgradeStart plan="pro" />');
    expect(start).toContain('fetch("/api/checkout", { method: "POST"');
    expect(start).toContain("window.location.href = json.url;");
    expect(start).toContain('/login?signup=1&next=${encodeURIComponent("/account/upgrade")}');
    // the page sits under /account, which the middleware keeps for signed-in members (a guest is sent to sign in with it as the way back)
    expect(read("lib/auth/app-only-paths.ts")).toContain('"/account"');
  });
});
