import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

/* Owner 2026-12-18: the feed plays by itself and stops when you scroll past or leave the page; it plays in the card,
   not the iOS player. Avatars open the person's profile. A tapped cover offers View and Edit, with no Edit cover
   button over a cover that exists. These read the screens' source, as Metro can't load them in Vitest. */

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

/** a feed card that hands its video to the native iOS player, or never stops it */
export const feedVideoProblems = (src: string): string[] => {
  const out: string[] = [];
  if (/nativeControls(?!=\{false\})/.test(src)) out.push("native player");
  // a player exists only near the post in view (in view, or warm), and it only plays while in view
  if (!/playing \|\| warm \? \(\s*<FeedVideo[^>]*active=\{playing\}/.test(src)) out.push("player not tied to playing");
  if (!/playWhen\(player, active\)/.test(src) || /useVideoPlayer\(uri, \(p\) => \{[^}]*p\.play\(\)/.test(src)) out.push("warm player plays");
  return out;
};

describe("feed video", () => {
  it("plays in the card, only while it is the post in view", () => {
    expect(feedVideoProblems(read("features/feed/FeedCard.tsx"))).toEqual([]);
  });
  it("the home feed stops when the page or app is not on screen", () => {
    const home = read("app/(tabs)/index.tsx");
    expect(home).toMatch(/focused && appActive \? inView : null/);
    expect(home).toMatch(/viewabilityConfigCallbackPairs=\{viewPairs\}/);
  });
  it("the check has teeth", () => {
    expect(feedVideoProblems("<VideoView nativeControls />")).toContain("native player");
    expect(feedVideoProblems("{started ? <FeedVideo uri={u} active /> : null}")).toContain("player not tied to playing");
    const ok = "{playing || warm ? (\n <FeedVideo uri={plan.uri} active={playing} />) : null} playWhen(player, active)";
    expect(feedVideoProblems(ok)).toEqual([]);
    expect(feedVideoProblems(ok + " useVideoPlayer(uri, (p) => { p.loop = true; p.play(); })")).toContain("warm player plays");
  });
});

describe("avatars open profiles", () => {
  it.each([
    ["features/feed/FeedCard.tsx", "item.publisher.handle"],
    ["features/comments/CommentParts.tsx", "c.author?.handle"],
    ["app/reels.tsx", "item.publisher.handle"],
    ["app/chat/[id].tsx", "params.handle"],
    ["app/(tabs)/messages.tsx", "c.other?.handle"],
  ])("%s passes the handle", (file, expr) => {
    expect(read(file)).toContain(`handle={${expr}}`.replace("handle={params.handle}", "handle={isGroup ? null : params.handle}").replace("handle={c.other?.handle}", 'handle={c.type === "group" ? null : c.other?.handle}'));
  });
});

describe("profile pictures", () => {
  it("hides Edit cover once there is a cover; the cover itself offers View and Edit", () => {
    const src = read("app/(tabs)/profile.tsx");
    expect(src).toContain("onEditCover && !bannerUrl ?");
    expect(src).not.toMatch(/"Edit cover" : "Add cover"/);
    expect(src).toMatch(/View cover/);
    expect(src).toMatch(/Edit cover/);
  });
});

describe("the feed tabs float", () => {
  /* Owner 2026-12-18: "put this tab on the top header that float on scroll" — in Liquid Glass, like every floating control. */
  const tabsFloat = (src: string) => {
    const bar = src.indexOf("<FloatingTopBar");
    const tabs = src.indexOf('accessibilityRole="tablist"');
    // the only tab list is the one inside the floating bar's glass centre
    return bar >= 0 && tabs > bar && /center=\{[\s\S]*<GlassSurface/.test(src.slice(bar));
  };
  it("For You · Following · Reels sit in the floating glass header, not in the list", () => {
    expect(tabsFloat(read("app/(tabs)/index.tsx"))).toBe(true);
  });
  it("the check has teeth", () => {
    expect(tabsFloat('<View accessibilityRole="tablist" /> ListHeaderComponent <FloatingTopBar left={x} />')).toBe(false);
  });
});
