import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

/*
  Owner, 2026-11-28: "remove Adsense completely from the loading for more speed — I don't use Adsense, I use the self
  ad". Lighthouse measured adsbygoogle.js and its ad chain at ~1.1 s of main thread on every public page.
*/
describe("AdSense is not loaded anywhere", () => {
  it("no layout mounts the AdSense loader, and no ad slot renders an AdSense unit", () => {
    for (const f of ["app/layout.tsx", "app/(marketing)/layout.tsx", "app/(app)/layout.tsx"]) {
      const code = readFileSync(f, "utf8").replace(/\{\/\*[\s\S]*?\*\/\}|\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
      expect(code, f).not.toMatch(/<AdSenseSiteScript|adsbygoogle\.js|google-adsense-account/);
    }
    const slot = readFileSync("features/monetization/ad-slot.tsx", "utf8");
    expect(slot).not.toMatch(/<AdSenseUnit|from "\.\/adsense-unit"/);
    expect(slot).toContain('if (ad.format === "adsense") return null;');
  });

  it("the self ads still render", () => {
    const slot = readFileSync("features/monetization/ad-slot.tsx", "utf8");
    expect(slot).toMatch(/case "native":\s*return !!ad\.targetUrl;/);
  });
});
