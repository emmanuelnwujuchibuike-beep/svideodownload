import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { EligibleAd, FormatRules } from "@/lib/ads-platform/eligibility";
import { TOP_STRIP_RATIO, topStripStyle } from "@/lib/ads-platform/media-spec";
import { bannerIndexAt, msUntilNextRotation } from "@/lib/ads-platform/rotation";
import type { ServingPayload } from "@/lib/ads-platform/serving-payload";
import {
  __resetServingState,
  claimMoment,
  creativeFailed,
  markCreativeFailed,
  mayShowAgain,
  MOMENT_CLAIM_MS,
  momentClaimed,
  nextFromPool,
  pageForPath,
  poolFor,
  recordShown,
} from "@/lib/ads-platform/serving-state";
import { AD_SLOTS as BOX_SLOTS, creativeFitsSlot, providerOrder, resolveSlotProvider, slotById, slotForZone } from "@/lib/ads-platform/slot-registry";
import { MOMENT_SLOTS } from "@/lib/ads-platform/slot-moments";
const AD_SLOTS = [...BOX_SLOTS, ...MOMENT_SLOTS];
import { NETWORK_ONLY_ZONES, SLOT_DESCRIPTIONS } from "@/lib/ads-platform/slot-inventory";
import { AD_PLACEMENT_CODES } from "@/lib/ads-platform/catalog";
import { AD_ZONES } from "@/lib/monetization/ad-schema";

/** Ad Platform Part 5 — serving, rotation and delivery (docs/AD_PLATFORM_PART5_BRIEF.md §41). */
const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const code = (p: string) => src(p).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");

const NOW = Date.parse("2026-10-08T12:00:00Z");
const HOUR = 3_600_000;

function ad(i: number, over: Partial<EligibleAd> = {}): EligibleAd {
  return {
    c: `c${i}`,
    cr: `cr${i}`,
    slot: i,
    mediaType: "image",
    media: `https://cdn.example/ad${i}.webp`,
    thumb: null,
    url: "https://brand.example/",
    headline: `Ad ${i}`,
    body: null,
    sponsor: `Brand ${i}`,
    duration: null,
    w: 320,
    h: 200,
    start: new Date(NOW - HOUR).toISOString(),
    end: new Date(NOW + HOUR).toISOString(),
    pages: [],
    ...over,
  };
}

const rules = (over: Partial<FormatRules> = {}): FormatRules => ({ rotationSeconds: 5, slotCount: 10, noRepeat: true, maxDurationSeconds: 15, minGapSeconds: 0, width: null, height: null, ...over });

function payload(placements: ServingPayload["placements"], enabled = true): ServingPayload {
  return { v: 1, enabled, b: 1, placements };
}

function memoryStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}

beforeEach(() => {
  vi.stubGlobal("sessionStorage", memoryStorage());
  __resetServingState();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("pages", () => {
  it("maps the real routes; AI Reels is the deck's AI tab", () => {
    expect(pageForPath("/")).toBe("download");
    expect(pageForPath("/downloads")).toBe("download");
    expect(pageForPath("/reels")).toBe("reels");
    expect(pageForPath("/reels", "ai")).toBe("ai_reels");
    expect(pageForPath("/feed")).toBe("feed");
    expect(pageForPath("/ai/lip-sync")).toBe("ai");
    expect(pageForPath("/studio/ai/history")).toBe("ai");
    expect(pageForPath("/academy")).toBeNull();
  });

  it("a page outside every area only gets all_pages placements", () => {
    const p = payload({
      global_top_banner: { format: "TOP_BANNER", pages: ["all_pages"], rules: rules(), ads: [ad(1)] },
      feed_banner: { format: "CONTENT_BANNER", pages: ["feed"], rules: rules(), ads: [ad(2)] },
    });
    expect(poolFor(p, "global_top_banner", null, NOW).ads).toHaveLength(1);
    expect(poolFor(p, "feed_banner", null, NOW).ads).toHaveLength(0);
    // a campaign targeting only Feed never rides the global strip onto /academy
    const targeted = payload({ global_top_banner: { format: "TOP_BANNER", pages: ["all_pages"], rules: rules(), ads: [ad(3, { pages: ["feed"] })] } });
    expect(poolFor(targeted, "global_top_banner", null, NOW).ads).toHaveLength(0);
    expect(poolFor(targeted, "global_top_banner", "feed", NOW).ads).toHaveLength(1);
  });
});

describe("TOP_BANNER — 10 ads, 5-second LOCAL rotation", () => {
  it("cycles ad1 → ad10 → ad1 from the pool it holds, by time alone", () => {
    const shown = Array.from({ length: 12 }, (_, k) => bannerIndexAt(k * 5000 + 1, 5, 10));
    expect(shown).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 0, 1]);
    expect(msUntilNextRotation(1200, 5, 10)).toBe(3800);
  });

  it("the banner keeps ONE timeout, no interval and no request per swap", () => {
    const b = code("features/ads-platform/serve/self-ad-banner.tsx");
    expect(b).not.toMatch(/setInterval\s*\(/);
    expect(b).not.toMatch(/fetch\s*\(|loadSelfAds|loadAdInventory/);
    expect(b).toContain("setTimeout(");
    expect(b).toContain('document.addEventListener("visibilitychange", onVis)'); // stops while hidden
    expect(b).toContain("if (timer) clearTimeout(timer);"); // and on unmount
  });

  // 2026-12-02 (owner: "video ads must warm up and play ahead"): the NEXT creative is warmed — an image's file or a video's bytes —
  // only while near the screen, and let go when the ad changes
  it("only the NEXT creative is warmed — image or video — and let go after", () => {
    const b = code("features/ads-platform/serve/self-ad-banner.tsx");
    expect(b).toContain("const next = live[(index + 1) % count];");
    expect(b.match(/new Image\(\)/g)).toHaveLength(1);
    expect(b).toContain('if (next.mediaType !== "video" || typeof document === "undefined") return;');
    expect(b).toMatch(/v\.preload = "auto";\s*v\.src = next\.media;\s*return \(\) => \{\s*v\.removeAttribute\("src"\);/);
    expect(b).toContain("if (count <= 1 || !inView) return;");
  });

  it("warm ahead and stay warm: mounted two screens early, let go only far past — the History grid's tiles closer (teeth)", () => {
    const b = code("features/ads-platform/serve/self-ad-banner.tsx");
    const ok = (s: string) =>
      s.includes("const MEDIA_MOUNT_MARGIN_PX = 1500;") &&
      s.includes("const MEDIA_UNMOUNT_MARGIN_PX = 4000;") &&
      s.includes("if (e && !e.isIntersecting) setInView(false);") &&
      // rotation only on screen
      s.includes("if (count <= 1 || !dwell || !inView || !onScreen) return;");
    expect(ok(b)).toBe(true);
    expect(ok(b.replace("const MEDIA_UNMOUNT_MARGIN_PX = 4000;", "const MEDIA_UNMOUNT_MARGIN_PX = 0;"))).toBe(false);
    expect(ok(b.replace("if (count <= 1 || !dwell || !inView || !onScreen) return;", "if (count <= 1 || !dwell || !inView) return;"))).toBe(false);
    const c = code("features/ads-platform/serve/self-ad-creative.tsx");
    // the video buffers ahead, plays at full volume, and in the feed joins the one autoplay election
    expect(c).toContain('v.preload = "auto";\n    v.volume = 1;');
    expect(c).toContain('preload="auto"');
    expect(c).toContain("reportVisibility(v, e?.isIntersecting ? Math.min(1, visibleScore(e, window.innerHeight) * 2) : 0);");
    expect(c).toMatch(/registerAutoplay\(\{\s*el: v,/);
  });

  it("the paid top banner lives INSIDE the existing top-banner containers — no strip of its own", () => {
    const containers: [string, string][] = [["features/monetization/top-page-banner-ad.tsx", "top_banner"], ["features/monetization/sticky-top-ad.tsx", "downloads_top"]];
    for (const [file, slot] of containers) {
      const c = src(file);
      expect(c, file).toContain('useSlotProvider("' + slot + '"');
      expect(c, file).toContain('data-ad-slot="' + slot + '"');
      expect(c, file).toMatch(/\{paid \? \(\s*<SelfTopCreative[\s\S]*?\) : network \? \(\s*<AdSlot/);
    }
    expect(existsSync(join(process.cwd(), "features/ads-platform/serve/self-top-banner.tsx"))).toBe(false);
    for (const l of ["app/(app)/layout.tsx", "app/(marketing)/layout.tsx"]) expect(src(l)).not.toContain("selfbanner");
  });

  it("2026-10-10: every page view is a fresh top-banner view, and the next creative", () => {
    // The bars live in the persistent layout; only a key that changes with the
    // path remounts the creative (a new AdView → its own impression).
    const keyed = /<SelfTopCreative key=\{pathname\}/;
    for (const file of ["features/monetization/top-page-banner-ad.tsx", "features/monetization/sticky-top-ad.tsx"]) expect(src(file), file).toMatch(keyed);
    expect("<SelfTopCreative ads={paid.ads}").not.toMatch(keyed); // teeth: an unkeyed mount fails
    // A ROTATING banner starts after the creative it showed last, not at ad 0 on every mount.
    const b = code("features/ads-platform/serve/self-ad-banner.tsx");
    expect(b).not.toContain("if (seconds && seconds > 0) return startAt;");
    expect(b).not.toContain("if (!current || (seconds && seconds > 0)) return;");
    // …and that start really moves on: three mounts in a row never repeat the previous creative.
    const pool = [{ cr: "a" }, { cr: "b" }, { cr: "c" }] as unknown as EligibleAd[];
    let prev: string | null = null;
    for (let i = 0; i < 3; i += 1) {
      const pick = nextFromPool("global_top_banner", pool)!;
      expect(pick.cr).not.toBe(prev);
      recordShown("global_top_banner", pick.cr);
      prev = pick.cr;
    }
  });

  it("the paid top banner is Adsterra's 320 × 50 shape, full width, at most 90 px, filled, square (owner, 2026-10-23)", () => {
    expect(TOP_STRIP_RATIO).toEqual({ width: 320, height: 50 });
    expect(topStripStyle()).toEqual({ width: "100%", aspectRatio: "320 / 50", maxHeight: "90px" });
    // teeth: on a 390 px phone it is a real banner, not the 23 px strip it replaced
    expect((390 * TOP_STRIP_RATIO.height) / TOP_STRIP_RATIO.width).toBeGreaterThan(55);
    // the live 1402 × 219 banner fits the shape within 1 % (so it is not cropped)
    expect(Math.abs(1402 / 219 / (TOP_STRIP_RATIO.width / TOP_STRIP_RATIO.height) - 1)).toBeLessThan(0.01);
    // square corners (owner, 2026-10-23)
    expect(src("features/ads-platform/serve/self-top-creative.tsx")).toContain('variant="strip" className="rounded-none"');
    const banner = src("features/ads-platform/serve/self-ad-banner.tsx");
    expect(banner).toContain('style={variant === "strip" ? topStripStyle() : undefined}');
    // the strip FILLS its bar; every other variant still shows the creative whole
    expect(banner).toContain('fit={variant === "strip" || feedFrame ? "cover" : "contain"}');
    // and draws no blurred bars
    expect(banner).toContain('backdrop: variant === "strip" ? false : undefined');
    expect(banner).not.toContain('"h-8 w-full"');
    // the wrapper no longer forces the FIRST ad's shape onto every creative
    expect(src("features/ads-platform/serve/self-top-creative.tsx")).not.toContain("aspectRatio");
  });
});

describe("eligibility in the browser narrows, never widens", () => {
  it("an expired campaign disappears at its end second, even from a cached pool", () => {
    const p = payload({ feed_banner: { format: "CONTENT_BANNER", pages: ["feed"], rules: rules(), ads: [ad(1, { end: new Date(NOW + 1000).toISOString() })] } });
    expect(poolFor(p, "feed_banner", "feed", NOW).ads).toHaveLength(1);
    expect(poolFor(p, "feed_banner", "feed", NOW + 1000).ads).toHaveLength(0);
  });

  it("a campaign that has not started yet is not served", () => {
    const p = payload({ feed_banner: { format: "CONTENT_BANNER", pages: ["feed"], rules: rules(), ads: [ad(1, { start: new Date(NOW + HOUR).toISOString() })] } });
    expect(poolFor(p, "feed_banner", "feed", NOW).ads).toHaveLength(0);
  });

  it("global disable: an enabled:false payload serves nothing anywhere", () => {
    const p = payload({ feed_banner: { format: "CONTENT_BANNER", pages: ["feed"], rules: rules(), ads: [ad(1)] } }, false);
    expect(poolFor(p, "feed_banner", "feed", NOW).ads).toHaveLength(0);
    expect(poolFor(null, "feed_banner", "feed", NOW).ads).toHaveLength(0);
  });
});

describe("REWARD_VIDEO — duration against the ADMIN limit, default 15 s", () => {
  const videos = Array.from({ length: 10 }, (_, i) => ad(i + 1, { mediaType: "video", duration: 10 + i }));
  const at = (max: number | null) => poolFor(payload({ ai_video_save_reward: { format: "REWARD_VIDEO", pages: ["ai"], rules: rules({ maxDurationSeconds: max }), ads: videos } }), "ai_video_save_reward", "ai", NOW).ads.map((a) => a.duration);

  it("15 s default: 10–15 s serve, 16–19 s do not", () => {
    expect(at(15)).toEqual([10, 11, 12, 13, 14, 15]);
  });
  it("an admin raising it to 18 s lets 16–18 s through; lowering to 12 takes 13+ out", () => {
    expect(at(18)).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18]);
    expect(at(12)).toEqual([10, 11, 12]);
  });
  it("a video with no measured duration never serves", () => {
    const p = payload({ ai_video_save_reward: { format: "REWARD_VIDEO", pages: ["ai"], rules: rules(), ads: [ad(1, { mediaType: "video", duration: null })] } });
    expect(poolFor(p, "ai_video_save_reward", "ai", NOW).ads).toHaveLength(0);
  });
});

describe("INTERSTITIAL / DOWNLOAD_COMPLETED — no consecutive duplicate, frequency cap", () => {
  it("never the same ad twice in a row while another exists (200 moments)", () => {
    const pool = Array.from({ length: 10 }, (_, i) => ad(i + 1));
    let last: string | null = null;
    const seen = new Set<string>();
    for (let k = 0; k < 200; k++) {
      const next = nextFromPool("interstitial", pool)!;
      expect(next.cr).not.toBe(last);
      recordShown("interstitial", next.cr, NOW + k);
      last = next.cr;
      seen.add(next.cr);
    }
    expect(seen.size).toBe(10); // the whole pool gets its share
  });

  it("one ad in the pool is shown again (nothing else exists)", () => {
    recordShown("interstitial", "cr1", NOW);
    expect(nextFromPool("interstitial", [ad(1)])!.cr).toBe("cr1");
  });

  it("the admin gap (min_gap_seconds) holds the next one back", () => {
    expect(mayShowAgain("interstitial", rules({ minGapSeconds: 120 }), NOW)).toBe(true);
    recordShown("interstitial", "cr1", NOW);
    expect(mayShowAgain("interstitial", rules({ minGapSeconds: 120 }), NOW + 119_000)).toBe(false);
    expect(mayShowAgain("interstitial", rules({ minGapSeconds: 120 }), NOW + 120_000)).toBe(true);
    expect(mayShowAgain("download_completed_interstitial", rules({ minGapSeconds: 0 }), NOW)).toBe(true);
  });

  it("empty inventory: nothing to pick, no error", () => {
    expect(nextFromPool("interstitial", [])).toBeNull();
    expect(poolFor(payload({}), "interstitial", "download", NOW)).toEqual({ ads: [], rules: null });
  });
});

describe("a broken creative is skipped for the session, never retried", () => {
  it("leaves every pool at once and the rotation continues with the rest", () => {
    const p = payload({ feed_banner: { format: "CONTENT_BANNER", pages: ["feed"], rules: rules(), ads: [ad(1), ad(2), ad(3)] } });
    markCreativeFailed("cr2");
    expect(creativeFailed("cr2")).toBe(true);
    expect(poolFor(p, "feed_banner", "feed", NOW).ads.map((a) => a.cr)).toEqual(["cr1", "cr3"]);
  });

  it("the renderer marks it failed on the media's own error and moves on", () => {
    const c = code("features/ads-platform/serve/self-ad-creative.tsx");
    expect(c).toContain("markCreativeFailed(ad.cr);");
    expect(c.match(/onError=\{fail\}/g)).toHaveLength(2); // image and video
  });
});

describe("one ad per moment — paid first, the network stands down", () => {
  it("a claim lasts a minute, then expires", () => {
    expect(momentClaimed("download-complete", NOW)).toBe(false);
    claimMoment("download-complete", NOW);
    expect(momentClaimed("download-complete", NOW + MOMENT_CLAIM_MS - 1)).toBe(true);
    expect(momentClaimed("download-complete", NOW + MOMENT_CLAIM_MS)).toBe(false);
  });

  it("every network unit for the same moment checks the claim", () => {
    // 2026-11-27: the moment is now the PREPARING stage; the claim is still checked before the network asks
    const trig = src("features/monetization/vast-interstitial/download-complete-trigger.tsx");
    expect(trig).toContain('if (momentClaimed("download-complete")) return;');
    expect(trig.indexOf('if (momentClaimed("download-complete")) return;')).toBeLessThan(trig.indexOf('m.requestVastInterstitial("download-complete")'));
    expect(src("features/monetization/download-complete-ad.tsx")).toContain('if (open && momentClaimed("download-complete")) close();');
    const idle = src("features/monetization/idle-interstitial.tsx");
    expect(idle).toContain('if (momentClaimed("return")) return false;');
    expect(idle).toContain("if (RETURN_INTERSTITIAL_ENABLED && away >= AWAY_MS) window.setTimeout(show, 0);");
    expect(src("features/monetization/top-page-banner-ad.tsx")).toContain("const visible = allowedPath && (!!paid || (network && hasAd === true));");
  });

  it("the claim module the network imports is tiny — no engine on every page", () => {
    expect(src("lib/ads-platform/moment-events.ts")).not.toMatch(/^import /m);
  });
});

/*
  Owner, 2026-11-27: "make the download complete ad on self ad play before download starts, not when it completes, so
  users don't exit before watching the ad … during preparing … if the ad is stopped by network or exit, the download
  stops also." The moment moved from the completion to the preparing stage.
*/
describe("DOWNLOAD_COMPLETED interstitial — plays while the file PREPARES, and its download depends on it", () => {
  it("listens to the manager's preparing event, once per download, never over a viewer holding a file", () => {
    const m = code("features/ads-platform/serve/self-moments.tsx");
    expect(m).toContain("window.addEventListener(DOWNLOAD_PREPARING_EVENT, onCompleted);");
    expect(m).toContain("if (detail && detail.attempt !== 1) return;");
    expect(m).not.toContain("DOWNLOAD_COMPLETED_EVENT");
    expect(m).toContain("if (!isPlayerOpen()) {");
    expect(m).toContain("window.addEventListener(SAVED_TO_DEVICE_EVENT, done);");
    expect(m).toContain("now - lastMomentAt.current < SAME_MOMENT_MS"); // a batch is one moment
  });
  it("closed before it was watched, or its media failing, stops the download; watched, it is safe", () => {
    const m = code("features/ads-platform/serve/self-moments.tsx");
    expect(m).toContain('p.stop("ad_exited");');
    expect(m).toContain('p.stop("ad_interrupted");');
    const i = code("features/ads-platform/serve/self-interstitial.tsx");
    expect(i).toContain("if (left <= 0 || held) return;"); // a paused / backgrounded ad does not count down
    expect(i).toContain("onWatched?.();");
    // the network player: paused time never counts, and a stall mid-play is `interrupted`
    const o = code("features/monetization/vast-interstitial/overlay.ts");
    expect(o).toContain("elapsedSeconds: (Date.now() - startedAtMs - heldMs()) / 1000,");
    expect(o).toContain('finish("interrupted");');
    expect(code("features/monetization/vast-interstitial/download-complete-trigger.tsx")).toContain('if (r.endedBy === "interrupted") detail?.stop("ad_interrupted");');
  });
  it("teeth: the panels and the every-N interstitial open while preparing, not on completion", () => {
    expect(code("features/downloads/download-box.tsx")).toContain("useEffect(() => onDownloadPreparing(() => setCompleteAdOpen(true)), []);");
    expect(code("features/history/history-complete-ad.tsx")).toContain("useEffect(() => onDownloadPreparing(() => setOpen(true)), []);");
    expect(code("features/downloader/downloader.tsx")).toContain('if (task.status === "preparing" && !announced.current.has(task.id)) {');
    expect(code("features/monetization/download-interstitial.tsx")).toContain("offs.push(onDownloadPreparing(() => {");
  });
});

describe("REWARD_VIDEO never gates an AI save", () => {
  it("the event fires AFTER the save started, and the save returns regardless", () => {
    const d = code("features/ai/ai-result-download.ts");
    const started = d.indexOf("const taskId = startDownload(");
    const fired = d.indexOf("window.dispatchEvent(new Event(AI_VIDEO_SAVE_EVENT))");
    expect(started).toBeGreaterThan(-1);
    expect(fired).toBeGreaterThan(started);
    expect(d).toContain("return taskId;");
    expect(d).not.toMatch(/await/);
  });

  it("Continue and close work from the first frame; completion only on a real end", () => {
    const s = code("features/ads-platform/serve/self-interstitial.tsx");
    expect(s).not.toMatch(/disabled=/);
    // 2026-10-10: interstitials wait out the admin's skip delay — a REWARD video starts at 0, so it closes at once
    // 2026-11-30: the History viewer's ad (swipeNext) has no timer either
    expect(s).toContain("const untimed = reward || swipeNext;");
    expect(s).toContain("useState<number>(untimed ? 0 : sequenceSeconds || DEFAULT_VAST_INTERSTITIAL.skipAfterSeconds)");
    // 2026-12-10: the events follow the ad's own campaign (rewardEvents defaults to reward) — the bundled download moments
    expect(s).toContain('if (rewardEvents && view.current) trackAdEvent(view.current, "reward_video_complete");');
    expect(s).toContain('rewardEvents = reward,');
    expect(s.match(/reward_video_complete/g)).toHaveLength(1);
    expect(s).toContain('if (e.key === "Escape" && canSkipRef.current) onClose();');
  });
});

describe("cost: nothing until a campaign is live", () => {
  it("the gate waits for idle, skips ad-free members and needs the inventory's self:true", () => {
    const g = code("features/ads-platform/serve/self-ads-gate.tsx");
    expect(g).toContain("if (!ready || !showAds) return;");
    expect(g).toContain("requestIdleCallback");
    expect(g).toContain("if (alive && mayServeSelf(inv)) setOn(true);");
    expect(g).toMatch(/dynamic\(\(\) => import\("\.\/self-ads-root"\)/);
    expect(src("features/app-shell/deferred-shell.tsx")).toContain("<SelfAdsGate />");
  });

  it("every paid renderer in a shared container is a dynamic import", () => {
    for (const f of ["features/monetization/ad-surface.tsx", "features/monetization/result-ad.tsx", "features/ads-platform/serve/self-ad-slot.tsx"]) {
      expect(src(f), f).toMatch(/const SelfAdCard = dynamic\(/);
    }
    // 2026-10-14: the Reels deck's paid slide (card or full-screen video) is one dynamic module, and the deck imports none of it statically
    const reels = src("features/monetization/reels-ad-slide.tsx");
    expect(reels).toMatch(/const PaidReelsSlide = dynamic\(/);
    expect(reels).not.toMatch(/from "@\/features\/ads-platform\/serve\/|from "@\/lib\/ads-platform\/serving-state"/);
    for (const f of ["features/monetization/top-page-banner-ad.tsx", "features/monetization/sticky-top-ad.tsx"]) expect(src(f), f).toMatch(/const SelfTopCreative = dynamic\(/);
    expect(src("features/app-shell/dashboard/story-viewer.tsx")).toMatch(/const SelfStoryCard = dynamic\(/);
  });

  it("media comes straight from the storage CDN — no next/image proxy, no API route", () => {
    const c = code("features/ads-platform/serve/self-ad-creative.tsx");
    expect(c).toContain("src={ad.media}");
    expect(c).not.toMatch(/next\/image|\/api\//);
  });
});

describe("ONE physical slot → ONE provider (slots addendum)", () => {
  it("the registry covers every network zone exactly once, and every paid placement", () => {
    const zones: string[] = [...AD_ZONES];
    const covered = [...AD_SLOTS.map((x) => x.networkZone).filter((z): z is string => !!z), ...NETWORK_ONLY_ZONES];
    expect([...covered].sort()).toEqual([...zones].sort());
    expect(new Set(covered).size).toBe(covered.length);
    const paid = new Set(AD_SLOTS.map((x) => x.paidPlacement));
    // 0211: "all_slots" is a package, not a physical slot — it is served through every slot's own pool
    // 0337: Apps Studio has no network provider to route — the Studio sheet's own runtime (public/studio-ads.js) serves it
    for (const p of AD_PLACEMENT_CODES) if (p !== "all_slots" && p !== "studio_page") expect(paid.has(p), p).toBe(true);
    expect(paid.has("all_slots")).toBe(false);
    expect(readFileSync(join(process.cwd(), "public/studio-ads.js"), "utf8")).toContain('var PLACEMENT = "studio_page";');
  });

  it("new inventory only where no network slot existed", () => {
    const created = AD_SLOTS.filter((x) => SLOT_DESCRIPTIONS[x.id]!.newInventory);
    expect(created.map((x) => x.id).sort()).toEqual(["ai_hub_card", "ai_save_moment", "history_grid", "stories_between"]);
    for (const x of created) expect(x.networkZone, x.id).toBeNull();
    // an existing slot is a network zone, or (0203) a reward gate the network serves with its rewarded unit
    for (const x of AD_SLOTS.filter((y) => !SLOT_DESCRIPTIONS[y.id]!.newInventory)) expect(x.networkZone ?? SLOT_DESCRIPTIONS[x.id]!.rewardedUnit ?? null, x.id).not.toBeNull();
    expect(Object.keys(SLOT_DESCRIPTIONS).sort()).toEqual(AD_SLOTS.map((x) => x.id).sort());
  });

  it("the order is the admin's when valid, else the registry default", () => {
    const top = slotById("top_banner")!;
    expect(providerOrder(top, null)).toEqual(["frenzsave", "network"]);
    expect(providerOrder(top, { top_banner: ["network", "frenzsave"] })).toEqual(["network", "frenzsave"]);
    expect(providerOrder(top, { top_banner: ["bogus"] })).toEqual(["frenzsave", "network"]);
    // a slot with no network zone can never be handed to "network"
    expect(providerOrder(slotById("ai_hub_card")!, { ai_hub_card: ["network"] })).toEqual(["frenzsave"]);
  });

  it("resolves the first AVAILABLE provider, and falls back when the network does not fill", () => {
    expect(resolveSlotProvider(["frenzsave", "network"], { frenzsave: true, network: true })).toBe("frenzsave");
    expect(resolveSlotProvider(["frenzsave", "network"], { frenzsave: false, network: true })).toBe("network");
    expect(resolveSlotProvider(["network", "frenzsave"], { frenzsave: true, network: true })).toBe("network");
    expect(resolveSlotProvider(["network", "frenzsave"], { frenzsave: true, network: true, networkEmpty: true })).toBe("frenzsave");
    expect(resolveSlotProvider(["network", "frenzsave"], { frenzsave: true, network: false })).toBe("frenzsave");
    expect(resolveSlotProvider(["frenzsave", "network"], { frenzsave: false, network: false })).toBeNull();
    expect(resolveSlotProvider(["frenzsave", "network"], { frenzsave: false, network: null })).toBe("network"); // unknown inventory = ask, as before
  });

  it("0208: any real creative can be shown in any box — whole, never cropped — so the slot shape filters nothing", () => {
    const card = slotById("under_download")!;
    expect(creativeFitsSlot(card, 640, 400)).toBe(true);
    expect(creativeFitsSlot(card, 1080, 1920)).toBe(true); // portrait in a landscape card: letterboxed, not dropped
    // 2026-10-22: the TOP BANNER takes any real creative too (it fills a fixed 33 px bar) — the 10-12 strip-only gate is gone;
    // the live 1600 × 534 TOP_BANNER creative that never showed under it is the case that must pass
    expect(creativeFitsSlot(slotById("top_banner")!, 1600, 534)).toBe(true);
    expect(creativeFitsSlot(slotById("downloads_top")!, 1080, 1080)).toBe(true);
    expect(creativeFitsSlot(slotById("top_banner")!, 1600, 160)).toBe(true);
    expect(creativeFitsSlot(slotById("top_banner")!, 0, 534)).toBe(false);
    expect(creativeFitsSlot(slotById("feed_inline")!, 1080, 1080)).toBe(true);
    // teeth: nonsense dimensions are still refused
    expect(creativeFitsSlot(card, 0, 400)).toBe(false);
    expect(creativeFitsSlot(card, 640, -1)).toBe(false);
    // and every paid surface shows it whole, over a soft backdrop of itself
    const creative = src("features/ads-platform/serve/self-ad-creative.tsx");
    expect(creative).toContain("fit = FIT_RULE,");
    // 0334: a slideshow draws its own slides whole — no blurred backdrop behind it
    expect(creative).toContain('const backdrop = fit === "contain" && withBackdrop && !isSlides ? (ad.mediaType === "video" ? ad.thumb : ad.media) : null;');
    // 2026-10-10: only the CARD drops the backdrop, because its box IS the creative's ratio (cardMediaBox)
    const banner = src("features/ads-platform/serve/self-ad-banner.tsx");
    // 2026-10-12: …except a VIDEO in the download-result card, which takes that slot's 320 × 200 and gets the backdrop back
    expect(banner).toContain("backdrop: fixedVideo })");
    expect(banner).toContain('const fixedVideo = current.mediaType === "video" && placement === "download_result_banner";');
    // 2026-11-27: the landing / download pages' wide card is the same ratio rule inside a larger box (CARD_WIDE_MAX)
    expect(banner).toContain("const box = fixedVideo ? RESULT_VIDEO_BOX : cardMediaBox(current.w, current.h, wide ? CARD_WIDE_MAX : undefined);");
    expect(src("lib/ads-platform/media-spec.ts")).toContain("export const RESULT_VIDEO_BOX = { width: 320, height: 200 } as const;");
    expect(banner).toContain("aspectRatio: `${box.width} / ${box.height}`");
    expect(src("features/ads-platform/serve/self-ad-banner.tsx")).not.toMatch(/fit=\{variant === "strip" \? "contain" : "cover"\}/);
  });

  it("AdSurface decides the provider first and mounts only that one — no second container", () => {
    const a = src("features/monetization/ad-surface.tsx");
    expect(a).toContain("const slot = slotForZone(zone);");
    expect(a).toContain('if (occupant.status === "pending") return null;');
    expect(a).toContain("if (occupant.provider === null) return null;");
    expect(a).not.toContain("self={{");
    for (const f of ["features/feed/feed-ad-slot.tsx", "features/downloads/download-page-core.tsx", "features/downloader/downloader.tsx"]) expect(src(f), f).not.toContain("self={{");
    expect(slotForZone("feed_inline")!.paidPlacement).toBe("feed_banner");
    expect(slotForZone("homepage_top")).toBeNull(); // network-only zones keep their exact old path
  });

  it("every box slot's network unit reports EMPTY so the next provider gets the slot", () => {
    expect(src("features/monetization/ad-surface.tsx")).toContain("if (!has && slot) networkEmpty();");
    expect(src("features/monetization/result-ad.tsx")).toContain("if (ad === null) onEmpty?.();");
    expect(src("features/monetization/reels-ad-slide.tsx")).toContain("if (!has) onNetworkEmpty?.();");
    expect(src("features/monetization/top-page-banner-ad.tsx")).toContain("if (!has) networkEmpty();");
  });

  it("placements are mounted where the brief puts them", () => {
    expect(src("features/monetization/result-ad.tsx")).toContain('useSlotProvider("download_result_page", "download_result")');
    expect(src("features/feed/reel-viewer.tsx")).toContain('useSlotProvider("reels_interstitial", adPage)');
    expect(src("features/reels/reels-feed.tsx")).toContain('adPage={tab === "ai" ? "ai_reels" : "reels"}');
    expect(src("features/ai/frenz-ai-welcome.tsx")).toContain('<SelfAdSlot slot="ai_hub_card" placement="ai_banner" page="ai"');
    expect(src("features/app-shell/dashboard/story-viewer.tsx")).toContain('useSelfAdPool("stories_card", "stories")');
    // History grid: a square paid tile after every 3 downloads, in both grid views
    const hg = src("features/history/history-grid-self-ads.tsx");
    expect(hg).toContain('useSlotProvider("history_grid", "history")');
    expect(hg).toContain("export const HISTORY_GRID_AD_EVERY = 4;");
    expect(hg).toContain('variant="tile"');
    expect(src("features/history/media-gallery.tsx").match(/withGridAds\(/g)).toHaveLength(2);
  });

  it("a story card only between two people's stories, within the gap", () => {
    const s = src("features/app-shell/dashboard/story-viewer.tsx");
    // Stories Part 3: `nextPosition` flags a ring boundary; at the very end it is null and the viewer closes (no card after the last)
    expect(s).toMatch(/if \(!to\) \{\s*onClose\(\);\s*return;\s*\}\s*if \(to\.changedGroup\) \{[\s\S]{0,160}const ad = storyAds\.status === "ready" \? storyAds\.take\(\) : null;/);
    expect(s).toContain("replying || paidCard || optionsOpen"); // a hold plays at 2x since 2026-10-15
    // take() = within the admin gap, never the last one, recorded as shown
    const pool = src("features/ads-platform/serve/use-self-ad-pool.ts");
    expect(pool).toContain("if (!pool.ads.length || !rt.mayShowAgain(placement, pool.rules)) return null;");
    expect(pool).toContain("const ad = rt.nextFromPool(placement, pool.ads);");
    expect(pool).toContain("if (ad) rt.recordShown(placement, ad.cr);");
  });

  it("COST: the slot hooks import no engine — it is fetched only when a paid campaign is live", () => {
    for (const f of ["features/ads-platform/serve/use-slot-provider.ts", "features/ads-platform/serve/use-self-ad-pool.ts", "features/app-shell/dashboard/stories-row.tsx", "features/app-shell/dashboard/story-viewer.tsx", "features/monetization/top-page-banner-ad.tsx", "features/monetization/ad-surface.tsx"]) {
      const c = src(f);
      expect(c, f).not.toMatch(/^import (?!type)[^;]*ads-platform\/(serving-state|serving-payload|eligibility|serving-client)"/m);
      expect(c, f).not.toMatch(/^import (?!type)[^;]*"\.\.\/serving-client"/m);
    }
    expect(src("features/ads-platform/serve/use-slot-provider.ts")).toContain('if (slot.paidPlacement && mayServeSelf(inv)) {\n        const rt = await import("./paid-runtime");');
  });
});
