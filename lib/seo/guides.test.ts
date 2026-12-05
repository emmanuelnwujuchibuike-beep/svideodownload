import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { KLING_MODELS } from "@/lib/ai/kling/config";
import { KLING_SILENT_VIDEO_MODEL, KLING_VIDEO_MODELS } from "@/lib/ai/kling/features/capabilities";
import { GENOMES } from "@/lib/content/genome/registry";
import { LEGACY_EARN_REDIRECTS } from "@/lib/exclusive-site/site";

import { GUIDES, guideSlug, type Guide } from "./guides";

/**
 * The SEO guides (2026-10-09) — every claim on them tied to the real product.
 * Each check names the failure it prevents, and each family has a teeth case.
 */

const ROOT = process.cwd();
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");
const textOf = (g: Guide) => [g.title, g.description, g.h1, g.intro, ...g.blocks.flatMap((b) => [b.h2, ...(b.paragraphs ?? []), ...(b.steps ?? []), ...(b.bullets ?? [])]), ...g.faqs.flatMap((f) => [f.q, f.a]), g.cta.label].join("\n");
const sentences = (g: Guide) => textOf(g).split(/(?<=[.!?])\s+|\n/);
/** Statements only: a heading or a question claims nothing (its answer is checked as a statement). */
const claims = (g: Guide) => sentences(g).filter((x) => !x.trim().endsWith("?") && !g.blocks.some((b) => b.h2 === x.trim()));

/** Where a link lands: a guide, or a real page file in the app. */
function routeExists(href: string): boolean {
  const path = href.split("#")[0]!;
  if (GUIDES.some((g) => g.path === path)) return true;
  if (path === "/") return true;
  // the /earn hub moved to exclusive.frenzsave.com (2026-12-05): it lands on that site's home, a real route there
  if (path === "/earn") return LEGACY_EARN_REDIRECTS[path] === "/" && existsSync(join(ROOT, "app/exclusive-site/route.ts"));
  const candidates = [`app/(marketing)${path}/page.tsx`, `app/(marketing)${path}/route.ts`, `app/(app)${path}/page.tsx`, `app${path}/page.tsx`];
  return candidates.some((c) => existsSync(join(ROOT, c)));
}

describe("SEO guides: one source, unique, complete", () => {
  it("paths, titles and descriptions are unique; every field is filled", () => {
    for (const key of ["path", "title", "description", "h1"] as const) {
      const vals = GUIDES.map((g) => g[key]);
      expect(new Set(vals).size, key).toBe(vals.length);
    }
    for (const g of GUIDES) {
      expect(g.intro.length, g.path).toBeGreaterThan(120);
      expect(g.blocks.length, g.path).toBeGreaterThanOrEqual(2);
      expect(g.updated, g.path).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("titles and descriptions fit a search result", () => {
    for (const g of GUIDES) {
      expect(g.title.length, g.title).toBeLessThanOrEqual(75);
      expect(g.description.length, g.path).toBeGreaterThanOrEqual(80);
      expect(g.description.length, g.path).toBeLessThanOrEqual(170);
    }
  });

  it("every path sits under its own section; only the hub has no slug", () => {
    for (const g of GUIDES) {
      expect(g.path.startsWith(`/${g.section}`), g.path).toBe(true);
      if (g.path !== "/frenz-ai") expect(guideSlug(g), g.path).toMatch(/^[a-z0-9-]+$/);
    }
    // teeth: /advertise itself is the existing page, never a second guide
    expect(GUIDES.some((g) => g.path === "/advertise")).toBe(false);
  });

  it("every CTA and related link lands on a page that exists", () => {
    for (const g of GUIDES) {
      expect(routeExists(g.cta.href), `${g.path} → ${g.cta.href}`).toBe(true);
      for (const r of g.related) expect(routeExists(r), `${g.path} → ${r}`).toBe(true);
    }
    // teeth
    expect(routeExists("/frenz-ai/does-not-exist")).toBe(false);
  });
});

describe("SEO guides: only what Frenz AI really does", () => {
  const live = new Map(GENOMES.ai!.capabilities.filter((c) => c.stage === "live").map((c) => [c.id, c]));

  it("a tool page exists only for a LIVE capability, and opens that capability's own route", () => {
    for (const g of GUIDES.filter((x) => x.capability.kind === "genome")) {
      const id = (g.capability as { id: string }).id;
      const cap = live.get(id);
      expect(cap, `${g.path}: ${id} is not live`).toBeTruthy();
      expect(g.cta.href, g.path).toBe(cap!.provingRoute);
    }
  });

  /*
    Owner, 2026-12-05: "the kling model will always be updating so model should not be listed as one, kling 4.0
    should include". The pages name the models the tools offer (KLING_VIDEO_MODELS) — every one of them, and no
    Kling version the tools do not run.
  */
  const offered = new Set<string>(KLING_VIDEO_MODELS.map((m) => m.label));
  const versionsIn = (text: string) => [...text.matchAll(/Kling \d+(?:\.\d+)?(?: Omni| Flash)?/g)].map((m) => m[0]);

  it("every Kling model the tools offer is on the pages, and the pages name no other Kling version", () => {
    expect(KLING_MODELS).toEqual(expect.arrayContaining(KLING_VIDEO_MODELS.map((m) => m.id)));
    const kling = textOf(GUIDES.find((g) => g.capability.kind === "kling")!);
    for (const label of offered) expect(kling, label).toContain(label);
    for (const g of GUIDES) for (const s of claims(g)) for (const v of versionsIn(s)) expect(offered.has(v), `${g.path}: "${v}" in "${s}"`).toBe(true);
    // teeth: a version the tools do not run is caught
    expect(versionsIn("Create videos with Kling 5.0 in Frenz AI.").every((v) => offered.has(v))).toBe(false);
  });

  it("character replacement and face swap are never offered — the tool is retired", () => {
    expect(src("lib/ai/character-replace/submit.ts")).toMatch(/Character Replace is retired/);
    for (const g of GUIDES) {
      expect(g.cta.href, g.path).not.toMatch(/character-replace/);
      for (const s of claims(g).filter((x) => /character replace|character replacement|face swap/i.test(x))) {
        expect(s, `${g.path}: "${s}"`).toMatch(/\b(not|no|retired|doesn't|does not)\b/i);
      }
    }
  });

  it("no page presents one Kling version as THE model — the tools' choice is named wherever a model is", () => {
    const hub = GUIDES.find((g) => g.path === "/frenz-ai")!;
    const faq = hub.faqs.find((q) => /Which AI model/.test(q.q))!.a;
    for (const label of offered) expect(faq, label).toContain(label);
    // the silent-video direction (owner: 4.0's sound-off switch is hidden; silence is 3.0 Omni's)
    expect(textOf(GUIDES.find((g) => g.path === "/frenz-ai/text-to-video")!)).toContain(`choose ${KLING_SILENT_VIDEO_MODEL.label}`);
  });

  it("no affiliation is claimed with Kling", () => {
    const kling = GUIDES.find((g) => g.capability.kind === "kling")!;
    expect(textOf(kling)).toMatch(/not affiliated with/);
    // any sentence about a relationship with Kling must deny it
    for (const g of GUIDES) {
      for (const s of claims(g).filter((x) => /Kling|Kuaishou/.test(x) && /partner|endorsed|affiliated|official/i.test(x))) {
        expect(s, `${g.path}: "${s}"`).toMatch(/\b(not|No)\b/);
      }
    }
    // teeth
    expect("Frenzsave is an official Kling partner.").not.toMatch(/\b(not|No)\b/);
  });

  it("no invented numbers, guarantees or rankings", () => {
    const banned = /\bguarantee|\bmillions?\b|#1|number one|\bbest\b.*\bin the world|testimonial|\bunlimited\b|instant(ly)? (indexing|ranking)/i;
    for (const g of GUIDES) expect(textOf(g), g.path).not.toMatch(banned);
    // teeth
    expect("Reach millions of users").toMatch(banned);
  });
});

describe("SEO guides: static, light and private", () => {
  it("the template and routes load no generation code and read no session", () => {
    // the Frenz AI explainers render on ai.frenzsave.com and the earning guides on exclusive.frenzsave.com since 2026-12-05
    const files = ["features/ai-site/guide.tsx", "app/ai-site/[slug]/route.ts", "app/ai-site/[slug]/view.tsx", "features/exclusive-site/guide.tsx", "app/exclusive-site/[slug]/route.ts", "app/exclusive-site/[slug]/view.tsx"];
    for (const f of files) {
      const s = src(f);
      expect(s, f).not.toMatch(/from "@\/(lib|features)\/ai\//);
      expect(s, f).not.toMatch(/cookies\(\)|headers\(\)|createClient|getUser/);
      // the AI explainers are plain-HTML routes (lib/subsites/document.ts): the route carries the static config, the view the page
      if (f.includes("app/ai-site") && !f.endsWith("view.tsx")) expect(s, f).toContain(`export const dynamic = "force-static"`);
      // the earning guides follow the live fee settings: rebuilt at most hourly, only when visited
      if (f.includes("app/exclusive-site") && !f.endsWith("view.tsx")) expect(s, f).toContain("export const revalidate = 3600");
    }
    expect(src("app/ai-site/[slug]/route.ts")).toContain("export const dynamicParams = false");
  });

  it("the sitemap lists every guide with its real date; robots keeps the tools out and lets the guides in", () => {
    const sm = src("app/sitemap.ts");
    // the Frenz AI explainers and the earning guides are in ai. and exclusive.frenzsave.com's own sitemaps (2026-12-05)
    expect(sm).not.toMatch(/(^|[^_A-Z])GUIDES/m);
    // teeth: the old spread would be caught, the download guides are not
    expect("...GUIDES.filter(").toMatch(/(^|[^_A-Z])GUIDES/m);
    expect("DOWNLOAD_GUIDES.map(").not.toMatch(/(^|[^_A-Z])GUIDES/m);
    expect(src("app/exclusive-site/sitemap.xml/route.ts")).toContain("liveEarnGuides()");
    expect(src("app/ai-site/sitemap.xml/route.ts")).toContain("AI_SITE_PAGES.map(");
    expect(src("app/exclusive-site/sitemap.xml/route.ts")).toContain("g.updated");
    // the advertising pages live on ad.frenzsave.com since 2026-12-04, in that site's own sitemap
    expect(sm).not.toContain("`${siteUrl}/advertise");
    const robots = src("app/robots.ts");
    expect(robots).toMatch(/const disallow = \[[^\]]*"\/ai"/);
    // the disallow list itself never names the guides
    expect(/const disallow = \[([^\]]*)\]/.exec(robots)?.[1]).not.toMatch(/frenz-ai/);
    // a "/ai" prefix rule never matches the guides
    expect("/frenz-ai/kling-ai".startsWith("/ai")).toBe(false);
  });

  it("private advertising pages stay out of the index", () => {
    for (const p of ["campaigns", "payment", "create"]) expect(src(`app/(marketing)/advertise/${p}/page.tsx`), p).toMatch(/robots:\s*\{\s*index:\s*false/);
    for (const g of GUIDES) expect(["/advertise/campaigns", "/advertise/payment", "/advertise/create"]).not.toContain(g.path);
  });
});
