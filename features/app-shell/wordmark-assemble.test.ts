import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { WORDMARK_W } from "@/lib/brand/wordmark";
import { ASSEMBLE_BUILD_JS, ASSEMBLE_CELLS, ASSEMBLE_MS } from "@/lib/brand/wordmark-assemble";

import { ASSEMBLE_MIN_K, BootHead, BootSplash } from "./boot-splash";

// The PWA loader assembles its wordmark F → e (owner, 2026-11-27, with a screen recording as the reference).
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const run = (src: string): string => new Function(`return (${src})()`)() as string;
const tiles = (html: string) =>
  [...html.matchAll(/--x:([\d.]+)px;--y:([\d.]+)px;--w:([\d.]+)px;[^"]*--d:(\d+)ms/g)].map((m) => ({
    x: Number(m[1]),
    w: Number(m[3]),
    d: Number(m[4]),
  }));

describe("the PWA loader assembles the word, F → e", () => {
  const built = run(ASSEMBLE_BUILD_JS);

  it("the builder makes every tile, covering the whole word, and the timing it promises", () => {
    const t = tiles(built);
    expect(t.length).toBe(ASSEMBLE_CELLS);
    expect(t.length).toBeGreaterThan(30);
    expect(Math.min(...t.map((c) => c.x))).toBe(0);
    expect(Math.max(...t.map((c) => c.x + c.w))).toBeGreaterThanOrEqual(WORDMARK_W);
    expect(Math.max(...t.map((c) => c.d)) + 620).toBe(ASSEMBLE_MS);
    // the left of the word lands first: F's tiles start before the last e's
    const first = t.filter((c) => c.x < 53).map((c) => c.d);
    const last = t.filter((c) => c.x >= 204).map((c) => c.d);
    expect(Math.max(...first)).toBeLessThan(Math.min(...last));
  });

  it("/launch.html carries exactly the builder's tiles (teeth: a different tile set does not match)", () => {
    const launch = read("public/launch.html");
    const between = launch.slice(launch.indexOf("<!--ASSEMBLE:START-->"), launch.indexOf("<!--ASSEMBLE:END-->"));
    expect(between).toContain(`<span class="fx__asm" aria-hidden="true">${built}</span>`);
    const other = run(ASSEMBLE_BUILD_JS.replace("s=20261127", "s=1"));
    expect(other).not.toBe(built);
    expect(between.includes(other)).toBe(false);
    // the whole word switches on, and the shine starts, only once the last tile has landed
    expect(launch).toContain(`.fx__wm{animation:frenz-asm-base 1ms step-end ${ASSEMBLE_MS}ms both}`);
    expect(launch).toContain(`.fx__glint,.fx__glint::after{animation-delay:${ASSEMBLE_MS}ms}`);
  });

  it("the boot cover continues launch.html's timeline and keeps the tiles out of every page's HTML", () => {
    const head = BootHead();
    const [style, script] = head.props.children as [
      { props: { dangerouslySetInnerHTML: { __html: string } } },
      { props: { dangerouslySetInnerHTML: { __html: string } } },
    ];
    const css = style.props.dangerouslySetInnerHTML.__html;
    const js = script.props.dangerouslySetInnerHTML.__html;
    expect(() => new Function(js)).not.toThrow();
    expect(js).toContain(ASSEMBLE_BUILD_JS);
    // 2026-11-29 (owner: the word "stops half and waits until it opens"): the cover plays the WHOLE assembly from the
    // first tile, faster when it showed up late (never under ASSEMBLE_MIN_K), instead of continuing launch.html's frozen one
    expect(js).toContain(`asmK=Math.min(1,Math.max(${ASSEMBLE_MIN_K},(${ASSEMBLE_MS}-(Date.now()-fxT0))/${ASSEMBLE_MS}));asmLeft=Math.round(${ASSEMBLE_MS}*asmK)`);
    expect(js).toContain("if(asmK<1)d.style.setProperty('--asm-k',String(asmK));");
    expect(js).not.toContain("--asm-shift");
    expect(ASSEMBLE_MS * ASSEMBLE_MIN_K).toBeGreaterThanOrEqual(880);
    // 🔴 REVERSED 2026-12-04 (owner: "pwa loader delays a lot, it shouldn't have to wait extra time for the animation"):
    // the cover lifts as soon as the app's page is there (300 ms at least, never a flash) — it no longer waits for the word
    expect(js).toContain("var w=Math.max(0,300-(Date.now()-start));");
    expect(js).not.toContain("asmLeft-(Date.now()-start)");
    expect(css).toContain(`calc(${ASSEMBLE_MS}ms * var(--asm-k,1))`);
    expect(css).toContain("calc(var(--d) * var(--asm-k,1) + var(--asm-shift,0ms))");
    // 🔴 REVERSED 2026-12-04 (owner: "it could use the time the first brand loader takes for the animation"): a member's
    // launch.html PLAYS the assembly and hands off once it is whole — never held, never frozen half-built
    const launch = read("public/launch.html");
    expect(launch).not.toContain('document.documentElement.className += " fx-hold"');
    expect(launch).toContain(`var ASM_MS = ${ASSEMBLE_MS};`);
    expect(launch).toContain("if (painted && warmed && assembled && go) go();");
    // the app's cover then shows the finished word at once — never a second, cut-off assembly
    expect(js).toContain(`if(Date.now()-fxT0>=${ASSEMBLE_MS}){asmLeft=0;d.classList.add('frenz-boot-asm-done')}`);
    expect(css).toContain("html.frenz-boot-asm-done.frenz-boot-on .frenz-boot__wm{animation:none}");
    expect(launch).toContain(".fx-hold .fx__asm i,.fx-hold .fx__wm,.fx-hold .fx__glint,.fx-hold .fx__glint::after{animation-play-state:paused}");
    expect(css).toContain("html.frenz-boot-on .frenz-boot__asm i{");
    // no tile in the server HTML: the tiles container is empty and React never hydrates it
    const markup = JSON.stringify(BootSplash());
    expect(markup).not.toContain("--dx:");
    expect(markup).toContain('"className":"frenz-boot__asm","dangerouslySetInnerHTML":{"__html":""}');
  });

  it("the service worker's bytes changed with the launch document", () => {
    expect(read("public/sw.js")).toContain("rev 2026-11-27 (v31 kept, same reason): /launch.html assembles");
    expect(read("public/sw.js")).toContain("rev 2026-11-29 (v31 kept, same reason): a member's /launch.html holds");
  });
});
