import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// Owner, 2026-11-27 (on a screenshot of the paste box): "I said the background, not the button. The buttons and
// placeholder should be reverted. Only the background should be the gradient."
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const CARDS = ["features/downloads/downloads-page.tsx", "features/downloads/download-page-core.tsx", "app/(marketing)/[downloader]/page.tsx"];
const cardHasGradient = (src: string) => /<Card as="section" raised [^>]*aria-label="Download a link" className="fz-soft /.test(src);

describe("the download box: the gradient is the card's background only", () => {
  it("every paste-box card is the soft gradient (teeth: without the class it fails)", () => {
    for (const f of CARDS) {
      const src = read(f);
      expect(cardHasGradient(src), f).toBe(true);
      expect(cardHasGradient(src.replace('className="fz-soft ', 'className="'))).toBe(false);
    }
  });

  it("the profile cover wash runs under the safe area, the header and the hero on the landing and /downloads", () => {
    const css = read("app/globals.css");
    // one gradient, anchored to the document top, on every layer that shows it
    const rule = /\.fz-cover-top,\s*\.fz-cover-bar,\s*body:has\(\.fz-cover-page\),\s*body:has\(\.fz-cover-page\) \[data-app-topbar\],\s*body:has\(\.fz-cover-page\) \[data-app-topbar-strip\] \{[^}]*background-image:\s*radial-gradient\(70% 240px at 100% 0, rgb\(196 181 253 \/ 0\.28\)[^}]*linear-gradient\(180deg, #e3ebff 0px[^}]*background-size: 100% 320px;/;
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
    // the paste field is white (bg-frenz-card) on the gradient card — owner, later the same day
    expect(box).toContain('<div className="flex h-[54px] items-center gap-2.5 rounded-2xl bg-frenz-card pl-3.5 pr-1.5');
    expect(box).toContain('className="flex h-[54px] items-center justify-center gap-2.5 rounded-2xl bg-frenz-ink text-frenz-page');
    expect(box).toContain('<p className="mt-3 px-0.5 text-[13px] text-frenz-muted">');
  });
});
