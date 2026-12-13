import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// Owner, 2026-11-27, last word on the paste box (screenshot): "why is this placeholder background still gradient instead
// of plain white". The "placeholder" is the whole paste box: a plain white card, no gradient on it or inside it.
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
// the platform pages moved to download.frenzsave.com (2026-12-05): its home and its downloader pages
const CARDS = ["features/downloads/downloads-page.tsx", "features/downloads/download-page-core.tsx", "app/(download)/download-site/page.tsx", "app/(download)/download-site/[downloader]/page.tsx"];
const plainCard = (src: string) => /<Card as="section" raised [^>]*aria-label="Download a link" className="(?![^"]*fz-soft)[^"]*(?:rounded-\[(?:22|26|30)px\]|fz-snap-card)[^"]*">/.test(src);

describe("the download box is plain white", () => {
  it("every paste-box card is plain white — no gradient class (teeth: the gradient card fails)", () => {
    for (const f of CARDS) {
      const src = read(f);
      expect(plainCard(src), f).toBe(true);
      expect(plainCard(src.replace('aria-label="Download a link" className="', 'aria-label="Download a link" className="fz-soft '))).toBe(false);
    }
  });

  it("the top wash is just light, and on /downloads the PAGE draws it — reaching up behind the shell's bar", () => {
    const css = read("app/globals.css");
    // one light wash for the landing wrapper, the landing header and the Download page's own ::before
    const rule = /\.fz-cover-top,\s*\.fz-cover-bar,\s*\.fz-cover-page::before \{\s*background-image:\s*radial-gradient\(100% 120px at 100% 0, rgb\(222 216 250 \/ 0\.5\)[^}]*linear-gradient\(180deg, #eef1fd 0px[^}]*background-size: 100% 190px;/;
    expect(rule.test(css)).toBe(true);
    expect(rule.test(css.replace("#eef1fd 0px", "#e4eafb 0px"))).toBe(false);
    // the page's own wash starts at the top of the document: bar (4 rem + safe area) + announcement + top ad + 1 rem
    expect(css).toContain("top: calc(-1 * (5rem + var(--frenz-safe-top, 0px) + var(--frenz-announce-h, 0px) + var(--frenz-topbanner-h, 0px)));");
    expect(read("features/downloads/downloads-page.tsx")).toContain('<div className="fz-cover-page frenz-ui');
    // the landing: its wrapper from the document top, and its header
    const landing = read("app/(marketing)/page.tsx");
    // the hero layer first, then the header (2026-12-04: the hero layer may carry the hero videos — features/hero-video)
    expect(landing).toMatch(/<div className="fz-cover-top relative isolate bg-background text-foreground">\n {8}<HeroFx(?: video=\{heroVideo\})? \/>\n {8}<SiteHeader landing cover \/>/);
    expect(read("components/layout/site-header.tsx")).toContain('cover && "fz-cover-bar"');
  });

  it("the shell's bar NEVER paints a gradient of its own — see-through at the top, plain white scrolled (owner: no band after navigating back)", () => {
    const css = read("app/globals.css");
    // no gradient rule names the app bar, its strip or a body/root ground any more
    // the ONE exception (owner, 2026-11-29: the header fades into the hero): only while the hero is on the page
    // (body:has(.fz-fx)) — so it can never stay behind as a band after navigating away
    const barGradients = [...css.matchAll(/([^{}]*\[data-app-topbar(?:-strip)?\][^{}]*)\{[^}]*background-image/g)].map((m) => m[1]!);
    for (const sel of barGradients) expect(sel, sel).toContain("body:has(.fz-fx)");
    // the strip never paints an image (it may switch one off: `none`)
    const stripImage = /\[data-app-topbar-strip\][^{]*\{[^}]*background-image:(?!\s*none;)/;
    expect(css).not.toMatch(stripImage);
    expect("[data-app-topbar-strip] {\n  background-image: linear-gradient(red, blue);").toMatch(stripImage);
    expect(css).not.toMatch(/\[data-app-root\]/);
    // at the top it is see-through (no hairline) so the page's wash shows; anything else is the bar's own white
    const clear = /html:not\(\[data-cover-scrolled\]\) body:has\(\.fz-cover-page\) \[data-app-topbar\],\s*html:not\(\[data-cover-scrolled\]\) body:has\(\.fz-cover-page\) \[data-app-topbar-strip\] \{\s*background-color: transparent;\s*border-bottom-color: transparent;/;
    expect(clear.test(css)).toBe(true);
    expect(clear.test(css.replace(/(\[data-app-topbar-strip\] \{\s*)background-color: transparent;/, "$1background-color: white;"))).toBe(false);
    // the landing header: plain once scrolled
    expect(css).toContain("html[data-cover-scrolled] .fz-cover-bar {\n  background-image: none;");
    // only the two bars that carry the wash run the scroll check
    expect(read("components/layout/site-header.tsx")).toContain("useCoverScrolled(cover);");
    expect(read("features/app-shell/app-topbar.tsx")).toContain('useCoverScrolled(pathname === "/downloads");');
    const hook = read("features/app-shell/use-cover-scrolled.ts");
    expect(hook).toContain('window.addEventListener("scroll", check, { passive: true });');
    expect(hook).toContain('root.removeAttribute("data-cover-scrolled");');
    expect(hook).toContain("if (now === scrolled) return;");
    // 2026-11-28: plain only once the hero's COLOUR has scrolled past the bar — not on the first pixel of scroll
    // 2026-12-05: …measured against the hero that is really there (a measurement from the loading screen is not kept)
    expect(hook).toContain("let now = y > (at ?? measure());");
    expect(hook).toContain("now = y > measure();");
    expect(read("features/app-shell/app-topbar.tsx")).toContain('<div aria-hidden data-app-topbar-strip="" className=');
  });

  it("the browser's status-bar strip carries the wash's first colour on both pages (owner: reach the safe area)", () => {
    for (const f of ["app/(marketing)/page.tsx", "app/(app)/downloads/page.tsx"]) {
      const src = read(f);
      // the wave hero's night sky in both themes (2026-11-29, design/frenzsave-hero-wave.html); the robot's turn repaints it.
      // 2026-12-04 (owner: "the browser safe area theme is still not black"): BLACK while the hero videos are on.
      expect(src, f).toContain('const colour = videos ? "#000000" : "#140a38";');
      expect(src, f).toContain('{ media: "(prefers-color-scheme: light)", color: colour },');
      expect(src, f).toContain('{ media: "(prefers-color-scheme: dark)", color: colour },');
      expect(src, f).toContain("export async function generateViewport(): Promise<Viewport> {");
    }
    // the wave's ground IS that theme colour — the two cannot drift apart unnoticed
    expect(read("app/globals.css")).toMatch(/\.fz-fx \{[^}]*background: linear-gradient\(180deg, #140a38 0%/);
    expect(read("features/downloads/hero-rotation.ts")).toContain('return k === "wave" ? "#140a38"');
  });

  it("the Frenz AI and Wallpapers cards are just light (owner: reduce the colour)", () => {
    const css = read("app/globals.css");
    expect(css).toContain("linear-gradient(145deg, #f2f7ff 0%, #f6f4ff 55%, #faf6ff 100%);");
    expect(css).toContain("linear-gradient(145deg, #f6f4ff 0%, #f3f6ff 55%, #f0f7ff 100%);");
    expect(css).not.toContain("#e6f1ff 0%, #eee9ff 55%, #f6eeff 100%");
  });

  it("the dark theme's bottom nav has light fixed ink (the bar is dark there)", () => {
    expect(read("app/globals.css")).toContain(".dark .frenz-mobile-nav-wrap .nav-ink {\n  color: #e6e6ec;");
  });

  it("the paste box is the design's (owner, 2026-11-28: design/frenzsave-hero-bricks.html, \"exactly like that\") — no gradient on the card", () => {
    const box = read("features/downloads/download-box.tsx");
    expect(box).not.toContain("fz-soft");
    // .field: 60 px — since 2026-12-13 Snapchat's grey pill (owner: "like snapchat current card style"); dark keeps the dark fill
    expect(box).toContain('<div className="flex h-[60px] items-center gap-[11px] rounded-full bg-[#f2f2f5] pl-5 pr-1.5');
    expect(box).toContain("dark:bg-frenz-fill");
    // .paste: white pill, the design's soft lift
    expect(box).toContain('className="h-[46px] shrink-0 rounded-full bg-white px-[18px] text-[15px] font-bold text-[#6c3cf0] shadow-[0_1px_2px_rgba(30,20,70,0.06),0_4px_10px_-4px_rgba(30,20,70,0.12)]');
    // .go: 60 px pill, the dark gradient
    expect(box).toContain('className="flex h-[60px] items-center justify-center gap-2.5 rounded-full bg-[linear-gradient(180deg,#22222d,#0c0c12)] text-white');
    // .plats — the same spacing and type; since 2026-12-03 the total downloads sit beside it on the same row
    expect(box).toContain('<div className="flex items-center gap-3 px-2 pb-[3px] pt-[13px]">');
    expect(box).toContain('<p className="m-0 min-w-0 flex-1 text-[14px] text-[#6e6e7e] dark:text-frenz-muted">');
    // .dl: Snapchat's card on both hero pages (owner 2026-12-13, "both, by mode"): frosted over the hero, solid once scrolled
    for (const f of ["features/downloads/downloads-page.tsx", "features/downloads/download-page-core.tsx"]) {
      expect(read(f), f).toContain('className="fz-paste-stripe fz-snap-card mt-5 scroll-mt-20 p-3.5"');
    }
    const css = read("app/globals.css");
    expect(css).toMatch(/\.fz-snap-card \{\s*border-radius: 28px;/);
    // the blur only where it can be afforded, and gone once the card is solid
    expect(css).toContain('html:not([data-glass="reduced"]) .fz-snap-card {');
    expect(css).toMatch(/@keyframes fz-snap-solid \{\s*to \{\s*background: rgb\(255 255 255\);[\s\S]*?backdrop-filter: none;/);
  });
});
