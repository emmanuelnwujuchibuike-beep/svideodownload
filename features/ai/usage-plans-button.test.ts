import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const code = (f: string) => readFileSync(f, "utf8");

// Owner, 2026-12-05: "change this withdraw button to plan button that shows Ai plans for subscribing".
describe("the AI usage page's second button is Plans", () => {
  const page = code("features/ai/frenz-ai-usage-page.tsx");
  const card = code("features/ai/credits/ai-credits-card.tsx");

  it("Plans opens the AI plans sheet the credits card already owns — the same plans, checkout and wallet payment", () => {
    expect(page).toMatch(/setPlansKey\(\(k\) => k \+ 1\);[\s\S]{0,400}Plans\s*<\/button>/);
    expect(page).toContain("openPlansKey={plansKey}");
    expect(card).toContain("if (openPlansKey > 0) setSheet(true);");
  });

  it("teeth: no Withdraw button is left there, and cashing out is still one tap away on /rewards", () => {
    expect(page).not.toMatch(/>\s*Withdraw\s*</);
    expect(page).not.toContain("WithdrawChooser");
    expect(page).toMatch(/<TapOnceLink\s+href="\/rewards"/);
    expect(code("features/rewards/rewards-page.tsx")).toMatch(/Withdraw/);
  });
});
