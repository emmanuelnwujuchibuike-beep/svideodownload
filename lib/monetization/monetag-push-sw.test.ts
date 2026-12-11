import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { MONETAG_PUSH_SW_OPTION, MONETAG_PUSH_SW_PATH, resolveMonetagTags, withMonetagSw } from "./monetag";

/**
 * Monetag push in its OWN service worker (owner, 2026-12-11, option "B"): the app's /sw.js keeps the app's push
 * subscription; Monetag's tag is told (its `sw=` option) to register /monetag/sw.js instead.
 */
const ROOT = process.cwd();
const PUSH = '<script src="https://5gvci.com/act/files/tag.min.js?z=11414717" data-cfasync="false" async></script>';

describe("Monetag push runs in its own service worker", () => {
  it("the push tag and the Multitag are pointed at /monetag/sw.js; other formats are untouched", () => {
    const tags = resolveMonetagTags({
      monetag: true,
      monetagSnippet: '<script src="https://5gvci.com/act/files/tag.min.js?z=1"></script>',
      monetagUnits: [
        { type: "push_notification", snippet: PUSH },
        { type: "vignette_banner", snippet: '<script src="https://5gvci.com/act/files/tag.min.js?z=2"></script>' },
      ],
    });
    const byType = Object.fromEntries(tags.map((t) => [t.type, new URL(t.src)]));
    expect(byType.push_notification!.searchParams.get("sw")).toBe("monetag/sw.js");
    expect(byType.push_notification!.searchParams.get("z")).toBe("11414717");
    expect(byType.multitag!.searchParams.get("sw")).toBe("monetag/sw.js");
    expect(byType.vignette_banner!.searchParams.has("sw")).toBe(false);
    // Teeth: Monetag prefixes "/" itself, so a leading slash = "//monetag/sw.js" = another origin, no registration.
    expect(MONETAG_PUSH_SW_OPTION.startsWith("/")).toBe(false);
    expect("/" + MONETAG_PUSH_SW_OPTION).toBe(MONETAG_PUSH_SW_PATH);
  });

  it("an sw the operator pasted is kept; a bad URL is passed through untouched", () => {
    expect(withMonetagSw("push_notification", "https://x.example/tag.min.js?z=1&sw=%2Fother.js")).toBe("https://x.example/tag.min.js?z=1&sw=%2Fother.js");
    expect(withMonetagSw("push_notification", "not a url")).toBe("not a url");
  });

  it("🔴 teeth: the worker file exists, imports Monetag's push code, and the app's /sw.js still never does", () => {
    const own = readFileSync(path.join(ROOT, "public", MONETAG_PUSH_SW_PATH), "utf8");
    expect(own).toMatch(/^importScripts\("https:\/\/5gvci\.com\/act\/files\/service-worker\.min\.js\?r=sw"\);$/m);
    const app = readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
    expect(app).not.toMatch(/^\s*importScripts\([^)]*5gvci/m);
  });
});
