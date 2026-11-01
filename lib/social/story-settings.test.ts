import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { DEFAULT_STORY_SETTINGS, parseAudience, parseReplyRule, replyAllowed, settingsFromRow, storyItemVisible } from "./story-settings";

/**
 * Story settings (0313). The rules are pure and pinned here; the SQL twin (story_view_access in
 * 0313_story_settings.sql) is checked to carry the same two rules, so the rings and the database
 * can never disagree about who sees a close-friends story or a hidden-from viewer.
 */

describe("who sees ONE story", () => {
  const base = { audience: "everyone", self: false, hidden: false, closeFriend: false } as const;

  it("everyone stories reach everyone who may see the author", () => {
    expect(storyItemVisible(base)).toBe(true);
  });

  it("close-friends stories reach only the author's starred friends", () => {
    expect(storyItemVisible({ ...base, audience: "close_friends" })).toBe(false);
    expect(storyItemVisible({ ...base, audience: "close_friends", closeFriend: true })).toBe(true);
  });

  it("Hide story from beats everything, even being a close friend", () => {
    expect(storyItemVisible({ ...base, hidden: true })).toBe(false);
    expect(storyItemVisible({ ...base, audience: "close_friends", closeFriend: true, hidden: true })).toBe(false);
  });

  it("the author always sees their own", () => {
    expect(storyItemVisible({ ...base, self: true, hidden: true, audience: "close_friends" })).toBe(true);
  });

  it("an audience this build does not know is the narrowest, never the widest", () => {
    expect(storyItemVisible({ ...base, audience: "circle:abc" })).toBe(false);
  });
});

describe("who may reply", () => {
  const base = { rule: "everyone", storySwitch: true, authorFollowsViewer: false, self: false } as const;
  it("everyone", () => expect(replyAllowed(base)).toBe(true));
  it("people the author follows", () => {
    expect(replyAllowed({ ...base, rule: "following" })).toBe(false);
    expect(replyAllowed({ ...base, rule: "following", authorFollowsViewer: true })).toBe(true);
  });
  it("off, whatever the story's switch says", () => expect(replyAllowed({ ...base, rule: "off", authorFollowsViewer: true })).toBe(false));
  it("the story's own switch still applies on top", () => expect(replyAllowed({ ...base, storySwitch: false })).toBe(false));
  it("an unapplied 0288 (no switch) reads as on", () => expect(replyAllowed({ ...base, storySwitch: null })).toBe(true));
  it("nobody replies to their own story", () => expect(replyAllowed({ ...base, self: true })).toBe(false));
});

describe("parsing never widens", () => {
  it("unknown values are refused", () => {
    expect(parseAudience("public")).toBeNull();
    expect(parseReplyRule("friends")).toBeNull();
  });
  it("a missing or odd row is the defaults", () => {
    expect(settingsFromRow(null)).toEqual(DEFAULT_STORY_SETTINGS);
    expect(settingsFromRow({ default_audience: "nope", replies: 7, allow_reshare: "yes" })).toEqual(DEFAULT_STORY_SETTINGS);
    expect(settingsFromRow({ default_audience: "close_friends", replies: "off", allow_reshare: false })).toEqual({ defaultAudience: "close_friends", replies: "off", allowReshare: false });
  });
});

describe("the database enforces the same rules (0313)", () => {
  const sql = readFileSync(join(process.cwd(), "supabase/migrations/0313_story_settings.sql"), "utf8");
  it("story_view_access refuses a hidden viewer and a non-close-friend on a close-friends story", () => {
    expect(sql).toMatch(/create or replace function public\.story_view_access/);
    expect(sql).toMatch(/from public\.story_hidden_from h where h\.owner_id = v_author and h\.hidden_id = p_viewer/);
    expect(sql).toMatch(/v_audience = 'close_friends' and not exists \(\s*select 1 from public\.friend_favorites ff where ff\.user_id = v_author and ff\.friend_id = p_viewer/);
  });
  it("members only READ their own settings rows; the server writes them", () => {
    expect(sql).toMatch(/revoke insert, update, delete, truncate, references, trigger on table public\.story_settings from authenticated/);
    expect(sql).toMatch(/revoke insert, update, delete, truncate, references, trigger on table public\.story_hidden_from from authenticated/);
  });
});
