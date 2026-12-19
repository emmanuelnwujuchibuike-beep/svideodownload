/** The chat's top bar is frosted glass over a wallpaper with the messages scrolling under it, like WhatsApp (owner 2026-12-19); solid without one. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

const room = readFileSync(resolve(__dirname, "../../app/chat/[id].tsx"), "utf8");

function frostProblems(src: string): string[] {
  const out: string[] = [];
  if (!/const frosted = Platform\.OS === "ios" && !!\(myWallpaper \?\? sharedWallpaper\);/.test(src)) out.push("frost isn't tied to the wallpaper");
  if (!/headerTransparent: frosted,/.test(src)) out.push("the bar is never see-through");
  if (!/headerBlurEffect: frosted \?/.test(src)) out.push("no frost behind the bar");
  if (!/ListFooterComponent=\{topSpace \? <View style=\{\{ height: topSpace \}\} \/> : undefined\}/.test(src)) out.push("the oldest message would hide under the bar");
  if (/paddingTop: frosted \? headerHeight : 0/.test(src)) out.push("messages stop below the bar instead of scrolling under it");
  // the see-through bar adds nothing above the keyboard; a solid one (and a pinned bar under it) does (keyboard-space.ts)
  if (!/keyboardVerticalOffset=\{Platform\.OS === "ios" \? avoidOffset\(\{ headerHeight, headerSeeThrough: frosted, above: !frosted && pinned \? pinnedHeight : 0 \}\) : 0\}/.test(src)) out.push("the keyboard lift ignores the overlaid bar");
  return out;
}

describe("chat top bar over a wallpaper", () => {
  it("is frosted glass with a wallpaper, solid without", () => {
    expect(frostProblems(room)).toEqual([]);
  });
  it("catches a solid-only bar (teeth)", () => {
    expect(frostProblems("headerTransparent: false, headerBlurEffect: undefined, paddingTop: frosted ? headerHeight : 0")).toEqual([
      "frost isn't tied to the wallpaper",
      "the bar is never see-through",
      "no frost behind the bar",
      "the oldest message would hide under the bar",
      "messages stop below the bar instead of scrolling under it",
      "the keyboard lift ignores the overlaid bar",
    ]);
  });
});
