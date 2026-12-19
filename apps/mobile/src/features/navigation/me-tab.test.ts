import { describe, expect, it } from "vitest";

import { meTabIconUrl } from "./me-tab";

describe("Me tab picture", () => {
  it("no photo or no member keeps the symbol", () => {
    expect(meTabIconUrl("https://x.com", "u1", null)).toBeNull();
    expect(meTabIconUrl("https://x.com", null, "https://a/p.jpg")).toBeNull();
  });
  it("a new photo is a new address (so the cached circle never shows an old face)", () => {
    const a = meTabIconUrl("https://x.com/", "u1", "https://a/p1.jpg");
    const b = meTabIconUrl("https://x.com", "u1", "https://a/p2.jpg");
    expect(a).toMatch(/^https:\/\/x\.com\/api\/v1\/app\/avatar-icon\?u=u1&v=[0-9a-z]+$/);
    expect(a).not.toEqual(b);
    expect(meTabIconUrl("https://x.com", "u1", "https://a/p1.jpg")).toEqual(a);
  });
});
