import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { chosenPlan, fillFields, itemKey, linkLabel, linksFromText, mapPool } from "./multi-links";
import type { SaveFormat } from "./save-plan";

const f = (formatId: string, kind: SaveFormat["kind"] = "video"): SaveFormat => ({ formatId, kind, label: formatId, ext: "mp4", filesize: null, separate: true, thumbnail: null });
const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

describe("links from pasted text", () => {
  it("finds every link once, in order, and leaves plain words out", () => {
    expect(linksFromText("look https://a.com/1 and\nhttps://b.com/2, tiktok.com/@x/video/9 https://a.com/1 hello")).toEqual([
      "https://a.com/1",
      "https://b.com/2",
      "tiktok.com/@x/video/9",
    ]);
  });
  it("teeth: a sentence with no link yields nothing", () => {
    expect(linksFromText("hello there friend")).toEqual([]);
  });
});

describe("filling the fields", () => {
  it("fills empty fields, adds fields up to the limit, and counts what did not fit", () => {
    expect(fillFields(["", ""], ["a.com/1", "b.com/2", "c.com/3", "d.com/4"], 3)).toEqual({ fields: ["a.com/1", "b.com/2", "c.com/3"], dropped: 1 });
  });
  it("never adds a link twice", () => {
    expect(fillFields(["a.com/1", ""], ["a.com/1", "b.com/2"], 3)).toEqual({ fields: ["a.com/1", "b.com/2"], dropped: 0 });
  });
});

describe("reading links a few at a time", () => {
  it("never runs more than the limit at once and keeps the order", async () => {
    let running = 0;
    let peak = 0;
    const out = await mapPool([1, 2, 3, 4, 5], 2, async (n) => {
      running += 1;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 5 * (6 - n)));
      running -= 1;
      return n * 10;
    });
    expect(out).toEqual([10, 20, 30, 40, 50]);
    expect(peak).toBe(2);
  });
});

describe("what gets saved", () => {
  it("every item of every link, minus the ones untoggled; a link with none left is skipped", () => {
    const sources = [{ items: [f("a"), f("b")] }, null, { items: [f("a")] }];
    const plan = chosenPlan(sources, new Set([itemKey(0, "b"), itemKey(2, "a")]));
    expect(plan.map((p) => [p.index, p.items.map((i) => i.formatId)])).toEqual([[0, ["a"]]]);
  });
  it("the same format id in two links is two items", () => {
    const plan = chosenPlan([{ items: [f("best")] }, { items: [f("best")] }], new Set([itemKey(0, "best")]));
    expect(plan.map((p) => p.index)).toEqual([1]);
  });
  it("labels the link being saved", () => {
    expect(linkLabel(1, 3, "40%")).toBe("Link 2 of 3 · 40%");
    expect(linkLabel(0, 1, "40%")).toBe("40%");
  });
});

describe("the screen", () => {
  it("is registered, opened from Scan & Rewatch, and saves through the shared save path", () => {
    expect(read("app/_layout.tsx")).toMatch(/<Stack\.Screen name="multi-save"/);
    expect(read("app/scan-rewatch.tsx")).toMatch(/router\.push\("\/multi-save"\)/);
    const screen = read("app/multi-save.tsx");
    expect(screen).toMatch(/saveLinkItems\(/);
    expect(screen).toMatch(/mapPool\(/);
    expect(screen).toMatch(/pickItems\(preview\.formats\)/);
    expect(screen).toMatch(/<ItemGrid/);
  });
});
