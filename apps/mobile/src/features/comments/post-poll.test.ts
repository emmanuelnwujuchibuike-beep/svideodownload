import type { PostPoll } from "@frenzsave/sdk";
import { describe, expect, it } from "vitest";

import { pollPercents, withPostVote } from "./post-poll";

const poll = (counts: number[], vote: string | null = null): PostPoll => ({
  id: "p", postId: "x", question: "Best?", allowMultiple: false, closesAt: null, closed: false, isOwner: false,
  totalVotes: counts.reduce((a, b) => a + b, 0),
  options: counts.map((n, i) => ({ id: `o${i}`, label: `O${i}`, votesCount: n, publicVoters: [] })),
  viewerVote: vote ? { optionId: vote, isPublic: false } : null,
});

describe("pollPercents", () => {
  it("adds up to 100", () => {
    const p = pollPercents(poll([1, 1, 1]));
    expect(p.reduce((a, b) => a + b, 0)).toBe(100);
    expect(pollPercents(poll([3, 1]))).toEqual([75, 25]);
  });
  it("is all 0 with no votes", () => {
    expect(pollPercents(poll([0, 0]))).toEqual([0, 0]);
  });
});

describe("withPostVote", () => {
  it("a first vote adds one", () => {
    const p = withPostVote(poll([2, 0]), "o1", false);
    expect(p.options.map((o) => o.votesCount)).toEqual([2, 1]);
    expect(p.totalVotes).toBe(3);
  });
  it("a second vote moves it, the total stays", () => {
    const p = withPostVote(poll([2, 1], "o1"), "o0", true);
    expect(p.options.map((o) => o.votesCount)).toEqual([3, 0]);
    expect(p.totalVotes).toBe(3);
    expect(p.viewerVote).toEqual({ optionId: "o0", isPublic: true });
  });
  it("re-voting the same option only changes public", () => {
    const p = withPostVote(poll([2, 1], "o1"), "o1", true);
    expect(p.options.map((o) => o.votesCount)).toEqual([2, 1]);
    expect(p.viewerVote?.isPublic).toBe(true);
  });
});
