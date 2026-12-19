import { describe, expect, it } from "vitest";

import { canSendWith, insertMention, mentionQuery, moodOf, placeLine, toolExtras } from "./comment-tools";

describe("mentions", () => {
  it("finds the @word being typed at the end", () => {
    expect(mentionQuery("hey @da")).toBe("da");
    expect(mentionQuery("@dan.paul")).toBe("dan.paul");
  });
  it("ignores a bare @, an email, and a finished word", () => {
    expect(mentionQuery("hey @")).toBeNull();
    expect(mentionQuery("mail me a@b")).toBeNull();
    expect(mentionQuery("hey @dan ")).toBeNull();
  });
  it("puts the chosen handle in place of the word", () => {
    expect(insertMention("hey @da", "danpaul")).toBe("hey @danpaul ");
    expect(insertMention("@d", "danpaul")).toBe("@danpaul ");
  });
});

describe("what the tools send", () => {
  const none = { mood: null, place: null, quotedId: null };
  it("sends only what was set", () => {
    expect(toolExtras(none)).toEqual({});
    expect(toolExtras({ mood: "tip", place: { lat: 6.5, lng: 3.4, label: "Lagos" }, quotedId: "q1" })).toEqual({
      mood: "tip",
      quotedCommentId: "q1",
      locationLat: 6.5,
      locationLng: 3.4,
      locationLabel: "Lagos",
    });
  });
  it("drops a mood the server doesn't know", () => {
    expect(toolExtras({ ...none, mood: "angry" })).toEqual({});
    expect(moodOf("tip")?.emoji).toBe("💡");
  });
  it("lets a place go alone, never a mood or quote alone", () => {
    expect(canSendWith("", { ...none, place: { lat: 1, lng: 2, label: null } }, false)).toBe(true);
    expect(canSendWith(" ", { ...none, mood: "tip", quotedId: "q" }, false)).toBe(false);
    expect(canSendWith("hi", none, false)).toBe(true);
  });
  it("names a place, else gives its coordinates", () => {
    expect(placeLine({ lat: 6.52437, lng: 3.37921, label: null })).toBe("6.5244, 3.3792");
    expect(placeLine({ lat: 0, lng: 0, label: "Ikeja, Lagos" })).toBe("Ikeja, Lagos");
  });
});

describe("the writing assist's languages", () => {
  it("are the website's", async () => {
    const { readFileSync } = await import("node:fs");
    const { resolve } = await import("node:path");
    const { ASSIST_LANGUAGES } = await import("./comment-tools");
    const web = readFileSync(resolve(__dirname, "../../../../../features/social/comment-ai-assist.tsx"), "utf8");
    const list = /const LANGUAGES = (\[[^\]]+\])/.exec(web)?.[1];
    expect(JSON.parse(list ?? "[]")).toEqual([...ASSIST_LANGUAGES]);
  });
});
