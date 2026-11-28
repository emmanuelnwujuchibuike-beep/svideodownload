import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// Owner, 2026-11-27, last word on the paste box (screenshot): "why is this placeholder background still gradient instead
// of plain white". The "placeholder" is the whole paste box: a plain white card, no gradient on it or inside it.
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const CARDS = ["features/downloads/downloads-page.tsx", "features/downloads/download-page-core.tsx", "app/(marketing)/[downloader]/page.tsx"];
const plainCard = (src: string) => /<Card as="section" raised [^>]*aria-label="Download a link" className="(?![^"]*fz-soft)[^"]*rounded-\[26px\] p-3\.5">/.test(src);

describe("the download box is plain white", () => {
  it("every paste-box card is plain white — no gradient class (teeth: the gradient card fails)", () => {
    for (const f of CARDS) {
      const src = read(f);
      expect(plainCard(src), f).toBe(true);
      expect(plainCard(src.replace('aria-label="Download a link" className="', 'aria-label="Download a link" className="fz-soft '))).toBe(false);
    }
  });

  it("the profile cover wash runs under the safe area, the header and the hero on the landing and /downloads", () => {
    const css = read("app/globals.css");
    // one gradient, anchored to the document top, on every layer that shows it
    // the /downloads ground is the shell's root box, not <body> (the root layout's fixed white layer covers <body>)
    expect(read("app/(app)/layout.tsx")).toContain('<div data-app-root="" className="flex min-h-screen">');
    expect(read("app/layout.tsx")).toContain('className="pointer-events-none fixed inset-0 -z-10 bg-background"');
    expect(css).not.toMatch(/body:has\(\.fz-cover-page\),/);
    const rule = /\.fz-cover-top,\s*\.fz-cover-bar,\s*body:has\(\.fz-cover-page\) \[data-app-root\],\s*body:has\(\.fz-cover-page\) \[data-app-topbar\],\s*body:has\(\.fz-cover-page\) \[data-app-topbar-strip\] \{[^}]*background-image:\s*radial-gradient\(100% 140px at 100% 0, rgb\(212 204 248 \/ 0\.6\)[^}]*linear-gradient\(180deg, #e4eafb 0px[^}]*background-size: 100% 245px;/;
    expect(rule.test(css)).toBe(true);
    expect(rule.test(css.replace("body:has(.fz-cover-page) [data-app-topbar],", ""))).toBe(false);
    expect(css).toContain("html:not([data-cover-scrolled]) .fz-cover-bar,\nhtml:not([data-cover-scrolled]) body:has(.fz-cover-page) [data-app-topbar] {\n  border-bottom-color: transparent;");
    // the landing: its wrapper from the document top, and its header
    const landing = read("app/(marketing)/page.tsx");
    expect(landing).toContain('<div className="fz-cover-top bg-background text-foreground">\n        <SiteHeader landing cover />');
    expect(read("components/layout/site-header.tsx")).toContain('cover && "fz-cover-bar"');
  });

  it("the BAR shows the wash at the top only — plain once the page scrolls (owner: not on scroll)", () => {
    const css = read("app/globals.css");
    const plain = /html\[data-cover-scrolled\] \.fz-cover-bar,\s*html\[data-cover-scrolled\] body:has\(\.fz-cover-page\) \[data-app-topbar\],\s*html\[data-cover-scrolled\] body:has\(\.fz-cover-page\) \[data-app-topbar-strip\] \{\s*background-image: none;/;
    expect(plain.test(css)).toBe(true);
    expect(plain.test(css.replace(/(\[data-app-topbar-strip\] \{\s*)background-image: none;/, "$1background-image: inherit;"))).toBe(false);
    // only the two bars that carry the wash run the scroll check
    expect(read("components/layout/site-header.tsx")).toContain("useCoverScrolled(cover);");
    expect(read("features/app-shell/app-topbar.tsx")).toContain('useCoverScrolled(pathname === "/downloads");');
    const hook = read("features/app-shell/use-cover-scrolled.ts");
    expect(hook).toContain('window.addEventListener("scroll", check, { passive: true });');
    expect(hook).toContain('root.removeAttribute("data-cover-scrolled");');
    expect(hook).toContain("if (now === scrolled) return;");
    // /downloads marks itself; the shell's bar and its status-bar strip answer
    expect(read("features/downloads/downloads-page.tsx")).toContain('<div className="fz-cover-page frenz-ui');
    expect(read("features/app-shell/app-topbar.tsx")).toContain('<div aria-hidden data-app-topbar-strip="" className=');
  });

  it("the dark theme's bottom nav has light fixed ink (the bar is dark there)", () => {
    expect(read("app/globals.css")).toContain(".dark .frenz-mobile-nav-wrap .nav-ink {\n  color: #e6e6ec;");
  });

  it("the paste field, the Download button and the platform line inside are back to how they were", () => {
    const box = read("features/downloads/download-box.tsx");
    expect(box).not.toContain("fz-soft");
    // the field is back to its original light well inside the white card
    expect(box).toContain('<div className="flex h-[54px] items-center gap-2.5 rounded-2xl bg-frenz-fill pl-3.5 pr-1.5');
    expect(box).toContain('className="flex h-[54px] items-center justify-center gap-2.5 rounded-2xl bg-frenz-ink text-frenz-page');
    expect(box).toContain('<p className="mt-3 px-0.5 text-[13px] text-frenz-muted">');
  });
});
