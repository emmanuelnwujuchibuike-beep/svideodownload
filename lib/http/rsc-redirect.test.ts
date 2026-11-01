import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { bareRscTarget, rscSafeLocation, withoutRscParam } from "./rsc-redirect";

/** Owner, 2026-11-01: the site sometimes opened as raw RSC text. See rsc-redirect.ts for the chain. */

const h = (o: Record<string, string> = {}) => ({ get: (k: string) => o[k.toLowerCase()] ?? null });
const RSC = h({ rsc: "1" });

describe("an RSC payload is never fetched at a bare page address", () => {
  it("a followed redirect (RSC: 1, no _rsc) is sent to the same address WITH _rsc", () => {
    expect(bareRscTarget(new URL("https://frenzsave.com/"), "GET", RSC)?.href).toBe("https://frenzsave.com/?_rsc=0");
    expect(bareRscTarget(new URL("https://frenzsave.com/login?next=%2Ffeed"), "GET", RSC)?.href).toBe("https://frenzsave.com/login?next=%2Ffeed&_rsc=0");
  });
  it("leaves alone: a page load, a keyed RSC fetch, a POST, an API, a static file", () => {
    expect(bareRscTarget(new URL("https://frenzsave.com/"), "GET", h())).toBeNull();
    expect(bareRscTarget(new URL("https://frenzsave.com/?_rsc=1x2y"), "GET", RSC)).toBeNull();
    expect(bareRscTarget(new URL("https://frenzsave.com/"), "POST", RSC)).toBeNull();
    expect(bareRscTarget(new URL("https://frenzsave.com/api/me"), "GET", RSC)).toBeNull();
    expect(bareRscTarget(new URL("https://frenzsave.com/_next/static/x.js"), "GET", RSC)).toBeNull();
  });
  it("a middleware redirect answering an RSC fetch carries its _rsc onto the Location", () => {
    const req = new URL("https://frenzsave.com/downloads?_rsc=abc12");
    expect(rscSafeLocation(new URL("https://frenzsave.com/"), req, RSC).href).toBe("https://frenzsave.com/?_rsc=abc12");
    // a page load's redirect is untouched
    expect(rscSafeLocation(new URL("https://frenzsave.com/"), new URL("https://frenzsave.com/downloads"), h()).href).toBe("https://frenzsave.com/");
    // never onto another origin
    expect(rscSafeLocation(new URL("https://evil.example/"), req, RSC).href).toBe("https://evil.example/");
  });
  it("_rsc never leaks into a sign-in `next`", () => {
    expect(withoutRscParam("/feed?_rsc=abc")).toBe("/feed");
    expect(withoutRscParam("/search?q=cats&_rsc=abc#top")).toBe("/search?q=cats#top");
    expect(withoutRscParam("/search?q=cats")).toBe("/search?q=cats");
  });
  it("🔴 middleware.ts applies all three (guard, safe redirects, clean next) — teeth: the source must call them", () => {
    const mw = readFileSync(path.join(process.cwd(), "middleware.ts"), "utf8");
    expect(mw).toMatch(/bareRscTarget\(request\.nextUrl/);
    expect(mw).toMatch(/withoutRscParam\(/);
    // every redirect in the middleware goes through the RSC-safe helper
    expect(mw.match(/NextResponse\.redirect\(/g) ?? []).toHaveLength(2);
  });
});
