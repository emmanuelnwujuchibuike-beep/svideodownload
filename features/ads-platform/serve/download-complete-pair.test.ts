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
    // 0334: a slideshow is 15 s too — it pairs as a video does
    m.includes('const moving = (a: { mediaType: string }) => a.mediaType === "video" || a.mediaType === "slides";') &&
    m.includes("moving(a) && a.cr !== picked.ad.cr") &&
    m.includes("pickNextNoRepeat(") &&
    // the first hands over to the second at once; after the second the ad closes
    m.includes("setShowing({ ...cur, ad: next, rewardEvents: cur.sequence.nextRewardEvents ?? cur.rewardEvents, sequence: { next: null, index: cur.sequence.index + 1, total: cur.sequence.total } });") &&
    // 1/2 then 2/2, and the pair stays ONE dialog (the skip countdown carries on)
    m.includes("sequence = { next: second, nextRewardEvents: REWARD_EVENT_PLACEMENTS.has(pool?.source.get(second.cr) ?? \"download_completed_interstitial\"), index: 0, total: 2 };") &&
    m.includes("key={showing.sequence ? `${showing.placement}:pair` : showing.ad.cr}") &&
    m.includes("segment={showing.sequence ? { seconds: SEGMENT_SECONDS, onEnd: advance, index: showing.sequence.index, total: showing.sequence.total } : undefined}") &&
    // a segment is cut at its own length and does not loop
    i.includes("e.target.currentTime >= s.seconds") &&
    i.includes("loop={!reward && !segment}") &&
    i.includes("endSegment();");

  it("is wired: second different video, 15 s segments, hand-over, no loop", () => {
    expect(pairOk(moments, interstitial)).toBe(true);
  });
  it("teeth: a 30 s single ad, a repeat of the same ad, or a looping segment fails", () => {
    expect(pairOk(moments.replace("SEGMENT_SECONDS = 15", "SEGMENT_SECONDS = 30"), interstitial)).toBe(false);
    expect(pairOk(moments.replace("moving(a) && a.cr !== picked.ad.cr", "moving(a)"), interstitial)).toBe(false);
    expect(pairOk(moments, interstitial.replace("loop={!reward && !segment}", "loop={!reward}"))).toBe(false);
    expect(pairOk(moments, interstitial.split("endSegment();").join(""))).toBe(false);
  });

  // owner, 2026-12-02: "the count down should be 30 seconds … not 15" — one countdown across both ads, Skip only after the second
  const countdownOk = (i: string) =>
    i.includes("useState(() => (segment ? segment.seconds * segment.total : 0))") &&
    i.includes("useState<number>(untimed ? 0 : sequenceSeconds || DEFAULT_VAST_INTERSTITIAL.skipAfterSeconds)") &&
    // the admin's single-ad delay never shortens the pair's countdown
    i.includes("if (untimed || sequenceSeconds) return;");
  it("the pair counts down 30 s (15 s × 2) — Skip never appears after the first ad", () => {
    expect(countdownOk(interstitial)).toBe(true);
    expect(countdownOk(interstitial.replace("segment.seconds * segment.total", "segment.seconds"))).toBe(false);
    expect(countdownOk(interstitial.replace("if (untimed || sequenceSeconds) return;", "if (untimed) return;"))).toBe(false);
  });

  it("the second ad is never the first, and none is chosen when only one video exists", () => {
    const pool = [{ cr: "a" }, { cr: "b" }, { cr: "c" }];
    for (let i = 0; i < 40; i += 1) expect(pickNextNoRepeat(pool.filter((x) => x.cr !== "a"), "a")?.cr).not.toBe("a");
    expect(pickNextNoRepeat([{ cr: "a" }].filter((x) => x.cr !== "a"), "a")).toBeNull();
  });
});

describe("the pair is shown as two ads: a split progress line, 1/2 then 2/2, and the Pro button in its own corner", () => {
  const ad = read("features/ads-platform/serve/fullscreen-video-ad.tsx");
  const interstitial = read("features/ads-platform/serve/self-interstitial.tsx");
  const ok = (a: string, i: string) =>
    // one line part per ad: finished parts full, this one filling, the rest waiting
    a.includes("steps.total > 1") &&
    a.includes("i < steps.index ? 1 : i === steps.index ? progress : 0") &&
    // the label
    a.includes("` ${steps.index + 1}/${steps.total}`") &&
    // the line fills over the capped 15 s, not the whole video
    a.includes("Math.min(v.duration, capSeconds)") &&
    // the Pro button is NOT over the picture or the sponsor: its own row, opposite the skip control
    a.includes("{topLeft}") &&
    i.includes("topLeft={proButton}") &&
    i.includes("topRight={topRightColumn}") &&
    i.includes("{skipControl(true)}") &&
    i.includes("steps={segment ? { index: segment.index, total: segment.total } : undefined}");
  it("is wired", () => {
    expect(ok(ad, interstitial)).toBe(true);
  });
  it("teeth: one undivided line, no label, or the Pro button back under the skip control fails", () => {
    expect(ok(ad.split("steps.total > 1").join("false"), interstitial)).toBe(false);
    expect(ok(ad.split("steps.index + 1").join("1"), interstitial)).toBe(false);
    expect(ok(ad, interstitial.replace("topLeft={proButton}", ""))).toBe(false);
  });
  it("the Reward video format takes 30 s by default, raised for the owner — never lowered", () => {
    const sql = read("supabase/migrations/0333_reward_video_30s.sql");
    expect(sql).toContain("set max_duration_seconds = 30 where code = 'REWARD_VIDEO' and (max_duration_seconds is null or max_duration_seconds < 30)");
    expect(sql.split("\n").filter((l) => !l.startsWith("--")).join("\n")).not.toMatch(/'[^']*;[^']*'/);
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
    // 2026-12-11: it opens the region page by itself — Africa goes on to the Pro checkout (Korapay), the rest of the
    // world pays from the wallet; the page's own Africa button follows the checkout link
    expect(start).toContain('const r = await postForCheckoutUrl("/api/checkout", { plan });');
    expect(start).toMatch(/useEffect\(\(\) => \{\s*if \(opened\.current\) return;\s*opened\.current = true;\s*ask\(\);/);
    expect(read("features/payments/region-gate.tsx")).toContain("window.location.assign(");
    expect(start).toContain('/login?signup=1&next=${encodeURIComponent("/account/upgrade")}');
    // the page sits under /account, which the middleware keeps for signed-in members (a guest is sent to sign in with it as the way back)
    expect(read("lib/auth/app-only-paths.ts")).toContain('"/account"');
  });
});

describe("the 2026-12-14 overlay redesign: compact Pro, a countdown ring, Create your ad, the advertiser over the caption", () => {
  const i = read("features/ads-platform/serve/self-interstitial.tsx");
  const a = read("features/ads-platform/serve/fullscreen-video-ad.tsx");
  const ok = (src: string, ad: string) =>
    // Pro: "No ads with Pro ($price/m)" on screen (owner 2026-12-15), the real price read, never a made-up one
    src.includes('const proText = proPrice ? `No ads with Pro (${proPrice})` : "No ads with Pro";') &&
    src.includes('<span aria-hidden className="truncate">{proText}</span>') &&
    src.includes("gap-1.5 whitespace-nowrap rounded-[14px]") &&
    src.includes("aria-label={proLabel}") &&
    !/Skip forever with Pro\s*\n\s*\{offer/.test(src) &&
    // the ring drains with the countdown: what is left over the whole
    src.includes("strokeDashoffset={RING_C * (1 - Math.min(1, left / Math.max(1, total)))}") &&
    src.includes("setTotal(Math.max(1, Math.ceil(secs)));") &&
    !src.includes("Skip in {left}") &&
    // Create your ad, under the ring, opens the campaign wizard
    src.includes('router.push("/advertise/create");') &&
    src.indexOf("{skipControl(true)}") < src.indexOf("{createAd}") &&
    // 2026-12-14: it never cuts the countdown short — queued, opened only once the ad may be skipped
    src.includes("if (!createQueued || !canSkip || createOpened.current) return;") &&
    !/onWatched\?\.\(\);\s*onClose\(\);\s*router\.push\("\/advertise\/create"\)/.test(src) &&
    // and it holds back the "People who recently saved" prompt
    src.includes("holdDownloadingNow();") &&
    read("features/social/downloading-now-mount.tsx").includes("if (downloadingNowHeld(since) || !allowedToShow(") &&
    // the advertiser row over the caption, not under the top controls
    src.includes("sponsorInCaption={!swipeNext}") &&
    ad.includes("{sponsorInCaption ? null : (") &&
    ad.includes("{adTag}</span>");
  it("is wired", () => {
    expect(ok(i, a)).toBe(true);
  });
  it("teeth: the old pill, a ring that never drains, no Create link or the sponsor back at the top fails", () => {
    expect(ok(i.replace("<span aria-hidden className=\"truncate\">{proText}</span>", "<span>Skip with Pro</span>"), a)).toBe(false);
    expect(ok(i.replace("gap-1.5 whitespace-nowrap rounded-[14px]", "gap-1.5 rounded-[14px]"), a)).toBe(false);
    expect(ok(i.replace("left / Math.max(1, total)", "1"), a)).toBe(false);
    expect(ok(i.replace('router.push("/advertise/create");', ""), a)).toBe(false);
    expect(ok(i.replace("if (!createQueued || !canSkip || createOpened.current) return;", "if (!createQueued || createOpened.current) return;"), a)).toBe(false);
    expect(ok(i.replace("holdDownloadingNow();", ""), a)).toBe(false);
    expect(ok(i, a.replace("{sponsorInCaption ? null : (", "{false ? null : ("))).toBe(false);
  });
});
