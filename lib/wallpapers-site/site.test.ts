import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { Wallpaper } from "@/lib/wallpapers";
import { SUBSITES } from "@/lib/subsites/registry";
import { routeSubsites } from "@/lib/subsites/route";

import { categoryTitle, groupShowcase } from "./data";
import { categorySlug, galleryFor } from "./site";

const r = (host: string, p: string, search = "") => routeSubsites(SUBSITES, { host, path: p, search, proto: "https:" });

const w = (id: string, category: string, createdAt: string | null = null): Wallpaper =>
  ({ id, name: `W ${id}`, category, url: `https://cdn.example/${id}.jpg`, thumbUrl: `https://cdn.example/${id}-t.jpg`, downloadUrl: "", likes: 0, saves: 0, comments: 0, views: 0, downloads: 0, width: 1080, height: 1920, createdAt, builtIn: false }) as Wallpaper;

describe("wallpapers.frenzsave.com — a showcase; the gallery never moves (owner, 2026-12-05)", () => {
  it("🔴 frenzsave.com/wallpapers is NEVER redirected — members and the installed app stay in the app", () => {
    for (const p of ["/wallpapers", "/wallpapers/", "/wallpapers?reels=1"]) expect(r("frenzsave.com", p.split("?")[0]!, "?reels=1"), p).toEqual({ kind: "pass" });
    expect(r("www.frenzsave.com", "/wallpapers")).toEqual({ kind: "pass" });
  });

  it("serves its home and its category pages; anything else on the host goes to the main site", () => {
    expect(r("wallpapers.frenzsave.com", "/")).toEqual({ kind: "rewrite", to: "/wallpapers-site" });
    expect(r("wallpapers.frenzsave.com", "/nature")).toEqual({ kind: "rewrite", to: "/wallpapers-site/nature" });
    expect(r("wallpapers.frenzsave.com", "/sci-fi-art")).toEqual({ kind: "rewrite", to: "/wallpapers-site/sci-fi-art" });
    expect(r("wallpapers.frenzsave.com", "/sitemap.xml")).toEqual({ kind: "rewrite", to: "/wallpapers-site/sitemap.xml" });
    // teeth: a nested path or a capital is no category page
    expect(r("wallpapers.frenzsave.com", "/ai/text-to-video")).toEqual({ kind: "redirect", to: "https://www.frenzsave.com/ai/text-to-video" });
    expect(r("wallpapers.frenzsave.com", "/Nature")).toEqual({ kind: "redirect", to: "https://www.frenzsave.com/Nature" });
    // the internal folder is never a public address on the main host
    expect(r("frenzsave.com", "/wallpapers-site/nature")).toEqual({ kind: "redirect", to: "https://wallpapers.frenzsave.com/nature" });
  });

  it("category addresses and the gallery link", () => {
    expect(categorySlug("Nature")).toBe("nature");
    expect(categorySlug(" Sci-Fi  Art ")).toBe("sci-fi-art");
    expect(galleryFor("Sci-Fi Art")).toBe("https://www.frenzsave.com/wallpapers?category=Sci-Fi%20Art");
    expect(galleryFor(null)).toBe("https://www.frenzsave.com/wallpapers");
    expect(categoryTitle("anime")).toBe("Anime wallpapers");
    expect(categoryTitle("Phone Wallpapers")).toBe("Phone Wallpapers");
  });

  it("groups the real library: biggest category first, one page per spelling, newest list only dated ones", () => {
    const s = groupShowcase([w("1", "Nature", "2026-12-01"), w("2", "nature", "2026-12-03"), w("3", "Anime", "2026-12-02"), w("4", "Nature", null), w("5", "", "2026-12-04")]);
    expect(s.total).toBe(5);
    expect(s.categories.map((c) => [c.slug, c.name, c.count])).toEqual([
      ["nature", "Nature", 3],
      ["anime", "Anime", 1],
    ]);
    expect(s.newest.map((x) => x.id)).toEqual(["5", "2", "3", "1"]);
  });

  it("the gallery opens on the category the address names, and only one it really has", () => {
    const src = readFileSync("features/wallpapers/wallpaper-explore.tsx", "utf8");
    expect(src).toContain("initialCategory ? (items.find((w) => w.category.toLowerCase() === initialCategory.toLowerCase())?.category ?? \"all\") : \"all\"");
    expect(readFileSync("app/wallpapers/page.tsx", "utf8")).toContain('alternates: { canonical: "/wallpapers" }');
  });
});
