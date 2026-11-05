import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THREE LAUNCH SURFACES, ONE PICTURE
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-10-04: "Why do I still see this [a bare F] instead of the
 * writing FrenzSave."
 *
 * A cold start on an installed iPhone shows three things in a row:
 *
 *   1. public/splash/*.png      iOS paints it BEFORE any of our code exists
 *   2. public/launch.html       the manifest start_url
 *   3. #frenz-boot              covers the gap after launch.html navigates
 *
 * `3c892c2` made 2 and 3 match. Nothing had ever touched 1 — the PNGs were
 * generated in July with the mark alone, by a script that lived in a
 * scratchpad and was never committed, so they could not be regenerated when
 * the wordmark shipped. The brand therefore arrived half-finished on the
 * screen that is held LONGEST, which is the whole report.
 *
 * These assertions exist because the failure mode is drift between files that
 * no one edits together.
 */

const ROOT = process.cwd();
const src = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

describe("the generator that makes the native launch images is committed", () => {
  it("exists, so the PNGs can be regenerated when the lockup changes", () => {
    /*
      The actual root cause. A build step that only exists on one machine is a
      build step that silently stops being run.
    */
    const gen = src("scripts/gen-splash.mjs");
    expect(gen).toContain("public/splash");
    expect(gen).toContain("FrenzSave");
    expect(gen).toContain("public/brand/wordmark.png");
  });

  it("covers every size the two apple-touch-startup-image lists name", () => {
    const gen = src("scripts/gen-splash.mjs");
    const layout = src("app/layout.tsx");
    const launch = src("public/launch.html");
    // every size in the layout's SPLASH_SCREENS must be generated AND linked
    const sizes = [...layout.matchAll(/file: "(\d+x\d+)"/g)].map((m) => m[1]);
    expect(sizes.length).toBeGreaterThan(5);
    for (const size of sizes) {
      expect(gen, `${size} is not generated`).toContain(`"${size}"`);
      expect(launch, `${size} is not linked in launch.html`).toContain(`${size}.png`);
    }
  });

  it("every generated image is actually on disk, light and dark", () => {
    const sizes = [...src("app/layout.tsx").matchAll(/file: "(\d+x\d+)"/g)].map((m) => m[1]);
    for (const size of sizes) {
      for (const theme of ["light", "dark"]) {
        const f = join(ROOT, "public/splash", `${theme}-${size}.png`);
        // teeth: a missing file silently falls back to iOS's plain white default
        expect(statSync(f).size, `${theme}-${size}.png`).toBeGreaterThan(5_000);
      }
    }
  });
});

describe("ONE wordmark picture, the loader inside it, on the same pixels on all three surfaces (owner, 2026-11-05)", () => {
  /*
    "the pwa loader and wordmark are moving up and down while loading and opening … only use one wordmark for the
    loading, and the wordmark should contain the brand loader". The launch image was rendered from TEXT by Chromium on
    the build machine while launch.html and #frenz-boot let iOS lay the same text out — a few pixels apart, so the word
    doubled and jumped at each hand-off. Now all three draw one PNG in one centred box.
  */
  const launch = src("public/launch.html");
  const boot = src("features/app-shell/boot-splash.tsx");
  const gen = src("scripts/gen-splash.mjs");
  const dims = src("lib/brand/wordmark.ts");
  const W = Number(/WORDMARK_W = (\d+)/.exec(dims)?.[1]);
  const H = Number(/WORDMARK_H = (\d+)/.exec(dims)?.[1]);

  it("launch.html carries the very bytes of public/brand/wordmark.png, at the generated size", () => {
    expect(W).toBeGreaterThan(100);
    expect(H).toBeGreaterThan(20);
    const m = /--fx-wm:url\(data:image\/png;base64,([A-Za-z0-9+/=]+)\);--fx-wm-w:(\d+)px;--fx-wm-h:(\d+)px/.exec(launch);
    expect(m, "launch.html has no inline wordmark").not.toBeNull();
    expect(Buffer.from(m![1]!, "base64").equals(readFileSync(join(ROOT, "public/brand/wordmark.png"))), "inline picture differs from the file").toBe(true);
    expect([Number(m![2]), Number(m![3])]).toEqual([W, H]);
  });

  it("all three centre that one W×H box in the full screen", () => {
    expect(launch).toContain(".fx{position:fixed;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center");
    expect(launch).toContain(".fx__wm{position:relative;display:block;width:var(--fx-wm-w);height:var(--fx-wm-h)");
    expect(boot).toContain("html.frenz-boot-on #frenz-boot{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center");
    expect(boot).toContain(".frenz-boot__wm{position:relative;display:block;width:${WORDMARK_W}px;height:${WORDMARK_H}px}");
    expect(boot).toContain("background:url(${WORDMARK_SRC})");
    expect(gen).toContain(".fx{position:fixed;inset:0;display:flex;align-items:center;justify-content:center}");
    expect(gen).toContain(".fx__wm{display:block;width:${W}px;height:${H}px}");
  });

  it("the loader is a shine masked to the letters — nothing else is drawn beside, above or below the word", () => {
    expect(launch).toContain(".fx__glint{position:absolute;inset:0;overflow:hidden;-webkit-mask:var(--fx-wm) center/100% 100% no-repeat");
    expect(boot).toContain("html.frenz-boot-on .frenz-boot__glint{position:absolute;inset:0;overflow:hidden;-webkit-mask:url(${WORDMARK_SRC}) center/100% 100% no-repeat");
    const body = launch.slice(launch.indexOf("<body>"));
    expect(body).not.toMatch(/fx__mark|fx__word|fx__track/);
    expect(boot.slice(boot.indexOf('<div id="frenz-boot"'))).not.toMatch(/frenz-boot__(mark|word|track)/);
    // the native image is drawn from the picture too, never from text
    expect(gen).not.toContain("fx__word");
  });

  it("reduced motion stops the shine", () => {
    expect(launch).toContain("@media (prefers-reduced-motion:reduce){.fx__glint,.fx__glint::after{animation:none;opacity:0}}");
    expect(boot).toContain("@media (prefers-reduced-motion:reduce){.frenz-boot__glint::after{animation:none;opacity:0}}");
  });
});

describe("the precached document was invalidated", () => {
  it("SWX.VERSION moved, because /launch.html is served cache-first", () => {
    /*
      `/launch.html` is in PRECACHE_DOCUMENTS. Without a bump an installed PWA
      keeps serving the copy it already has — which is exactly how the previous
      wordmark change reached production and still showed the old screen on the
      owner's phone.
    */
    const cfg = src("public/sw/config.js");
    expect(cfg).toContain('SWX.PRECACHE_DOCUMENTS = ["/launch.html"]');
    // moved past v25 (the launch-lockup bump) — any later bump also invalidates the precached document
    expect(Number(/SWX\.VERSION = "v(\d+)"/.exec(cfg)?.[1])).toBeGreaterThanOrEqual(25);
    expect(cfg).toContain("// v25 (2026-10-04)");
  });
});

describe("the iPhone app centres launch.html on the SCREEN, like the launch image (owner's recording, 2026-11-05)", () => {
  it("sizes the box to screen.height before the first paint, only in the installed iPhone app", () => {
    const launch = src("public/launch.html");
    expect(launch).toContain('try{if(navigator.standalone===true&&screen.height>0)document.documentElement.style.setProperty("--fx-screen-h",screen.height+"px")}catch(e){}');
    expect(launch).toContain(".fx-on .fx{bottom:auto;height:var(--fx-screen-h,100%)}");
    // the script runs in <head>, before the body paints
    expect(launch.indexOf("--fx-screen-h\",screen.height")).toBeLessThan(launch.indexOf("<body>"));
  });
});
