import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { STUDIO_MAX_LINKS, normalizeStudioLinks, parseOg, studioOrigins, visibleStudioLinks } from "./links-model";

const src = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");

describe("parseOg", () => {
  it("reads og tags in either attribute order, decodes entities and resolves a relative image", () => {
    const html = `<html><head><title>Fallback</title>
      <meta content="ConvertEasy &amp; more" property="og:title">
      <meta property='og:description' content='Convert files &#8212; fast'>
      <meta property="og:image" content="/og.png">
      <meta property="og:site_name" content="ConvertEasy"></head></html>`;
    expect(parseOg(html, "https://converteasy.app/app")).toEqual({
      title: "ConvertEasy & more",
      description: "Convert files — fast",
      image: "https://converteasy.app/og.png",
      siteName: "ConvertEasy",
    });
  });

  it("falls back to <title>, twitter tags and the plain description", () => {
    const og = parseOg(
      `<title>My Site</title><meta name="description" content="Plain"><meta name="twitter:image" content="https://cdn.x.com/a.jpg">`,
      "https://x.com",
    );
    expect(og).toMatchObject({ title: "My Site", description: "Plain", image: "https://cdn.x.com/a.jpg", siteName: "" });
  });

  it("drops a non-https image (it would be mixed content in the sheet)", () => {
    expect(parseOg(`<meta property="og:image" content="http://x.com/a.jpg">`, "https://x.com").image).toBe("");
  });
});

describe("normalizeStudioLinks", () => {
  const good = { id: "abc123", url: "https://converteasy.app", title: "ConvertEasy", description: "d", image: "https://cdn/x.png", siteName: "CE" };

  it("keeps a valid link and fills title / siteName from the host", () => {
    const out = normalizeStudioLinks({ links: [{ ...good, title: "", siteName: "" }] });
    expect(out.links[0]).toMatchObject({ title: "converteasy.app", siteName: "converteasy.app", enabled: true });
  });

  it("rejects http, javascript: and bad ids, de-dupes ids and caps the count", () => {
    const bad = [
      { ...good, id: "a1", url: "http://converteasy.app" },
      { ...good, id: "a2", url: "javascript:alert(1)" },
      { ...good, id: "../x" },
    ];
    expect(normalizeStudioLinks({ links: bad }).links).toEqual([]);
    expect(normalizeStudioLinks({ links: [good, good] }).links).toHaveLength(1);
    const many = Array.from({ length: STUDIO_MAX_LINKS + 3 }, (_, i) => ({ ...good, id: `id${i}` }));
    expect(normalizeStudioLinks({ links: many }).links).toHaveLength(STUDIO_MAX_LINKS);
    expect(normalizeStudioLinks(null).links).toEqual([]);
  });

  it("hides disabled links from visitors and lists distinct origins for the handshake", () => {
    const s = normalizeStudioLinks({ links: [good, { ...good, id: "b", url: "https://converteasy.app/pdf" }, { ...good, id: "c", enabled: false, url: "https://other.app" }] });
    expect(visibleStudioLinks(s).map((l) => l.id)).toEqual(["abc123", "b"]);
    expect(studioOrigins(visibleStudioLinks(s))).toEqual(["https://converteasy.app"]);
  });
});

describe("More from Frenz Studio stays off the landing / Download JS budget (owner, 2026-11-05)", () => {
  it("the visitor component is a SERVER component on the native popover — no client JS", () => {
    const c = src("features/more-from-studio/studio-more.tsx");
    expect(c).not.toMatch(/^\s*["']use client["']/m);
    expect(c).not.toMatch(/\buse(State|Effect|Ref)\b/);
    expect(c).toContain('popover="auto"');
    expect(c).toContain("popoverTarget={STUDIO_SHEET_ID}");
  });

  it("the handshake waits for the visitor: no preconnect/prefetch tag is rendered into the page", () => {
    const c = src("features/more-from-studio/studio-more.tsx");
    expect(c).not.toMatch(/<link\b/);
    expect(c).toContain('loading="lazy"');
    expect(c).toContain('"beforetoggle"');
  });

  it("is placed under the paste card on the landing and the Download page", () => {
    expect(src("components/landing/hero.tsx")).toContain("studio={<StudioMore links={visibleStudioLinks(studio)} />}");
    // the Download page renders the sheet only — its door is in the top bar (owner, 2026-12-11)
    expect(src("app/(app)/downloads/page.tsx")).toContain("studio={<StudioMore links={visibleStudioLinks(studio)} trigger={false} />}");
    expect(src("features/app-shell/app-topbar.tsx")).toContain("popoverTarget={STUDIO_SHEET_ID}");
    for (const f of ["features/downloads/download-page-core.tsx", "features/downloads/downloads-page.tsx"]) {
      const s = src(f);
      expect(s.indexOf("{studio}")).toBeGreaterThan(s.indexOf("</Card>"));
    }
  });

  it("the admin editor is code-split", () => {
    expect(src("app/admin/page.tsx")).toContain("<StudioLinksEditorLazy initial={studio.links} />");
    expect(src("features/admin/studio-links-editor-lazy.tsx")).toContain("ssr: false");
  });
});
