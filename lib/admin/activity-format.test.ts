import { describe, expect, it } from "vitest";

import { eventDetail, eventLabel, NOTABLE } from "./activity-format";

describe("activity — eventLabel", () => {
  it("uses the Event Registry label for a known type", () => {
    expect(eventLabel("ad_click")).toBe("Ad click");
    expect(eventLabel("subscribe")).toBe("Subscribe");
  });
  it("falls back to the raw type for an unknown one", () => {
    expect(eventLabel("something_new")).toBe("something_new");
  });
});

describe("activity — eventDetail", () => {
  it("pulls the meaningful field per type", () => {
    expect(eventDetail("ad_click", { zone: "download_result_page" })).toBe("download_result_page");
    expect(eventDetail("subscribe", { plan: "pro" })).toBe("pro");
    expect(eventDetail("affiliate_click", { offerId: "x" })).toBe("x");
  });
  it("is null when there's nothing useful or no metadata", () => {
    expect(eventDetail("ad_click", {})).toBeNull();
    expect(eventDetail("download", { platform: "tiktok" })).toBeNull();
    expect(eventDetail("subscribe", null)).toBeNull();
  });
});

describe("activity — NOTABLE set", () => {
  it("includes what an operator wants to see and excludes the noise", () => {
    expect(NOTABLE.has("ad_click")).toBe(true);
    expect(NOTABLE.has("subscribe")).toBe(true);
    // Downloads render from the canonical `downloads` table, never the event
    // type too — otherwise the same download shows twice (e:<id> and d:<id>).
    expect(NOTABLE.has("download")).toBe(false);
    // These would flood the feed and are deliberately excluded.
    expect(NOTABLE.has("api_call")).toBe(false);
    expect(NOTABLE.has("experiment_exposure")).toBe(false);
  });
});

describe("a download-limit hit is titled by the person and the limit (owner 12-01) — never an upgrade prompt", async () => {
  const { limitHitTitle } = await import("./activity-format");
  it("member name, else email, else guest", () => {
    expect(limitHitTitle({ member: "Emma (@emma)", period: "day" })).toBe("Emma (@emma) hit daily limit");
    expect(limitHitTitle({ email: "e@x.com", period: "week" })).toBe("e@x.com hit weekly limit");
    expect(limitHitTitle({ audience: "guest", period: "sign_in" })).toBe("A guest hit daily limit");
  });
});
