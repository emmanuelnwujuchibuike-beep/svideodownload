import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import postcss from "postcss";
import { describe, expect, it } from "vitest";

import { CRITICAL_PAGES, firstPaintFiles, serverRenderedSpecifiers } from "./critical-css";
import { classIndex, deadSelector, pruneRoot, requiredClasses } from "./prune-css.mjs";

/**
 * The fast pages paint from CSS in their own HTML (lib/perf/critical-css.ts, owner 2026-11-01: "the whole app
 * stylesheet should never load on landing"). Pins the three things that can silently go wrong: the walk that decides
 * which files count, the pruning that decides which rules stay, and the wiring of every fast page.
 */
const ROOT = process.cwd();
const read = (p: string) => readFileSync(path.join(ROOT, p), "utf8");

describe("which files count: what the SERVER renders", () => {
  // ssr:false components mount at hydration, racing the late sheet — they count (2026-11-01); a plain import() does not
  it("static imports and every dynamic()/lazy() component; never a plain import() (teeth: a fixture)", () => {
    const src = [
      'import { A } from "@/lib/a";',
      'import type { T } from "@/lib/t";',
      'export { C } from "./c";',
      'const S = dynamic(() => import("@/lib/ssr"), { loading: () => null });',
      'const N = dynamic(() => import("@/lib/no-ssr").then((m) => m.N), { ssr: false });',
      'const L = lazy(() => import("@/lib/lazy"));',
      'useEffect(() => { void import("@/lib/later"); }, []);',
    ].join("\n");
    expect(serverRenderedSpecifiers(src).sort()).toEqual(["./c", "@/lib/a", "@/lib/lazy", "@/lib/no-ssr", "@/lib/ssr"]);
  });

  it("walks a tree from its roots (teeth: unreferenced files and later-loaded modules stay out)", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "critical-"));
    mkdirSync(path.join(dir, "app"));
    mkdirSync(path.join(dir, "lib"));
    writeFileSync(path.join(dir, "app/page.tsx"), 'import { A } from "@/lib/a";\nconst open = () => import("@/lib/b");\n');
    writeFileSync(path.join(dir, "lib/a.ts"), 'export { X } from "./x";\n');
    for (const f of ["b", "x", "unused"]) writeFileSync(path.join(dir, `lib/${f}.ts`), "export const v = 1;\n");
    const got = firstPaintFiles(dir, ["app/page.tsx"]).map((f) => path.relative(dir, f).split(path.sep).join("/"));
    expect(got).toEqual(["app/page.tsx", "lib/a.ts", "lib/x.ts"]);
  });

  it("a missing root fails loudly rather than generating an empty sheet", () => {
    expect(() => firstPaintFiles(ROOT, ["app/(marketing)/no-such-page.tsx"])).toThrow(/does not exist/);
  });

  it("the landing's walk reaches its header, paste box, tool rows and bottom nav — and no signed-in screen", () => {
    const landing = CRITICAL_PAGES.find((p) => p.name === "landing")!;
    const got = new Set(firstPaintFiles(ROOT, landing.roots).map((f) => path.relative(ROOT, f).split(path.sep).join("/")));
    for (const f of ["components/layout/site-header.tsx", "features/downloads/download-box.tsx", "features/downloads/tool-rows.tsx", "components/landing/mobile-app-nav.tsx"]) expect(got.has(f), f).toBe(true);
    expect(got.has("features/social/conversation-room.tsx")).toBe(false);
  });

  it("never reads the generated CSS back as page source (it fed itself: 90 → 99 → 103 kB)", () => {
    for (const page of CRITICAL_PAGES) {
      const got = firstPaintFiles(ROOT, page.roots).map((f) => path.relative(ROOT, f).split(path.sep).join("/"));
      expect(got.filter((f) => f.startsWith("lib/perf/critical/")), page.name).toEqual([]);
      // ...while the page still imports it (so this exclusion is what keeps it out)
    }
    expect(read("app/(marketing)/page.tsx")).toContain('from "@/lib/perf/critical/landing"');
  });
});

describe("which rules stay", () => {
  const index = classIndex('<div className="flex md:p-4 w-[3px] card dark:bg-x" /> classList.add("is-open")');
  it("plain, variant and arbitrary classes are found by their real text", () => {
    expect(requiredClasses(".md\\:p-4")).toEqual(["md:p-4"]);
    expect(requiredClasses(".w-\\[3px\\]")).toEqual(["w-[3px]"]);
    expect(requiredClasses(".\\32xl\\:p-1")).toEqual(["2xl:p-1"]);
    // escaped parens belong to the class — they dropped every calc()/var()/clamp() utility until 2026-11-01
    expect(requiredClasses(".pt-\\[calc\\(var\\(--frenz-safe-top\\)\\+4\\.5rem\\)\\]")).toEqual(["pt-[calc(var(--frenz-safe-top)+4.5rem)]"]);
    expect(requiredClasses(".min-\\[380px\\]\\:w-\\[calc\\(100\\%-1\\.75rem\\)\\]:not(.x)")).toEqual(["min-[380px]:w-[calc(100%-1.75rem)]"]);
    const paren = classIndex('<section className="pt-[calc(var(--frenz-safe-top)+4.5rem)]" />');
    expect(deadSelector(".pt-\\[calc\\(var\\(--frenz-safe-top\\)\\+4\\.5rem\\)\\]", paren.has)).toBe(false);
    expect(deadSelector(".pt-\\[calc\\(var\\(--frenz-safe-top\\)\\+5rem\\)\\]", paren.has)).toBe(true);
    for (const s of [".flex", ".md\\:p-4", ".w-\\[3px\\]", ".card .is-open", "html", ":root", "[data-x]", ".card:not(.missing)", ".dark\\:bg-x:is(.dark *)"]) expect(deadSelector(s, index.has), s).toBe(false);
  });
  it("teeth: a rule naming a class the page never mentions is dead", () => {
    for (const s of [".streak-sheet", ".card .streak-chip", ".md\\:p-8", ".w-\\[4px\\]", ".flexbox"]) expect(deadSelector(s, index.has), s).toBe(true);
  });
  it("prunes in place without reordering, splits mixed selector lists, drops emptied @media and unused @keyframes", () => {
    const root = postcss.parse(
      ".a{color:red}.dead{color:blue}@media (min-width:1px){.dead2{x:1}}.flex,.gone{display:flex}.card{animation:spin 1s}@keyframes spin{to{x:1}}@keyframes unused{to{x:1}}",
    );
    pruneRoot(root, classIndex("a flex card").has, new Set(["a", "flex", "card"]));
    expect(root.toString()).toBe(".a{color:red}.flex{display:flex}.card{animation:spin 1s}@keyframes spin{to{x:1}}");
  });
});

describe("every fast page is wired", () => {
  const WIRED: Record<string, string[]> = {
    landing: ["app/(marketing)/page.tsx"],
    downloader: ["app/(marketing)/[downloader]/page.tsx", "app/(download)/download-site/page.tsx", "app/(download)/download-site/[downloader]/page.tsx"],
    "profile-door": ["app/(marketing)/profile/page.tsx"],
    downloads: ["app/(app)/downloads/page.tsx", "app/(app)/downloads/loading.tsx"],
    profile: ["app/u/layout.tsx"],
  };
  for (const page of CRITICAL_PAGES) {
    it(`${page.name}: renders its CSS, loads its full sheet late, and imports no render-blocking sheet`, () => {
      expect(existsSync(path.join(ROOT, `lib/perf/critical/${page.name}.ts`))).toBe(true);
      for (const f of WIRED[page.name]!) {
        const src = read(f);
        expect(src, f).toContain(`<CriticalStyles name="${page.name}"`);
        expect(src, f).not.toMatch(/^import\s+"[./]+(?:app|entry|globals)\.css";/m);
      }
      expect(read(WIRED[page.name]![0]!)).toContain(`<LateStylesheet sheet="${page.sheet}" />`);
    });
  }
  it("the generated CSS carries what the first screen draws", () => {
    const css = (n: string) => read(`lib/perf/critical/${n}.ts`);
    // the bottom nav's glass (the tool rows too), the brand tokens, the dark theme
    for (const n of ["landing", "downloads"]) {
      expect(css(n)).toContain(".frenz-nav-glass");
      expect(css(n)).toContain("--frenz-violet");
      expect(css(n)).toContain(".dark");
    }
    // nothing signed-in-only reached the landing's (chat bubbles, the profile columns)
    expect(css("landing")).not.toContain(".frenz-message-bubble");
    expect(css("landing")).not.toContain("frenz-profile-cols");
  });
  it("no @media range syntax: an iPhone before iOS 16.4 must read the inlined CSS like the full sheet", () => {
    // the minifier wrote `(width>=380px)` until it was given targets (2026-11-01). @container keeps its own syntax —
    // every browser with container queries reads ranges.
    const range = /@media[^{]*\((?:min-|max-)?(?:width|height)\s*[<>]/;
    expect(range.test("@media (width>=380px){.a{x:1}}")).toBe(true);
    for (const page of CRITICAL_PAGES) expect(range.test(read(`lib/perf/critical/${page.name}.ts`)), page.name).toBe(false);
  });
  it("is regenerated at the start of every build, before anything compiles", () => {
    const cfg = read("next.config.ts");
    expect(cfg).toContain('execFileSync(process.execPath, ["scripts/critical-css.mjs"]');
    expect(read("vercel.json")).toMatch(/"buildCommand":\s*"next build"/);
  });
  it("the late sheet is a plain import() — never next/dynamic, which would preload it as a blocking <link>", () => {
    const late = read("features/perf/late-stylesheet.tsx");
    expect(late).toContain('import("./late-entry-css")');
    expect(late).toContain('import("./late-app-css")');
    expect(late).not.toMatch(/from\s+["']next\/dynamic["']/);
    expect(read("features/perf/late-entry-css.ts")).toContain('import "@/app/entry.css";');
    expect(read("features/perf/late-app-css.ts")).toContain('import "@/app/app.css";');
  });
});
