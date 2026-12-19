import { describe, expect, it } from "vitest";

import { ADMIN_ONLY_HANDLES, profilePath } from "@/lib/social/profile-url";

import { profileLinkPath, profileShareUrl } from "./profile-link";

describe("the apps' profile share link", () => {
  it("is /<handle>, never /u/, for a member's handle", () => {
    expect(profileShareUrl("https://www.frenzsave.com", "danpaul")).toBe("https://www.frenzsave.com/danpaul");
    expect(profileShareUrl("https://www.frenzsave.com/", "@danpaul")).toBe("https://www.frenzsave.com/danpaul");
  });

  it("agrees with the website's profilePath for every handle a member can hold, and the admin-only ones", () => {
    for (const h of ["danpaul", "ada_creates", "x12", "abcdefghij0123456789", ...ADMIN_ONLY_HANDLES, "Bad-Handle", ""]) {
      expect(profileLinkPath(h), h).toBe(profilePath(h));
    }
  });

  it("has teeth: a /u/ link for a member would be caught", () => {
    expect(profileLinkPath("danpaul")).not.toMatch(/^\/u\//);
  });
});
