import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

import { describe, expect, it } from "vitest";

/* iOS 26 draws a glass bubble around every native header button, so a GlassButton there shows two rings stacked
   (owner's screenshots, profile and chat "…"). Native header buttons use HeaderGlassButton. */

const APP = resolve(__dirname, "../app");
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : f.endsWith(".tsx") ? [join(dir, f)] : []));

/** header slots that render a GlassButton (the double ring) */
const doubled = (src: string) => [...src.matchAll(/header(?:Right|Left)\s*:\s*\(\)\s*=>[\s\S]{0,200}?<(\w+)/g)].filter((m) => m[1] === "GlassButton").length;

describe("native header buttons", () => {
  it("never draw their own glass inside the bar's glass", () => {
    for (const f of files(APP)) expect(doubled(readFileSync(f, "utf8")), f).toBe(0);
  });
  it("the check has teeth", () => {
    expect(doubled('headerRight: () => (<GlassButton icon="x" onPress={a} />)')).toBe(1);
    expect(doubled('headerRight: () => (signedIn ? <HeaderGlassButton icon="x" /> : null)')).toBe(0);
  });
});
