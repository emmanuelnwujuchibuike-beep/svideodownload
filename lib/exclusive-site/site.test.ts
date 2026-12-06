import { existsSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { BLUR_STILL_WIDTH_FOR } from "@/lib/sub/blur-level";
import { DEFAULT_EARN_FACTS, earnGuides } from "@/lib/seo/earn-guides";
import { SUBSITES } from "@/lib/subsites/registry";
import { routeSubsites } from "@/lib/subsites/route";

import { EARN_GUIDE_SLUGS, EXCLUSIVE_ROUTING, EXCLUSIVE_SITE_PAGES, LEGACY_EARN_REDIRECTS, exclusiveSiteHref } from "./site";

/*
  exclusive.frenzsave.com (owner, 2026-12-05: "Earn site, /earn moves"): /earn and its guides move here with a permanent
  redirect; /earn/start, the Exclusive feed and everything that needs the session stay on frenzsave.com.
*/

const route = (host: string, path: string) => routeSubsites(SUBSITES, { host, path, search: "", proto: "https:" });
const src = (f: string) => readFileSync(f, "utf8");

describe("exclusive.frenzsave.com routing", () => {
  it("the slugs written out for the middleware are exactly the earning guides (with every feature on)", () => {
    const all = earnGuides({ ...DEFAULT_EARN_FACTS, affiliate: { ...DEFAULT_EARN_FACTS.affiliate, enabled: true } });
    const slugs = all.filter((g) => g.path.startsWith("/earn/")).map((g) => g.path.slice("/earn/".length));
    expect([...EARN_GUIDE_SLUGS].sort()).toEqual(slugs.sort());
    // teeth: a guide added to lib/seo/earn-guides.ts without its slug here would differ
    expect([...EARN_GUIDE_SLUGS, "a-new-guide"].sort()).not.toEqual(slugs.sort());
  });

  it("frenzsave.com/earn and every guide move here permanently; /earn/start stays", () => {
    expect(route("frenzsave.com", "/earn")).toEqual({ kind: "redirect", to: "https://exclusive.frenzsave.com/" });
    expect(route("www.frenzsave.com", "/earn/withdraw-to-nigerian-banks")).toEqual({ kind: "redirect", to: "https://exclusive.frenzsave.com/withdraw-to-nigerian-banks" });
    for (const s of EARN_GUIDE_SLUGS) expect(route("frenzsave.com", `/earn/${s}`).kind, s).toBe("redirect");
    // the sign-in door is a handler on the main site — never moved
    expect(route("frenzsave.com", "/earn/start")).toEqual({ kind: "pass" });
    expect(LEGACY_EARN_REDIRECTS["/earn/start"]).toBeUndefined();
    // the member pages stay too
    for (const p of ["/exclusive", "/exclusive/earnings", "/earnings"]) expect(route("frenzsave.com", p), p).toEqual({ kind: "pass" });
  });

  it("on the subdomain: its pages are served, an old /earn path lands on its page, anything else goes home to frenzsave.com", () => {
    expect(route("exclusive.frenzsave.com", "/")).toEqual({ kind: "rewrite", to: "/exclusive-site" });
    expect(route("exclusive.frenzsave.com", "/ways-to-earn")).toEqual({ kind: "rewrite", to: "/exclusive-site/ways-to-earn" });
    expect(route("exclusive.frenzsave.com", "/sitemap.xml")).toEqual({ kind: "rewrite", to: "/exclusive-site/sitemap.xml" });
    expect(route("exclusive.frenzsave.com", "/earn/ways-to-earn")).toEqual({ kind: "redirect", to: "https://exclusive.frenzsave.com/ways-to-earn" });
    expect(route("exclusive.frenzsave.com", "/earn/start")).toEqual({ kind: "redirect", to: "https://www.frenzsave.com/earn/start" });
    expect(route("exclusive.frenzsave.com", "/login")).toEqual({ kind: "redirect", to: "https://www.frenzsave.com/login" });
    // the internal folder is never a public address on the main host
    expect(route("frenzsave.com", "/exclusive-site/ways-to-earn")).toEqual({ kind: "redirect", to: "https://exclusive.frenzsave.com/ways-to-earn" });
    // the home, every earning guide and the keyword hub (/guides)
    expect(EXCLUSIVE_SITE_PAGES).toHaveLength(EARN_GUIDE_SLUGS.length + 2);
    expect(SUBSITES).toContain(EXCLUSIVE_ROUTING);
  });

  it("links written in the guides: guides stay here, /earn/start and the rest leave for frenzsave.com", () => {
    expect(exclusiveSiteHref("/earn")).toBe("/");
    expect(exclusiveSiteHref("/earn/ways-to-earn")).toBe("/ways-to-earn");
    expect(exclusiveSiteHref("/earn/start")).toBe("https://www.frenzsave.com/earn/start");
    expect(exclusiveSiteHref("/dmca")).toBe("https://www.frenzsave.com/dmca");
    expect(exclusiveSiteHref("https://example.com/x")).toBe("https://example.com/x");
    // teeth: an unknown /earn path is not mistaken for a guide here
    expect(exclusiveSiteHref("/earn/not-a-guide")).toBe("https://www.frenzsave.com/earn/not-a-guide");
  });
});

describe("exclusive.frenzsave.com shows no member's post", () => {
  const ILLUSTRATIONS = "features/exclusive-site/illustrations.tsx";

  it("the feed and blur pictures are the site's own illustration files, made at the stored preview widths", () => {
    const s = src(ILLUSTRATIONS);
    for (const f of ["sample.webp", "sample-20.webp", "sample-32.webp"]) {
      expect(s, f).toContain(`/exclusive-site/${f}`);
      expect(existsSync(`public/exclusive-site/${f}`), f).toBe(true);
    }
    // the stills match the widths the product stores (lib/sub/blur-level.ts): Medium/Strong 20, Light 32
    expect([BLUR_STILL_WIDTH_FOR.medium, BLUR_STILL_WIDTH_FOR.light]).toEqual([20, 32]);
    // teeth: a missing illustration is caught
    expect(existsSync("public/exclusive-site/missing.webp")).toBe(false);
  });

  it("no page of the site reads members' posts or the media store", () => {
    const files = ["app/exclusive-site/view.tsx", "app/exclusive-site/[slug]/view.tsx", "features/exclusive-site/guide.tsx", ILLUSTRATIONS];
    const member = /lib\/sub\/(posts|server)|lib\/social|supabase|media\.frenzsave\.com|getHomeFeed/;
    for (const f of files) expect(src(f), f).not.toMatch(member);
    // every picture says it is an illustration
    expect(src(ILLUSTRATIONS).match(/Illustration:/g)?.length).toBeGreaterThanOrEqual(3);
    // teeth
    expect('import { listSubPosts } from "@/lib/sub/posts"').toMatch(member);
  });
});
