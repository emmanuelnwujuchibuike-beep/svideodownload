import type { FeedItem } from "@frenzsave/sdk";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { setReelLead, takeReelLead, withLead } from "./reel-lead";

const it_ = (id: string) => ({ id }) as FeedItem;

describe("a feed video opens in Reels", () => {
  it("the tapped post leads the list once, never twice", () => {
    setReelLead(it_("b"));
    const lead = takeReelLead("b");
    expect(withLead(lead, [it_("a"), it_("b"), it_("c")]).map((i) => i.id)).toEqual(["b", "a", "c"]);
    expect(takeReelLead("b")).toBeNull();
    expect(withLead(null, [it_("a")]).map((i) => i.id)).toEqual(["a"]);
  });
  it("feed and Reels play the same pooled player, and a tap on the video opens Reels (the speaker still mutes)", () => {
    const card = readFileSync(new URL("./FeedCard.tsx", import.meta.url), "utf8");
    const reels = readFileSync(new URL("../../app/reels.tsx", import.meta.url), "utf8");
    expect(card).toMatch(/usePooledPlayer\(uri\)/);
    expect(reels).toMatch(/usePooledPlayer\(uri\)/);
    expect(card).not.toMatch(/useVideoPlayer\(/);
    expect(reels).not.toMatch(/useVideoPlayer\(/);
    expect(card).toMatch(/onSingle=\{plan\.kind === "video" \? \(\) => openReel\(\) : undefined\}/);
    expect(card).toMatch(/accessibilityLabel=\{muted \? "Turn sound on" : "Turn sound off"\} onPress=\{\(\) => setFeedMuted\(!muted\)\}/);
  });
});
