import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ View: () => null }));
vi.mock("@/components/ui", () => ({}));
vi.mock("@/theme/ThemeProvider", () => ({}));

const { AI_HERO } = await import("./AiHero");

describe("the Frenz AI hero", () => {
  it("uses the website's words", () => {
    const web = readFileSync(resolve(__dirname, "../../../../../features/ai/frenz-ai-welcome.tsx"), "utf8");
    expect(web).toContain(AI_HERO.headline[0]);
    expect(web).toContain(AI_HERO.headline[1]);
    expect(web).toContain(AI_HERO.line);
    for (const c of AI_HERO.chips) expect(web).toContain(`label: "${c.label}"`);
  });
  it("sells nothing (it shows on iPhone)", () => {
    expect(JSON.stringify(AI_HERO)).not.toMatch(/\$|₦|price|buy|purchase|subscribe|upgrade|credits?\b|website/i);
  });
  it("sits on Create", () => {
    expect(readFileSync(resolve(__dirname, "../../app/(tabs)/create.tsx"), "utf8")).toMatch(/<AiHero \/>/);
  });
});
