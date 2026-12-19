import { beforeEach, describe, expect, it, vi } from "vitest";

/*
  createPromotion against an in-memory database: the rows it writes are the artifact. The rules it applies are
  promote-rules (tested there); this proves they are applied — one campaign per fitting placement, one creative per
  campaign in THAT placement's format, the views split with the remainder on the first, a full placement left out,
  and nothing written for a post that can't be promoted.
*/
vi.mock("server-only", () => ({}));
vi.mock("./creative-moderation", () => ({ moderateCreative: vi.fn(async () => ({ status: "passed", labels: [] })) }));
vi.mock("@/lib/site", () => ({ SITE_URL: "https://frenz.test" }));

type Row = Record<string, unknown>;
let tables: Record<string, Row[]>;
let rpcs: Record<string, unknown>;

function query(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let op: { kind: "select" | "update" | "insert"; patch?: Row | Row[]; head?: boolean } = { kind: "select" };
  const rows = () => (tables[table] ??= []).filter((r) => filters.every((f) => f(r)));
  const run = () => {
    if (op.kind === "insert") {
      const list = Array.isArray(op.patch) ? op.patch : [op.patch!];
      (tables[table] ??= []).push(...list.map((r) => ({ ...r })));
      return { data: null, error: null };
    }
    if (op.kind === "update") {
      for (const r of rows()) Object.assign(r, op.patch);
      return { data: null, error: null };
    }
    const data = rows();
    return { data, error: null, count: data.length };
  };
  const q = {
    select: (_f?: string, o?: { head?: boolean }) => ((op = { ...op, head: o?.head }), q),
    insert: (patch: Row | Row[]) => ((op = { kind: "insert", patch }), q),
    update: (patch: Row) => ((op = { kind: "update", patch }), q),
    eq: (k: string, v: unknown) => (filters.push((r) => r[k] === v), q),
    neq: (k: string, v: unknown) => (filters.push((r) => r[k] !== v), q),
    in: (k: string, v: unknown[]) => (filters.push((r) => v.includes(r[k])), q),
    limit: () => q,
    maybeSingle: async () => ({ data: rows()[0] ?? null, error: null }),
    single: async () => ({ data: rows()[0] ?? null, error: null }),
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => Promise.resolve(run()).then(res, rej),
  };
  return q;
}
const db = { from: query, rpc: async (name: string) => ({ data: rpcs[name] ?? null, error: rpcs[name] ? null : { message: "missing" } }) };

const USER = "11111111-1111-4111-8111-111111111111";
const POST = "22222222-2222-4222-8222-222222222222";
const fmt = (code: string, media: string[], max: number | null) => ({ code, name: code, media_types: media, max_duration_seconds: max, aspect_ratio: "9:16" });
const place = (code: string, format_code: string) => ({ code, name: code, description: null, format_code, page_scope: ["all_pages"] });
const catalog = () => ({
  v: 1,
  settings: { ads_enabled: true, applications_open: true, multi_placement_enabled: true, max_placements_per_application: 10, display_currency: "USD", default_slot_count: 10 },
  formats: [fmt("FEED_VIDEO", ["image", "video"], 30), fmt("BANNER", ["image", "video"], 15), fmt("STUDIO", ["link"], null)],
  placements: [place("feed", "FEED_VIDEO"), place("reels", "FEED_VIDEO"), place("banner", "BANNER"), place("studio_page", "STUDIO")],
  durations: [{ id: "d7", name: "7 days", days: 7 }],
  prices: [],
  promotions: [],
  at: "",
});
const menu = { enabled: true, currency: "USD", periods: [{ duration_id: "d7", name: "7 days", days: 7, currency: "USD", price_minor: 5000 }], views: { rate_per_1000_minor: 300, min: 1000, max: 1_000_000, step: 1000, periods: [{ duration_id: "d7", name: "7 days", days: 7 }] } };

beforeEach(() => {
  tables = {
    posts: [{ id: POST, publisher_id: USER, platform: "frenz", status: "published", visibility: "public", audience: "public", media_kind: "video", media_url: "https://cdn.test/v.mp4", thumbnail_url: "https://cdn.test/t.jpg", duration_sec: 75, media_width: 720, media_height: 1280, title: "My new dance", is_nsfw: false, nsfw_locked: false, archived_at: null, scheduled_at: null }],
    ad_placements: ["feed", "reels", "banner", "studio_page"].map((code) => ({ id: `pl-${code}`, code })),
    advertisers: [{ id: "adv1", user_id: USER, status: "active", business_name: "Ada" }],
    profiles: [{ id: USER, display_name: "Ada", handle: "ada" }],
    ad_platform_settings: [{ max_open_drafts: 10 }],
    ad_campaigns: [],
    ad_creatives: [],
  };
  rpcs = { ad_catalog: catalog(), ad_everywhere_catalog: menu, ad_slot_availability: { placements: [] } };
});

const { createPromotion } = await import("./promote-server");

describe("createPromotion", () => {
  it("one campaign per fitting placement, each with its own creative in that placement's format — never the Studio", async () => {
    const r = await createPromotion(db as never, USER, { postId: POST, pricingModel: "fixed_period", durationId: "d7", targetViews: null });
    expect(r.placements.sort()).toEqual(["banner", "feed", "reels"]);
    const camps = tables.ad_campaigns!;
    expect(camps).toHaveLength(3);
    expect(new Set(camps.map((c) => c.application_id))).toEqual(new Set([r.campaignId]));
    expect(camps.every((c) => c.bundle === "everywhere" && c.promoted_post_id === POST && c.status === "draft")).toBe(true);
    const cr = tables.ad_creatives!;
    expect(cr).toHaveLength(3);
    for (const c of camps) {
      const mine = cr.filter((x) => x.campaign_id === c.id);
      expect(mine).toHaveLength(1);
      const want = c.placement_id === "pl-banner" ? "BANNER" : "FEED_VIDEO";
      expect(mine[0]!.format_code).toBe(want);
      // a 75 s post plays the format's limit, and the creative's length says so (the serving check reads it)
      const cap = want === "BANNER" ? 15 : 30;
      expect(mine[0]!.play_seconds).toBe(cap);
      expect(mine[0]!.duration_seconds).toBe(cap);
      expect(mine[0]!.media_url).toBe("https://cdn.test/v.mp4");
      expect(mine[0]!.destination_url).toBe(`https://frenz.test/p/${POST}`);
    }
  });

  it("by views: the target is split across the campaigns, the remainder on the first id", async () => {
    await createPromotion(db as never, USER, { postId: POST, pricingModel: "views_based", durationId: "d7", targetViews: 10_000 });
    const camps = tables.ad_campaigns!;
    const shares = camps.map((c) => c.target_views as number);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(10_000);
    const first = [...camps].sort((a, b) => String(a.id).localeCompare(String(b.id)))[0]!;
    expect(first.target_views).toBe(3334);
    expect(camps.every((c) => c.bundle_target_views === 10_000 && c.pricing_model === "views_based")).toBe(true);
  });

  it("a full placement is left out before anyone pays for it", async () => {
    rpcs.ad_slot_availability = { placements: [{ code: "reels", capacity: 5, taken: 5 }] };
    const r = await createPromotion(db as never, USER, { postId: POST, pricingModel: "fixed_period", durationId: "d7", targetViews: null });
    expect(r.placements).not.toContain("reels");
  });

  it.each([
    ["someone else's post", { publisher_id: "33333333-3333-4333-8333-333333333333" }, "promote_not_yours"],
    ["a saved video", { platform: "tiktok" }, "promote_not_your_upload"],
    ["a private post", { visibility: "private" }, "promote_not_public"],
    ["a mature post", { is_nsfw: true }, "promote_mature"],
  ])("teeth: %s writes nothing", async (_n, patch, code) => {
    Object.assign(tables.posts![0]!, patch);
    await expect(createPromotion(db as never, USER, { postId: POST, pricingModel: "fixed_period", durationId: "d7", targetViews: null })).rejects.toMatchObject({ code });
    expect(tables.ad_campaigns).toHaveLength(0);
    expect(tables.ad_creatives).toHaveLength(0);
  });

  it("nothing is sold while the admin has Everywhere off, or for a duration it doesn't offer", async () => {
    rpcs.ad_everywhere_catalog = { ...menu, enabled: false };
    await expect(createPromotion(db as never, USER, { postId: POST, pricingModel: "fixed_period", durationId: "d7", targetViews: null })).rejects.toMatchObject({ code: "everywhere_disabled" });
    rpcs.ad_everywhere_catalog = menu;
    await expect(createPromotion(db as never, USER, { postId: POST, pricingModel: "fixed_period", durationId: "d30", targetViews: null })).rejects.toMatchObject({ code: "duration_unavailable" });
    await expect(createPromotion(db as never, USER, { postId: POST, pricingModel: "views_based", durationId: "d7", targetViews: 1500 })).rejects.toMatchObject({ code: "target_invalid" });
    expect(tables.ad_campaigns).toHaveLength(0);
  });
});
