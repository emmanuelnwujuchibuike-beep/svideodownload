import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import {
  AD_IMAGE_TYPES,
  ADMIN_ONLY_FORMATS,
  ADMIN_ONLY_PLACEMENTS,
  ADVERTISING_RULES_VERSION,
  appFormats,
  BUNDLED_PLACEMENTS,
  campaignStatusText,
  detailsProblems,
  durationsFor,
  EMPTY_FORM,
  fromPrice,
  menuState,
  moneyText,
  normalizeLink,
  parseAdMenu,
  pauseAction,
  PAYMENT_TEXT,
  placementsFor,
  RULES_CHECKBOX_TEXT,
  TEXT_LIMITS,
} from "./ad-spec";

// the website's files, read as text (the app's CI has no website packages)
const web = (p: string) => readFileSync(resolve(__dirname, "../../../../../", p), "utf8");
const listIn = (src: string, name: string) => {
  const m = new RegExp(`export const ${name}[^=]*= \\[([^\\]]*)\\]`).exec(src);
  if (!m) throw new Error(`${name} not found`);
  return [...(m[1] ?? "").matchAll(/"([^"]+)"/g)].map((x) => x[1]);
};
const stringIn = (src: string, name: string) => {
  const m = new RegExp(`export const ${name}\\s*=\\s*"([^"]+)"`).exec(src);
  if (!m) throw new Error(`${name} not found`);
  return m[1];
};

describe("the app's copy of the website's ad rules", () => {
  const offer = web("lib/ads-platform/offer.ts");
  const rules = web("lib/ads-platform/rules.ts");
  it("never offers what the website never offers", () => {
    expect([...ADMIN_ONLY_FORMATS]).toEqual(listIn(offer, "ADMIN_ONLY_FORMATS"));
    expect([...ADMIN_ONLY_PLACEMENTS]).toEqual(listIn(offer, "ADMIN_ONLY_PLACEMENTS"));
    expect([...BUNDLED_PLACEMENTS]).toEqual(listIn(offer, "BUNDLED_PLACEMENTS"));
  });
  it("agrees to the rules version and wording the server checks", () => {
    expect(ADVERTISING_RULES_VERSION).toBe(stringIn(rules, "ADVERTISING_RULES_VERSION"));
    expect(rules.replace(/\s+/g, " ")).toContain(RULES_CHECKBOX_TEXT);
  });
  it("sends only picture types the server takes", () => {
    expect([...AD_IMAGE_TYPES]).toEqual(listIn(web("lib/ads-platform/creative-validation.ts"), "IMAGE_MIME_TYPES"));
  });
  it("keeps the website's text limits", () => {
    const m = /export const TEXT_LIMITS = (\{[^}]+\})/.exec(web("lib/ads-platform/application.ts"));
    expect(m).not.toBeNull();
    expect(TEXT_LIMITS).toEqual(JSON.parse((m?.[1] ?? "{}").replace(/(\w+):/g, '"$1":')));
  });
  it("has words for every payment state", () => {
    const m = /state: ("[^;]+);/.exec(web("lib/ads-platform/payment-server.ts"));
    const states = [...(m?.[1] ?? "").matchAll(/"(\w+)"/g)].map((x) => x[1]).sort();
    expect(states.length).toBeGreaterThan(5);
    expect(Object.keys(PAYMENT_TEXT).sort()).toEqual(states);
  });
  it("the readers have teeth", () => {
    expect(() => listIn("export const X = 1", "ADMIN_ONLY_FORMATS")).toThrow();
    expect(stringIn('export const V = "a"', "V")).toBe("a");
  });
});

const RAW = {
  v: 1,
  settings: { ads_enabled: true, applications_open: true, display_currency: "USD" },
  formats: [
    { code: "CARD", name: "Card", description: null, media_types: ["image", "video"], width: 320, height: 200, min_width: 300, min_height: 150 },
    { code: "VIDEO", name: "Video", description: null, media_types: ["video"], width: 1080, height: 1920, min_width: null, min_height: null },
    { code: "TOP_BANNER", name: "Top", description: null, media_types: ["image"], width: null, height: 40, min_width: null, min_height: null },
  ],
  placements: [
    { code: "feed_card", name: "Feed", description: null, format_code: "CARD" },
    { code: "unpriced", name: "Unpriced", description: null, format_code: "CARD" },
    { code: "reel", name: "Reel", description: null, format_code: "VIDEO" },
    { code: "global_top_banner", name: "Top", description: null, format_code: "TOP_BANNER" },
  ],
  durations: [
    { id: "d7", name: "1 week", days: "7" },
    { id: "d30", name: "1 month", days: 30 },
  ],
  prices: [
    { placement_code: "feed_card", duration_id: "d7", currency: "USD", price_minor: "1500" },
    { placement_code: "feed_card", duration_id: "d30", currency: "USD", price_minor: 4000 },
    { placement_code: "feed_card", duration_id: "d30", currency: "NGN", price_minor: 1 },
    { placement_code: "reel", duration_id: "d7", currency: "USD", price_minor: 900 },
    { placement_code: "global_top_banner", duration_id: "d7", currency: "USD", price_minor: 100 },
  ],
  promotions: [],
};

describe("the menu", () => {
  const m = parseAdMenu(RAW)!;
  it("offers picture formats with a priced placement, never admin-only ones", () => {
    expect(appFormats(m).map((f) => f.code)).toEqual(["CARD"]);
    expect(placementsFor(m, "CARD").map((p) => p.code)).toEqual(["feed_card"]);
    expect(durationsFor(m, "feed_card").map((d) => d.days)).toEqual([7, 30]);
    expect(fromPrice(m, "CARD")).toBe(1500);
    expect(menuState(m)).toBe("open");
  });
  it("is closed, website-only or unavailable when it should be", () => {
    expect(menuState(parseAdMenu({ ...RAW, settings: { ...RAW.settings, applications_open: false } }))).toBe("closed");
    expect(menuState(parseAdMenu({ ...RAW, settings: { ...RAW.settings, fixed_enabled: false } }))).toBe("website_only");
    expect(menuState(parseAdMenu({ ...RAW, v: 2 }))).toBe("unavailable");
    expect(parseAdMenu({ ...RAW, prices: null })).toBeNull();
  });
  it("words money like the website", () => {
    expect(moneyText(1500, "USD")).toBe("$15");
    expect(moneyText(1550, "USD")).toBe("$15.50");
    expect(moneyText(125000, "NGN")).toBe("₦1,250");
    expect(moneyText(1, "CREDIT")).toBe("1 credit");
  });
});

describe("the form and the campaigns", () => {
  it("says what is missing", () => {
    expect(detailsProblems(EMPTY_FORM, false)).toHaveLength(4);
    expect(detailsProblems({ ...EMPTY_FORM, businessName: "Acme", name: "Launch", link: "acme.com" }, true)).toEqual([]);
    expect(detailsProblems({ ...EMPTY_FORM, businessName: "Acme", name: "Launch", headline: "Hi", link: "javascript:alert(1)" }, true)).toHaveLength(1);
    expect(normalizeLink(" acme.com ")).toBe("https://acme.com");
  });
  it("reads status and pause from the server's status", () => {
    expect(campaignStatusText({ status: "active", status_reason: null, start_at: "2999-01-01T00:00:00Z" })).toBe("Scheduled");
    expect(campaignStatusText({ status: "paused", status_reason: "admin", start_at: null })).toBe("Paused by Frenzsave");
    expect(pauseAction({ status: "active", status_reason: null })).toBe("pause");
    expect(pauseAction({ status: "paused", status_reason: "advertiser_paused" })).toBe("resume");
    expect(pauseAction({ status: "paused", status_reason: "admin" })).toBeNull();
  });
});
