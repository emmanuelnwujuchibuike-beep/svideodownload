/**
 * The visitor profile (owner 2026-12-19): compact action buttons, the cover fading into the page like your own,
 * the reputation rank on both profiles, and Message opening a message request instead of an error.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { relationChips, reputationLine } from "./visitor-profile";

const app = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");
const web = (p: string) => readFileSync(resolve(__dirname, "../../../../..", p), "utf8");

/** What's wrong with a visitor screen's source, by the owner's asks. */
function visitorProblems(src: string): string[] {
  const out: string[] = [];
  const buttons = src.match(/<Button\b[^>]*label=\{?["'](?:Message|Gift|Share)["'][^>]*>/g) ?? [];
  if (buttons.length < 3 || buttons.some((b) => !/size="sm"/.test(b))) out.push("action buttons aren't compact");
  const cover = src.slice(src.indexOf("p.bannerUrl ? ("), src.indexOf(") : (", src.indexOf("p.bannerUrl ? (")));
  if (!/LinearGradient[^>]*colors=\{\[theme\.colors\.transparent, theme\.colors\.background\]\}/.test(cover)) out.push("cover picture doesn't fade");
  if (!/<ReputationPill reputation=\{p\.reputation\}/.test(src)) out.push("no reputation");
  return out;
}

describe("visitor profile", () => {
  it("has compact buttons, a fading cover picture and the reputation rank", () => {
    expect(visitorProblems(app("app/u/[handle].tsx"))).toEqual([]);
  });

  it("catches a screen that regressed (teeth)", () => {
    const bad = `{p.bannerUrl ? (<Image />) : (<View />)}<Button label="Message" flex /><Button label="Gift" /><Button label="Share" />`;
    expect(visitorProblems(bad)).toEqual(["action buttons aren't compact", "cover picture doesn't fade", "no reputation"]);
  });

  it("shows your own rank on your profile, with how far the next one is", () => {
    expect(app("app/(tabs)/profile.tsx")).toMatch(/<ReputationPill reputation=\{p\.reputation\} own \/>/);
    expect(reputationLine({ score: 1234, nextRank: { name: "Pioneer" }, toNext: 416 }, true)).toBe(
      "Reputation score 1,234, earned from account age, posts, engagement, friends and verification. 416 points to Pioneer.",
    );
    expect(reputationLine({ score: 9000, nextRank: null, toNext: 0 }, true)).toMatch(/top rank\.$/);
    expect(reputationLine({ score: 50 }, false)).not.toMatch(/points to/);
  });

  it("gets reputation from the server's own formula, hidden when the member turns it off", () => {
    const helper = web("lib/social/app-reputation.ts");
    expect(helper).toMatch(/computeReputation\(/);
    expect(helper).toMatch(/if \(privacy && !privacy\.show_reputation\) return null;/);
    expect(web("app/api/v1/app/people/[handle]/route.ts")).toMatch(/appReputation\(/);
    expect(web("app/api/v1/app/profile/route.ts")).toMatch(/appReputation\(\{[^}]*isOwner: true/);
  });

  it("still names the relationship like the website", () => {
    expect(relationChips({ friendship: "none", followsYou: true, isFollowing: false, mutualFriends: 2 })).toEqual(["Follows you", "2 mutual friends"]);
  });
});

describe("messaging someone who isn't a friend", () => {
  it("opens a message request instead of refusing, on the app's route and the website's", () => {
    expect(web("app/api/conversations/direct/route.ts")).toMatch(/getOrCreateConversation\(user\.id, parsed\.data\.recipientId, \{ allowRequest: true \}\)/);
    expect(web("app/(app)/messages/new/[id]/page.tsx")).toMatch(/getOrCreateConversation\(user\.id, recipientId, \{ allowRequest: true \}\)/);
  });

  it("files incoming requests under Requests in the app, not All", () => {
    const inbox = app("app/(tabs)/messages.tsx");
    expect(inbox).toMatch(/else if \(filter === "requests"\) base = chatRequests;/);
    expect(inbox).toMatch(/all: settled\.length/);
    expect(web("lib/social/messages.ts")).toMatch(/requestIds\.has\(c\.id\) \? \{ isRequest: true \}/);
  });
});
