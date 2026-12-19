import { describe, expect, it } from "vitest";

import { handOff, REPOST_AUDIENCES, repostCaption, takeHandoff } from "./handoff";

const media = { localId: "m1", uri: "file:///a.mp4", mime: "video/mp4", kind: "video" as const, sizeBytes: 10, width: null, height: null, durationMs: null };

describe("repost handoff", () => {
  it("offers everyone, friends and close friends, as the composer's audiences", () => {
    expect(REPOST_AUDIENCES.map((a) => a.audience)).toEqual(["public", "frenz", "close_friends"]);
  });
  it("is taken exactly once", () => {
    handOff({ media, audience: "frenz", caption: "" });
    expect(takeHandoff()?.audience).toBe("frenz");
    expect(takeHandoff()).toBeNull();
  });
  it("credits the original poster and platform, and says nothing it doesn't know", () => {
    expect(repostCaption({ creatorHandle: "@amy", platformName: "TikTok" })).toBe("via @amy on TikTok");
    expect(repostCaption({ creatorName: "Amy B", platformName: null })).toBe("via Amy B");
    expect(repostCaption({ platformName: "Instagram" })).toBe("via Instagram");
    expect(repostCaption({})).toBe("");
  });
});
