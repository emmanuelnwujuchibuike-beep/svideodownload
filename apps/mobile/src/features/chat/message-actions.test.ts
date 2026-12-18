import type { ChatMessage, ChatPoll } from "@frenzsave/sdk";
import { describe, expect, it } from "vitest";

import { messageActions, nextReaction, pollDraftError, pollIdOf, pollShares, quoteText, typingLabel, withReaction, withVote } from "./message-actions";

const msg = (over: Partial<ChatMessage> = {}): ChatMessage => ({
  id: "m1",
  body: "hello",
  createdAt: "2026-12-18T10:00:00Z",
  mine: true,
  senderId: "me",
  encryptionIv: null,
  deliveredAt: null,
  readAt: null,
  replyTo: null,
  editedAt: null,
  deletedAt: null,
  pinned: false,
  reactions: [],
  attachments: [],
  metadata: null,
  ...over,
});

describe("message actions", () => {
  it("your own text: reply, copy, edit, pin, star, forward, unsend", () => {
    expect(messageActions(msg(), { starred: false })).toEqual(["reply", "copy", "edit", "pin", "star", "forward", "unsend"]);
  });
  it("someone else's message can't be edited or unsent", () => {
    const a = messageActions(msg({ mine: false }), { starred: true });
    expect(a).not.toContain("edit");
    expect(a).not.toContain("unsend");
    expect(a).toContain("unstar");
  });
  it("a card (poll) or a file can't be edited", () => {
    expect(messageActions(msg({ metadata: { kind: "poll", pollId: "p" } }), { starred: false })).not.toContain("edit");
  });
  it("a deleted message offers nothing", () => {
    expect(messageActions(msg({ deletedAt: "2026-12-18T10:01:00Z" }), { starred: false })).toEqual([]);
  });
  it("offers who reacted only when someone did, and unpin when pinned", () => {
    const a = messageActions(msg({ pinned: true, reactions: [{ emoji: "🔥", count: 1, mine: false }] }), { starred: false });
    expect(a).toContain("reactions");
    expect(a).toContain("unpin");
  });
});

describe("reactions — one per member", () => {
  it("adds yours", () => {
    expect(withReaction(msg(), "🔥").reactions).toEqual([{ emoji: "🔥", count: 1, mine: true }]);
  });
  it("moves yours to a new emoji, keeping other people's", () => {
    const m = msg({ reactions: [{ emoji: "🔥", count: 2, mine: true }, { emoji: "😂", count: 1, mine: false }] });
    expect(withReaction(m, "😂").reactions).toEqual([{ emoji: "🔥", count: 1, mine: false }, { emoji: "😂", count: 2, mine: true }]);
  });
  it("removes yours and drops an emptied chip", () => {
    expect(withReaction(msg({ reactions: [{ emoji: "🔥", count: 1, mine: true }] }), null).reactions).toEqual([]);
  });
  it("tapping your own emoji again takes it away", () => {
    const m = msg({ reactions: [{ emoji: "🔥", count: 1, mine: true }] });
    expect(nextReaction(m, "🔥")).toBeNull();
    expect(nextReaction(m, "😂")).toBe("😂");
  });
});

describe("words", () => {
  it("quotes a reply in one short line", () => {
    expect(quoteText("a\n  b", false)).toBe("a b");
    expect(quoteText("x".repeat(100), false, 10)).toBe(`${"x".repeat(9)}…`);
    expect(quoteText("anything", true)).toBe("Message deleted");
  });
  it("says who is typing, as the website does", () => {
    expect(typingLabel([])).toBeNull();
    expect(typingLabel(["Ada"])).toBe("Ada is typing…");
    expect(typingLabel(["Ada", "Bo"])).toBe("Ada and Bo are typing…");
    expect(typingLabel(["Ada", "Bo", "Cy"])).toBe("Ada and 2 others are typing…");
  });
});

describe("polls", () => {
  const poll: ChatPoll = { id: "p", question: "Where?", options: ["A", "B", "C"], votesByOption: [1, 3, 0], totalVotes: 4, viewerOptionIndex: null };
  it("reads the poll id from a poll message only", () => {
    expect(pollIdOf(msg({ metadata: { kind: "poll", pollId: "p" } }))).toBe("p");
    expect(pollIdOf(msg({ metadata: { kind: "gift" } }))).toBeNull();
  });
  it("shares in whole percent, zero with no votes", () => {
    expect(pollShares(poll)).toEqual([25, 75, 0]);
    expect(pollShares({ votesByOption: [0, 0], totalVotes: 0 })).toEqual([0, 0]);
  });
  it("a first vote adds one; changing it moves it", () => {
    const first = withVote(poll, 2);
    expect(first).toMatchObject({ votesByOption: [1, 3, 1], totalVotes: 5, viewerOptionIndex: 2 });
    expect(withVote(first, 0)).toMatchObject({ votesByOption: [2, 3, 0], totalVotes: 5, viewerOptionIndex: 0 });
    expect(withVote(first, 2)).toBe(first);
  });
  it("a draft needs a question and 2–6 options", () => {
    expect(pollDraftError("", ["a", "b"])).toBe("Ask a question.");
    expect(pollDraftError("Q", ["a", " "])).toBe("Add at least two options.");
    expect(pollDraftError("Q", ["1", "2", "3", "4", "5", "6", "7"])).toBe("Six options at most.");
    expect(pollDraftError("Q", ["a", "b"])).toBeNull();
  });
});

describe("swipe to reply", () => {
  it("takes a mostly sideways rightward drag, and leaves scrolling to the list", async () => {
    const { swipeClaims } = await import("./message-actions");
    expect(swipeClaims(30, 5)).toBe(true);
    expect(swipeClaims(30, 20)).toBe(false);
    expect(swipeClaims(-30, 0)).toBe(false);
    expect(swipeClaims(8, 0)).toBe(false);
  });
  it("slides with the finger, eases past the end, never goes left", async () => {
    const { swipeOffset, SWIPE_MAX, SWIPE_FIRE } = await import("./message-actions");
    expect(swipeOffset(-20)).toBe(0);
    expect(swipeOffset(40)).toBe(40);
    expect(swipeOffset(SWIPE_MAX + 50)).toBe(SWIPE_MAX + 10);
    expect(SWIPE_FIRE).toBeLessThan(SWIPE_MAX);
  });
});
