import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/ui", () => ({}));

const { AI_TOOLS, SHARE } = await import("./create-menu");

const WEB = resolve(__dirname, "../../../../..");
const page = (path: string) => resolve(WEB, "app/(marketing)", `.${path}`, "page.tsx");

describe("the Create page", () => {
  it("every Frenz AI tool opens a page the website really has", () => {
    expect(AI_TOOLS.length).toBeGreaterThan(0);
    for (const t of AI_TOOLS) expect(existsSync(page(t.path)), t.path).toBe(true);
    // teeth: a made-up tool fails
    expect(existsSync(page("/ai/not-a-tool"))).toBe(false);
  });
  it("shares a post, a reel and a story, and shows nothing that doesn't exist yet", () => {
    expect(SHARE.map((s) => s.id)).toEqual(["post", "reel", "story"]);
    // the code without its comments: what the screen can show
    const screen = readFileSync(resolve(__dirname, "../../app/(tabs)/create.tsx"), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    expect(screen).not.toMatch(/Go Live|soon/i);
    expect(screen).toContain("Resave your content");
  });
});
