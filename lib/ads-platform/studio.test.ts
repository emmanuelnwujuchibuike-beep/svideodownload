import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { eligibleForPlacement, type ServingSnapshot, type SnapshotCampaign, type SnapshotCreative, type SnapshotFormat } from "./eligibility";
import { buildServingPayload } from "./serving-payload";
import { allSlotsReachesStudio, isSocialDestination, STUDIO_FULL_PROMOTION_ID, STUDIO_PLACEMENT, whatsAppIntro, withWhatsAppIntro } from "./studio";

/**
 * 0337 — Apps Studio (owner, 2026-12-03) and the WhatsApp greeting.
 */
const NOW = Date.parse("2026-12-03T12:00:00Z");
const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

const fmt = (code: string, media: string[], over: Partial<SnapshotFormat> = {}): SnapshotFormat => ({
  code, media_types: media, width: 1280, height: 800, rotation_seconds: 5, slot_count: 10, no_consecutive_repeat: false,
  max_duration_seconds: 30, max_file_bytes: 10_000_000, max_width: 2160, max_height: 3840, min_gap_seconds: 0, enabled: true, ...over,
});
let n = 0;
const creative = (format: string, media: "image" | "video" | "link", over: Partial<SnapshotCreative> = {}): SnapshotCreative => ({
  id: `cr-${++n}`, format_code: format, media_type: media, media_url: media === "link" ? null : `https://cdn.example/${media}-${n}`,
  thumbnail_url: null, destination_url: "https://shop.example.com", headline: null, description: null, duration_seconds: media === "video" ? 12 : null,
  width: 1280, height: 800, file_size_bytes: 1000, status: "active", validation_status: "valid", url_validation_status: "valid", ...over,
});
const campaign = (id: string, placement: string, cr: SnapshotCreative, startHoursAgo = 1, pages: string[] = [], name = id): SnapshotCampaign => ({
  id, placement_code: placement, status: "active", payment_verified: true, advertiser_status: "active", advertiser_name: name,
  start_at: new Date(NOW - startHoursAgo * 3_600_000).toISOString(), end_at: new Date(NOW + 86_400_000).toISOString(), target_pages: pages, slot_number: null, creatives: [cr],
});
const snap = (campaigns: SnapshotCampaign[]): ServingSnapshot => ({
  settings: { ads_enabled: true, default_slot_count: 10 },
  formats: [fmt("CONTENT_BANNER", ["image", "video"]), fmt("ALL_SLOTS", ["image", "video"]), fmt("STUDIO", ["image", "video", "link"], { rotation_seconds: null, slot_count: 5 })],
  placements: [
    { code: "feed_banner", format_code: "CONTENT_BANNER", page_scope: ["feed"], enabled: true, priority: 100 },
    { code: "all_slots", format_code: "ALL_SLOTS", page_scope: ["all_pages"], enabled: true, priority: 100 },
    { code: STUDIO_PLACEMENT, format_code: "STUDIO", page_scope: ["all_pages"], enabled: true, priority: 100 },
  ],
  campaigns,
});
const studio = (s: ServingSnapshot) => eligibleForPlacement(s, STUDIO_PLACEMENT, NOW).map((a) => a.c);

describe("Apps Studio takes All-slots ads, 5 at most (owner: \"above 5 shows elsewhere and not there\")", () => {
  it("the Studio's own buyers first, then All-slots ads oldest first, cut at 5 — the 6th still runs in every other slot", () => {
    const all = [1, 2, 3, 4, 5].map((i) => campaign(`all-${i}`, "all_slots", creative("ALL_SLOTS", i === 2 ? "video" : "image"), 10 - i));
    const s = snap([...all, campaign("own", STUDIO_PLACEMENT, creative("STUDIO", "image"))]);
    expect(studio(s)).toEqual(["own", "all-1", "all-2", "all-3", "all-4"]);
    expect(eligibleForPlacement(s, "feed_banner", NOW).map((a) => a.c)).toContain("all-5");
  });

  it("only an All-slots ad aimed at every page (\"global\") — one aimed at the feed alone stays out", () => {
    const s = snap([
      campaign("global", "all_slots", creative("ALL_SLOTS", "image"), 3, ["all_pages"]),
      campaign("untargeted", "all_slots", creative("ALL_SLOTS", "image"), 2, []),
      campaign("feed-only", "all_slots", creative("ALL_SLOTS", "image"), 1, ["feed"]),
    ]);
    expect(studio(s)).toEqual(["global", "untargeted"]);
    expect(allSlotsReachesStudio(["feed"])).toBe(false);
    expect(allSlotsReachesStudio(["feed", "all_pages"])).toBe(true);
  });

  it("apps only: WhatsApp, Telegram, Facebook, Instagram and X links never take a Studio spot — but keep every other slot", () => {
    const social = ["https://wa.me/2348012345678", "https://t.me/shop", "https://www.facebook.com/shop", "https://instagram.com/shop", "https://x.com/shop", "https://twitter.com/shop"];
    const s = snap([
      ...social.map((u, i) => campaign(`s${i}`, "all_slots", creative("ALL_SLOTS", "image", { destination_url: u }))),
      campaign("app", "all_slots", creative("ALL_SLOTS", "image", { destination_url: "https://play.google.com/store/apps/details?id=x" })),
    ]);
    expect(studio(s)).toEqual(["app"]);
    expect(eligibleForPlacement(s, "feed_banner", NOW)).toHaveLength(7);
  });

  it("a website-only ad (no picture) serves in the Studio and nowhere else", () => {
    const s = snap([campaign("site", STUDIO_PLACEMENT, creative("STUDIO", "link"))]);
    const [ad] = eligibleForPlacement(s, STUDIO_PLACEMENT, NOW);
    expect(ad?.mediaType).toBe("link");
    expect(ad?.media).toBe("");
    expect(eligibleForPlacement(s, "feed_banner", NOW)).toEqual([]);
  });

  it("teeth: a link creative is refused by a format that does not take links, and a picture-less image still is not served", () => {
    const s = snap([campaign("bad", "feed_banner", creative("CONTENT_BANNER", "link"))]);
    expect(eligibleForPlacement(s, "feed_banner", NOW)).toEqual([]);
    const noMedia = snap([campaign("img", "feed_banner", creative("CONTENT_BANNER", "image", { media_url: null }))]);
    expect(eligibleForPlacement(noMedia, "feed_banner", NOW)).toEqual([]);
  });
});

describe("social links (the TS rule and its SQL twin in 0337 agree)", () => {
  it("recognises the chat and social hosts, and not look-alike words inside other hosts", () => {
    for (const u of ["https://wa.me/1", "https://api.whatsapp.com/send?phone=1", "https://chat.whatsapp.com/abc", "https://t.me/x", "https://telegram.me/x", "https://m.facebook.com/x", "https://fb.me/x", "https://www.instagram.com/x", "https://x.com/x", "https://mobile.twitter.com/x"]) {
      expect(isSocialDestination(u), u).toBe(true);
    }
    for (const u of ["https://box.com", "https://fax.com/x", "https://myfacebook.shop", "https://instagramtools.app", "https://converteasy.app", "not a url", null]) {
      expect(isSocialDestination(u), String(u)).toBe(false);
    }
  });

  it("0337's ad_is_social_destination lists the same hosts", () => {
    const sql = src("supabase/migrations/0337_ad_studio_slot.sql");
    const ts = src("lib/ads-platform/studio.ts");
    const hostsOf = (s: string) => /\(whatsapp\\\.\(com\|net\)[^$]*?t\\\.co\)/.exec(s)?.[0];
    expect(hostsOf(sql)).toBeTruthy();
    expect(hostsOf(sql)).toBe(hostsOf(ts));
  });

  it("the Studio-full discount row's id is the one 0337 seeds and syncs", () => {
    const sql = src("supabase/migrations/0337_ad_studio_slot.sql");
    expect(sql.split(STUDIO_FULL_PROMOTION_ID).length - 1).toBeGreaterThanOrEqual(2);
  });
});

describe("WhatsApp ads open with a greeting naming the business (owner, 2026-12-03)", () => {
  const greeting = "Hello Mama Put, I'm from Frenzsave. I would like to know more about Mama Put.";

  it("fills the message on wa.me and api.whatsapp.com chat links", () => {
    expect(whatsAppIntro("  Mama   Put ")).toBe(greeting);
    expect(new URL(withWhatsAppIntro("https://wa.me/2348012345678", "Mama Put")).searchParams.get("text")).toBe(greeting);
    const api = new URL(withWhatsAppIntro("https://api.whatsapp.com/send?phone=2348012345678", "Mama Put"));
    expect(api.searchParams.get("phone")).toBe("2348012345678");
    expect(api.searchParams.get("text")).toBe(greeting);
  });

  it("keeps an advertiser's own message, and leaves links that cannot take one as they are", () => {
    expect(withWhatsAppIntro("https://wa.me/2348012345678?text=Hi%20there", "Mama Put")).toBe("https://wa.me/2348012345678?text=Hi%20there");
    for (const u of ["https://chat.whatsapp.com/AbCdEf", "https://wa.me/message/XYZ123", "https://wa.me/", "https://shop.example.com/?text=x"]) expect(withWhatsAppIntro(u, "Mama Put")).toBe(u);
  });

  it("every ad's link in the serving payload carries it — the sponsor is the campaign's brand", () => {
    const s = snap([campaign("wa", "feed_banner", creative("CONTENT_BANNER", "image", { destination_url: "https://wa.me/2348012345678" }), 1, [], "Mama Put")]);
    const ad = buildServingPayload(s, 1, NOW).placements.feed_banner?.ads[0];
    expect(new URL(ad!.url).searchParams.get("text")).toBe(greeting);
  });
});

describe("the Studio sheet and its runtime", () => {
  it("is titled Apps Studio — Apps Recommended for you — and the button keeps its word Studio", () => {
    const c = src("features/more-from-studio/studio-more.tsx");
    expect(c).toContain(">\n                Apps Studio\n");
    expect(c).toContain("Apps Recommended for you");
    expect(c).toContain('<CubeFace label="Studio"');
    expect(c).not.toContain("Other apps from the team behind Frenz");
  });

  it("the runtime is a static file fetched on intent, valid JavaScript, and never writes markup from ad text", () => {
    const js = src("public/studio-ads.js");
    expect(() => new Function(js)).not.toThrow();
    expect(js).not.toMatch(/innerHTML|insertAdjacentHTML|document\.write/);
    expect(js).toContain("studio_page");
    // it reads the shared, CDN-cached payload — no new endpoint
    expect(js).toContain('"/api/ads/self?b="');
    const model = src("lib/more-from-studio/studio-ads.ts");
    expect(model).toMatch(/STUDIO_ADS_SCRIPT = "\/studio-ads\.js\?v=\d+"/);
  });
});
