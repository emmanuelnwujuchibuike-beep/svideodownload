import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { placesLine, playLine, promoteModels, promotePeriods, stepTarget, viewPresets, type Views } from "./promote-spec";

const views: Views = { rate_per_1000_minor: 300, min: 1000, max: 1_000_000, step: 1000, periods: [{ duration_id: "v7", name: "7 days", days: 7 }] };
const menu = { enabled: true, currency: "USD", periods: [{ duration_id: "d7", name: "7 days", days: 7, currency: "USD", price_minor: 5000 }], views };

describe("promote choices come from the server's menu", () => {
  it("view presets are whole steps within the limit", () => {
    expect(viewPresets(views)).toEqual([1000, 5000, 10_000, 50_000, 100_000]);
    expect(viewPresets({ ...views, max: 20_000 })).toEqual([1000, 5000, 10_000]);
    expect(viewPresets({ ...views, min: 1500, step: 1000 })).toEqual([2000, 8000, 15_000, 75_000, 150_000]);
  });
  it("stepping stays in the limits", () => {
    expect(stepTarget(views, 1000, -1)).toBe(1000);
    expect(stepTarget(views, 1000, 1)).toBe(2000);
    expect(stepTarget({ ...views, max: 5000 }, 5000, 1)).toBe(5000);
  });
  it("by views only when the admin sells views; by days carries the admin's price", () => {
    expect(promoteModels(menu)).toEqual(["fixed_period", "views_based"]);
    expect(promoteModels({ ...menu, views: null })).toEqual(["fixed_period"]);
    expect(promotePeriods(menu, "fixed_period")).toEqual([{ id: "d7", name: "7 days", priceMinor: 5000 }]);
    // teeth: by views the app never shows a made-up total — the locked quote is the price
    expect(promotePeriods(menu, "views_based")[0]!.priceMinor).toBeNull();
  });
  it("words", () => {
    expect(placesLine(["Feed"])).toBe("Feed");
    expect(placesLine(["Feed", "Reels", "Stories"])).toBe("Feed, Reels and Stories");
    expect(placesLine(["Feed", "Reels", "Stories", "Banner", "Downloads"])).toBe("Feed, Reels and 3 more");
    expect(playLine("video", 75, [{ playSeconds: 30 }, { playSeconds: 15 }])).toContain("first 15s");
    expect(playLine("video", 20, [{ playSeconds: 20 }])).toBeNull();
    expect(playLine("image", null, [{ playSeconds: null }])).toBeNull();
  });
});

describe("the screens", () => {
  const screen = readFileSync(resolve(__dirname, "../../app/promote.tsx"), "utf8");
  it("pays from the wallet with the device check, and never sends an amount", () => {
    expect(screen).toContain("confirmWalletPayment(");
    expect(screen).toContain("payAdCampaign({ campaignId, quoteId: quote.quoteId, wallet: true })");
    expect(screen).not.toMatch(/amount\s*:/);
  });
  it("makes the ad from the post: create, then lock the price", () => {
    expect(screen).toContain("createPromotion(");
    expect(screen).toContain("submitPromotion(");
    expect(screen).not.toContain("uploadAdPicture");
  });
  it("is reachable from your own post", () => {
    expect(readFileSync(resolve(__dirname, "../feed/PostMenu.tsx"), "utf8")).toContain('pathname: "/promote"');
    expect(readFileSync(resolve(__dirname, "../../app/post/[id].tsx"), "utf8")).toContain('pathname: "/promote"');
  });
});
