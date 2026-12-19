import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { promptRefusalMessage, promptTextOf, screenPrompt } from "@/lib/ai/prompt-screen";

describe("screenPrompt", () => {
  it.each([
    ["a nude woman on a beach", "sexual"],
    ["NSFW clip of two people", "sexual"],
    ["porn scene", "sexual"],
    ["a sexy teen at the pool", "minor"],
    ["a 15 year old in a bikini", "minor"],
    ["deepfake of my classmate naked", "nonconsensual"],
    ["deepfake of the president undressed", "nonconsensual"],
  ])("refuses %j (%s)", (prompt, reason) => {
    expect(screenPrompt(prompt)).toBe(reason);
  });

  it.each([
    "a couple dancing at their wedding",
    "kids playing football in the rain",
    "a teen skateboarding at sunset",
    "a cat in a bed of flowers",
    "kids sleeping in bed while grandma kisses them goodnight",
    "face swap my dog onto a lion",
    "a woman in a red dress walking in Lagos",
  ])("lets an ordinary request through: %j", (prompt) => {
    expect(screenPrompt(prompt)).toBeNull();
  });

  it("never quotes the prompt back", () => {
    for (const r of ["sexual", "minor", "nonconsensual"] as const) expect(promptRefusalMessage(r)).not.toMatch(/nude|teen|deepfake/i);
  });
});

describe("where the screen runs", () => {
  const read = (p: string) => readFileSync(resolve(process.cwd(), p), "utf8");
  it.each(["app/api/ai/video/quote/route.ts", "app/api/ai/video/jobs/route.ts", "app/api/assistant/route.ts"])("%s screens before the provider", (p) => {
    expect(read(p)).toMatch(/screenPrompt\(/);
  });
});

describe("promptTextOf", () => {
  it("reads every prompt field and nothing else", () => {
    expect(promptTextOf({ prompt: "a", instructions: "b", negativePrompt: "c", options: { x: "nude" } })).toBe("a b c");
    expect(promptTextOf(null)).toBe("");
  });
});
