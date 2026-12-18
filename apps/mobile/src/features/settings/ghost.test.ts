import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { allGhost, GHOST_SIGNALS, ghostSummary, ghostWrites, readGhost, RECIPROCAL_NOTE } from "./ghost";

const website = readFileSync(resolve(__dirname, "../../../../../lib/privacy/ghost.ts"), "utf8");

describe("Ghost Mode", () => {
  it("has the website's signals, words and reciprocity", () => {
    const specs = [...website.matchAll(/key: "(\w+)",\s+label: "([^"]+)",\s+blurb: "([^"]+)",[\s\S]*?reciprocal: (true|false)/g)].map((m) => [m[1], m[2], m[3], m[4] === "true"]);
    expect(specs.length).toBeGreaterThan(0);
    expect(GHOST_SIGNALS.map((s) => [s.key, s.label, s.hint, s.reciprocal])).toEqual(specs);
  });

  it("reads every never-saved setting as visible", () => {
    expect(readGhost({}, null)).toEqual(allGhost(false));
  });

  it("writes that hide each signal read back as hidden, and back again", () => {
    const visible = allGhost(false);
    const hide = ghostWrites(allGhost(true), visible);
    expect(readGhost(hide.privacy, hide.presence)).toEqual(allGhost(true));
    const show = ghostWrites(visible, allGhost(true));
    expect(readGhost(show.privacy, show.presence)).toEqual(visible);
    expect(show.presence).toBe("available");
  });

  it("writes only what changes", () => {
    const w = ghostWrites({ typing: true, online_status: false }, allGhost(false));
    expect(w).toEqual({ privacy: { typing_indicators_enabled: false }, presence: null });
  });

  it("says how many are hidden, and names the two-way ones", () => {
    expect(ghostSummary(allGhost(true))).toBe("Every activity signal below is hidden.");
    expect(ghostSummary({ ...allGhost(false), typing: true })).toBe("1 of 6 signals hidden.");
    expect(RECIPROCAL_NOTE).toMatch(/^Hiding last seen, typing indicator and read receipts also hides/);
  });
});
