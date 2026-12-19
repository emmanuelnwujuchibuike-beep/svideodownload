import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { avoidOffset, composerBottom } from "./keyboard-space";

describe("avoidOffset", () => {
  it("counts no header under a see-through bar", () => {
    expect(avoidOffset({ headerHeight: 103, headerSeeThrough: true })).toBe(0);
  });
  it("counts a solid bar and anything drawn above the view", () => {
    expect(avoidOffset({ headerHeight: 103, headerSeeThrough: false })).toBe(103);
    expect(avoidOffset({ headerHeight: 103, headerSeeThrough: false, above: 52 })).toBe(155);
  });
});

describe("composerBottom", () => {
  it("drops the home-indicator inset while the keyboard is up", () => {
    expect(composerBottom(34, true, 8)).toBe(8);
    expect(composerBottom(34, false, 8)).toBe(34);
    expect(composerBottom(0, false, 8)).toBe(8);
  });
});

describe("the screens use it", () => {
  const read = (p: string) => readFileSync(resolve(__dirname, "..", p), "utf8");
  it("the post's comment box and the chat's message box", () => {
    for (const p of ["app/post/[id].tsx", "app/chat/[id].tsx"]) {
      const src = read(p);
      expect(src, p).toMatch(/keyboardVerticalOffset=\{[^}]*avoidOffset\(/);
      expect(src, p).toMatch(/composerBottom\(insets\.bottom, keyboardUp/);
    }
  });
});
