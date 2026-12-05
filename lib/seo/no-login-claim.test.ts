import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/*
  Owner, 2026-11-28: "remove the no login claim". Since 2026-11-27 a guest's FIRST download needs no account and the
  second asks them to sign up (lib/downloads/guest-gate.ts), so "no login" / "no account needed" to download is false.
  The public copy that carried it must not grow it back. (Not logging in to INSTAGRAM / FACEBOOK is true and allowed.)
*/
const FILES = [
  "app/(marketing)/[downloader]/page.tsx",
  "app/(download)/download-site/page.tsx",
  "app/(download)/download-site/[downloader]/page.tsx",
  "features/download-site/chrome.tsx",
  "app/(marketing)/blog/[slug]/page.tsx",
  "app/(marketing)/features/page.tsx",
  "app/(marketing)/support/page.tsx",
  "features/profile-landing/anonymous-profile.tsx",
  "lib/assistant/knowledge.ts",
  "lib/seo/blog.ts",
  "lib/seo/platform-content.ts",
  "lib/seo/download-guides/platforms.ts",
  "lib/seo/download-guides/snapchat.ts",
  "lib/seo/download-guides/tiktok.ts",
  "lib/seo/download-guides/howto.ts",
  "lib/download-site/keywords.ts",
  "features/download-site/keyword-page.tsx",
];
const CLAIM = /no[ -]login|no account needed|no sign-?up (needed|at all)|without an account|no-account/i;

describe("no 'no login' claim for downloading", () => {
  it("none of the public copy says downloading needs no login or account", () => {
    for (const f of FILES) {
      const hit = readFileSync(f, "utf8").split("\n").find((l) => CLAIM.test(l) && !/^\s*(\/\/|\*)/.test(l));
      expect(hit, f).toBeUndefined();
    }
  });

  it("teeth: the old line would be caught", () => {
    expect(CLAIM.test("Free · No login · Works on iPhone, Android & PC")).toBe(true);
    expect(CLAIM.test("You never sign in to Instagram here")).toBe(false);
  });
});
