import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE FAST PAGES PAINT FROM CSS IN THEIR OWN HTML — NO STYLESHEET ROUND TRIP
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-11-01: "make the landing/Download page total LCP below 2s and FCP below 1s … the landing should show the
 * header and the stripe loader in 1s or below, before showing the full page in 2s or below" — and "the whole app
 * stylesheet should never load on landing".
 *
 * Measured the same day on the live landing: nothing painted until a 331 kB (52 kB brotli) stylesheet had arrived —
 * a second request after the HTML, on a fresh connection still in TCP slow start. 180 kB of it was hand-written CSS
 * for the app (streak sheets, chat, AI, profile…) that Tailwind cannot purge, and the rest every marketing page's
 * utilities. The CSS the server-rendered landing actually uses is ~15 kB brotli.
 *
 * So each page below gets exactly that CSS, generated at build time (scripts/critical-css.mjs, run by next.config.ts
 * before anything compiles) and written INTO its HTML (`<CriticalStyles>`, hoisted to <head> by React). The full sheet
 * the page used before (`app/entry.css` / `app/app.css`) still loads — after hydration, never blocking the paint
 * (`<LateStylesheet>`), so the client-only parts (menus, sheets, the batch panel) are styled by the time anyone can
 * open them. The full sheet is the same rules in the same order, so once it lands the page cascades exactly as before.
 *
 * Which files count: what renders WITHOUT anyone touching the page — static imports plus every `next/dynamic` /
 * `lazy` component, `ssr: false` included, from the root layout down to the page. A client-only component mounts at
 * hydration, the same moment the full sheet is requested; leaving it out raced the two (measured 2026-11-01: the ad
 * frame, a sticky bar and the profile's promo card drew unstyled when the sheet lost). A plain `import()` (an effect,
 * a tap) loads later and is covered by the full sheet.
 */
export type CriticalPage = {
  /** the generated module name (lib/perf/critical/<name>.ts) */
  name: string;
  /** files or folders the server renders for this page, root layout first */
  roots: string[];
  /** the full stylesheet the page loads after hydration */
  sheet: "entry" | "app";
};

const ROOT_LAYOUT = ["app/layout.tsx"];
const MARKETING = [...ROOT_LAYOUT, "app/(marketing)/layout.tsx", "app/(marketing)/template.tsx"];
const APP = [...ROOT_LAYOUT, "app/(app)/layout.tsx", "app/(app)/template.tsx"];

export const CRITICAL_PAGES: CriticalPage[] = [
  // + the sections that arrive on the first scroll (app/landing-sections) — fetched after hydration, racing the late sheet
  { name: "landing", roots: [...MARKETING, "app/(marketing)/page.tsx", "app/landing-sections"], sheet: "entry" },
  // the category hubs on frenzsave.com, and download.frenzsave.com's home, platform pages and guides (moved 2026-12-05)
  { name: "downloader", roots: [...MARKETING, "app/(marketing)/[downloader]/page.tsx", "app/(download)/download-site/page.tsx", "app/(download)/download-site/[downloader]/page.tsx"], sheet: "entry" },
  { name: "profile-door", roots: [...MARKETING, "app/(marketing)/profile/page.tsx"], sheet: "entry" },
  { name: "downloads", roots: [...APP, "app/(app)/downloads/page.tsx", "app/(app)/downloads/loading.tsx"], sheet: "app" },
  { name: "profile", roots: [...ROOT_LAYOUT, "app/u"], sheet: "app" },
];

const SOURCE = /\.(tsx?|jsx?|mjs)$/;
/*
  The generated CSS itself is never page source: the fast pages import it, and reading it back made every class it
  named look "used" — each build's sheet could only grow on the last one (measured 2026-11-01: 90 → 99 → 103 kB).
*/
const GENERATED = /[\\/]lib[\\/]perf[\\/]critical[\\/]/;
const STATIC_IMPORT = /(?:^|[^.\w$])(?:import|export)\s+(?!type\b)(?:[^'";]*?from\s*)?["']([^"']+)["']/gm;
const SERVER_RENDERED_LAZY = /\b(?:dynamic|lazy)\s*\(/g;

function resolveFile(p: string): string | null {
  for (const ext of ["", ".ts", ".tsx", ".js", ".mjs", "/index.ts", "/index.tsx", "/index.js"]) {
    const f = p + ext;
    if (SOURCE.test(f) && existsSync(f) && statSync(f).isFile()) return f;
  }
  return null;
}

function listDir(dir: string, out: string[]) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) listDir(p, out);
    else if (SOURCE.test(name) && !/\.test\./.test(name)) out.push(p);
  }
}

/** the text of a call from its opening "(" to the matching ")" */
function callText(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "(") depth++;
    else if (src[i] === ")" && --depth === 0) return src.slice(open, i + 1);
  }
  return src.slice(open);
}

/** Specifiers a module renders without interaction: static imports + every `dynamic()`/`lazy()` component. */
export function serverRenderedSpecifiers(src: string): string[] {
  const specs: string[] = [];
  for (const m of src.matchAll(STATIC_IMPORT)) specs.push(m[1]!);
  for (const m of src.matchAll(SERVER_RENDERED_LAZY)) {
    const call = callText(src, m.index! + m[0].length - 1);
    const target = /import\(\s*["']([^"']+)["']\s*\)/.exec(call);
    if (target) specs.push(target[1]!);
  }
  return specs;
}

/** Absolute paths of every project file the server renders for `roots` (relative to `rootDir`). */
export function firstPaintFiles(rootDir: string, roots: readonly string[]): string[] {
  const seen = new Set<string>();
  const queue: string[] = [];
  for (const r of roots) {
    const abs = path.join(rootDir, r);
    if (!existsSync(abs)) throw new Error(`critical-css: root ${r} does not exist`);
    const start: string[] = [];
    if (statSync(abs).isDirectory()) listDir(abs, start);
    else start.push(abs);
    for (const f of start) {
      if (seen.has(f)) continue;
      seen.add(f);
      queue.push(f);
    }
  }
  while (queue.length) {
    const file = queue.shift()!;
    const src = readFileSync(file, "utf8");
    for (const spec of serverRenderedSpecifiers(src)) {
      const target = spec.startsWith("@/") ? path.join(rootDir, spec.slice(2)) : spec.startsWith(".") ? path.resolve(path.dirname(file), spec) : null;
      const hit = target && resolveFile(target);
      if (hit && !seen.has(hit) && !GENERATED.test(hit)) {
        seen.add(hit);
        queue.push(hit);
      }
    }
  }
  return [...seen].sort();
}
