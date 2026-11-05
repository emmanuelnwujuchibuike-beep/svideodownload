import { describe, expect, it } from "vitest";

import { MARKETING_UNANSWERED_ALLOWED, marketingAnswerAllows, UNKNOWN_AGE_POLICY } from "@/lib/notifications/campaigns/policy";
import { CAMPAIGNS, type CampaignDef, type FeatureKey } from "@/lib/notifications/campaigns/registry";
import {
  audienceAllows,
  batchStart,
  chatReminderDecision,
  chatReminderWindow,
  daysBetween,
  evaluateCampaign,
  featureSegment,
  inactiveDays,
  inLocalWindow,
  isKnownMinor,
  localDate,
  localHour,
  marketingAgeAllows,
  type ChannelInputs,
  type ChatReminderFacts,
  type MemberSnapshot,
  planChannels,
  suggestFeature,
  underDailyCap,
} from "@/lib/notifications/campaigns/segments";

/*
  The engagement engine's "who is this for" rules. Pure, so every rule is pinned here with a fixed clock — and
  the properties that matter most are checked over EVERY campaign and EVERY input in range, so a campaign added
  later is held to them without anyone writing a new test.
*/

const NOW = new Date("2026-11-03T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString();
const NONE: Record<FeatureKey, boolean> = { downloads: false, ai: false, reels: false, social: false };
const ADULT = { result: "adult", eligibleOn: null };

function member(over: Partial<MemberSnapshot> = {}): MemberSnapshot {
  return {
    userId: "u1",
    createdAt: hoursAgo(24 * 60),
    timezone: "UTC",
    lastActiveDate: "2026-11-03",
    usage: { ...NONE, downloads: true },
    // a confirmed adult by default: D2 leaves everyone else out of marketing (tested on its own below)
    age: ADULT,
    suspended: false,
    deletionRequested: false,
    ...over,
  };
}
const away = (days: number, over: Partial<MemberSnapshot> = {}) => member({ lastActiveDate: localDate(new Date(NOW.getTime() - days * 86_400_000), "UTC"), ...over });
const byKey = (k: string) => (CAMPAIGNS as readonly CampaignDef[]).find((c) => c.key === k)!;
const dueKeys = (s: MemberSnapshot, kind: CampaignDef["kind"]) => (CAMPAIGNS as readonly CampaignDef[]).filter((c) => c.kind === kind && evaluateCampaign(c, s, NOW).due).map((c) => c.key);

describe("time in the member's own zone", () => {
  it("reads the calendar day and hour where they are", () => {
    // 12:00 UTC is 13:00 in Lagos and 04:00 in Los Angeles (PST, after the November change)
    expect(localHour(NOW, "Africa/Lagos")).toBe(13);
    expect(localHour(NOW, "America/Los_Angeles")).toBe(4);
    expect(localDate(new Date("2026-11-03T23:30:00Z"), "Africa/Lagos")).toBe("2026-11-04");
    expect(localDate(new Date("2026-11-03T05:00:00Z"), "America/Los_Angeles")).toBe("2026-11-02");
  });

  it("an unknown or missing zone is UTC, never a throw", () => {
    expect(localHour(NOW, "Mars/Olympus")).toBe(12);
    expect(localDate(NOW, null)).toBe("2026-11-03");
  });

  it("counts whole calendar days, and refuses a date that is not real", () => {
    expect(daysBetween("2026-11-01", "2026-11-03")).toBe(2);
    expect(daysBetween("2026-10-31", "2026-11-01")).toBe(1);
    expect(daysBetween("2026-02-30", "2026-03-01")).toBeNaN();
  });

  it("the sending window is local: 13:00 in Lagos is inside 10–20, 04:00 in Los Angeles is not", () => {
    expect(inLocalWindow(NOW, "Africa/Lagos", 10, 20)).toBe(true);
    expect(inLocalWindow(NOW, "America/Los_Angeles", 10, 20)).toBe(false);
  });

  it("a member with no visit on record has been away since the day they joined", () => {
    expect(inactiveDays(member({ createdAt: hoursAgo(24 * 9), lastActiveDate: null }), NOW)).toBe(9);
  });
});

describe("D2 — marketing reaches confirmed adults only (owner, 2026-11-03)", () => {
  it("reads age_checks as 0261 does: a minor until the day they turn 18", () => {
    expect(isKnownMinor("minor", "2027-01-01", NOW)).toBe(true);
    expect(isKnownMinor("minor", "2026-11-03", NOW)).toBe(false); // turns 18 today
    expect(isKnownMinor("adult", null, NOW)).toBe(false);
    expect(isKnownMinor(undefined, undefined, NOW)).toBe(false);
    // a minor row with a broken date stays a minor (fails closed)
    expect(isKnownMinor("minor", "not-a-date", NOW)).toBe(true);
  });

  // 2026-11-05 (owner, replacing D2): "everyone, no age difference" — no member is left out for their age
  it("every member may receive campaigns — adult, minor, or never answered", () => {
    expect(marketingAgeAllows(ADULT, NOW)).toBe(true);
    expect(marketingAgeAllows(null, NOW)).toBe(true);
    expect(marketingAgeAllows({ result: "minor", eligibleOn: "2028-05-01" }, NOW)).toBe(true);
  });

  it("no marketing campaign skips anyone FOR THEIR AGE", () => {
    const minor = member({ age: { result: "minor", eligibleOn: "2028-05-01" } });
    const unknown = member({ age: null });
    for (const c of (CAMPAIGNS as readonly CampaignDef[]).filter((x) => x.audience === "marketing")) {
      for (const m of [minor, unknown]) {
        const r = evaluateCampaign(c, m, NOW) as { due: boolean; reason?: string };
        expect(r.reason, c.key).not.toBe("minor");
        expect(r.reason, c.key).not.toBe("age_unknown");
      }
    }
  });

  it("the chat reminder is social: the marketing age rule never applies to it", () => {
    for (const age of [null, { result: "minor", eligibleOn: "2028-05-01" }]) expect(audienceAllows(byKey("chat_reminder_48h"), member({ age }), NOW)).toEqual({ ok: true });
  });

  it("suspended and deleting accounts get nothing at all", () => {
    expect(audienceAllows(byKey("chat_reminder_48h"), member({ suspended: true }), NOW)).toEqual({ ok: false, reason: "suspended" });
    expect(audienceAllows(byKey("come_back_2d"), member({ deletionRequested: true }), NOW)).toEqual({ ok: false, reason: "deleting" });
  });
});

describe("A. onboarding", () => {
  it("welcome: the first six hours", () => {
    expect(evaluateCampaign(byKey("onboarding_welcome"), member({ createdAt: hoursAgo(1) }), NOW)).toEqual({ due: true, anchor: "signup" });
    expect(evaluateCampaign(byKey("onboarding_welcome"), member({ createdAt: hoursAgo(7) }), NOW)).toEqual({ due: false, reason: "too_old" });
  });

  it("feature discovery: from 24 to 48 hours", () => {
    expect(evaluateCampaign(byKey("onboarding_discover"), member({ createdAt: hoursAgo(10) }), NOW)).toEqual({ due: false, reason: "too_new" });
    expect(evaluateCampaign(byKey("onboarding_discover"), member({ createdAt: hoursAgo(30) }), NOW).due).toBe(true);
  });

  it("the 48-hour follow-up only for a member who has not been back since the day they joined", () => {
    const created = hoursAgo(50); // 2026-11-01 10:00 UTC
    expect(evaluateCampaign(byKey("onboarding_inactive_48h"), member({ createdAt: created, lastActiveDate: "2026-11-01" }), NOW).due).toBe(true);
    expect(evaluateCampaign(byKey("onboarding_inactive_48h"), member({ createdAt: created, lastActiveDate: null }), NOW).due).toBe(true);
    expect(evaluateCampaign(byKey("onboarding_inactive_48h"), member({ createdAt: created, lastActiveDate: "2026-11-02" }), NOW)).toEqual({ due: false, reason: "active_since_signup" });
  });

  it("at every account age in the first four days, at most one onboarding message is due", () => {
    for (let h = 0; h < 96; h++) expect(dueKeys(member({ createdAt: hoursAgo(h), lastActiveDate: null }), "onboarding").length, `${h}h`).toBeLessThanOrEqual(1);
  });
});

describe("B. feature discovery", () => {
  it("one feature used: the matching campaign, suggesting the next feature", () => {
    expect(evaluateCampaign(byKey("discover_after_downloads"), member(), NOW)).toMatchObject({ due: true, suggest: "ai" });
    expect(featureSegment({ ...NONE, reels: true })).toBe("reels_only");
    expect(suggestFeature({ ...NONE, reels: true })).toBe("downloads");
  });

  it("only for members active in the last day — someone away gets the come-back message instead", () => {
    expect(evaluateCampaign(byKey("discover_after_downloads"), away(3), NOW)).toEqual({ due: false, reason: "not_recently_active" });
  });

  it("not in the first days (onboarding covers them)", () => {
    expect(evaluateCampaign(byKey("discover_after_downloads"), member({ createdAt: hoursAgo(30) }), NOW)).toEqual({ due: false, reason: "too_new" });
  });

  it("for every combination of features used, at most one discovery campaign is due — and none for nothing or everything", () => {
    const keys: FeatureKey[] = ["downloads", "ai", "reels", "social"];
    for (let mask = 0; mask < 16; mask++) {
      const usage = Object.fromEntries(keys.map((k, i) => [k, !!(mask & (1 << i))])) as Record<FeatureKey, boolean>;
      const due = dueKeys(member({ usage, createdAt: hoursAgo(24 * 30) }), "discovery");
      const used = keys.filter((k) => usage[k]).length;
      expect(due.length, `mask ${mask}`).toBe(used === 0 || used === 4 ? 0 : 1);
    }
  });

  it("the same period has the same anchor (no repeat), the next period a new one", () => {
    const c = byKey("discover_after_downloads");
    const a = evaluateCampaign(c, member(), NOW);
    const sameWeek = evaluateCampaign(c, member({ lastActiveDate: "2026-11-04" }), new Date("2026-11-04T12:00:00Z"));
    const later = evaluateCampaign(c, member({ lastActiveDate: "2026-11-30" }), new Date("2026-11-30T12:00:00Z"));
    expect(a.due && sameWeek.due && later.due).toBe(true);
    if (a.due && later.due) expect(later.anchor).not.toBe(a.anchor);
  });
});

describe("C. inactivity — D3: 2, 5, 10, 21, then 30, 60, 90, 120, 150, nothing from 180", () => {
  it("each milestone band gets its own message", () => {
    const expected: [number, string][] = [
      [2, "come_back_2d"],
      [6, "come_back_5d"],
      [10, "come_back_10d"],
      [25, "come_back_21d"],
      [30, "come_back_30d"],
      [59, "come_back_30d"],
      [60, "come_back_60d"],
      [90, "come_back_90d"],
      [120, "come_back_120d"],
      [150, "come_back_150d"],
      [179, "come_back_150d"],
    ];
    for (const [d, key] of expected) expect(dueKeys(away(d), "inactivity"), `${d} days`).toEqual([key]);
  });

  it("nothing at 0–1 days, and nothing from 180 days away", () => {
    for (const d of [0, 1, 180, 181, 250, 400]) expect(dueKeys(away(d), "inactivity"), `${d} days`).toEqual([]);
  });

  it("🔴 for every number of days away, never more than one message — no late lower-tier message after a higher milestone", () => {
    const order = ["come_back_2d", "come_back_5d", "come_back_10d", "come_back_21d", "come_back_30d", "come_back_60d", "come_back_90d", "come_back_120d", "come_back_150d"];
    let highest = -1;
    for (let d = 0; d <= 200; d++) {
      const due = dueKeys(away(d), "inactivity");
      expect(due.length, `${d} days`).toBeLessThanOrEqual(1);
      if (due.length) {
        const rank = order.indexOf(due[0]!);
        expect(rank, `${d} days: ${due[0]} after a higher milestone`).toBeGreaterThanOrEqual(highest);
        highest = rank;
      }
    }
  });

  it("one spell away = one anchor per milestone; coming back and leaving again starts a new spell", () => {
    const spell = localDate(new Date(NOW.getTime() - 61 * 86_400_000), "UTC");
    expect(evaluateCampaign(byKey("come_back_60d"), away(61), NOW)).toEqual({ due: true, anchor: spell });
    const first = evaluateCampaign(byKey("come_back_2d"), away(2), NOW);
    const later = new Date(NOW.getTime() + 20 * 86_400_000);
    const second = evaluateCampaign(byKey("come_back_2d"), member({ lastActiveDate: localDate(new Date(later.getTime() - 2 * 86_400_000), "UTC") }), later);
    expect(first.due && second.due && first.anchor !== second.anchor).toBe(true);
  });

  it("an account younger than three days belongs to onboarding, not inactivity", () => {
    expect(evaluateCampaign(byKey("come_back_2d"), member({ createdAt: hoursAgo(60), lastActiveDate: "2026-11-01" }), NOW)).toEqual({ due: false, reason: "too_new" });
  });
});

describe("channels — both are delivered when both are on (owner, 2026-11-03)", () => {
  const on: ChannelInputs = { categoryChoice: { push: true, email: true }, hasPushDevice: true, pushAllowed: true, hasEmail: true, optionalEmail: true, marketingEmail: true };
  const marketing = byKey("come_back_2d");
  const chat = byKey("chat_reminder_48h");

  it("both switches on, a device and consent: push AND email", () => {
    expect(planChannels(marketing, on)).toEqual({ push: { send: true }, email: { send: true } });
  });

  it("🔴 nothing about push changes the email decision — a push subscription never suppresses email", () => {
    for (const def of [marketing, chat]) {
      const email = planChannels(def, on).email;
      for (const hasPushDevice of [true, false])
        for (const pushAllowed of [true, false])
          for (const push of [true, false]) expect(planChannels(def, { ...on, hasPushDevice, pushAllowed, categoryChoice: { push, email: true } }).email).toEqual(email);
    }
  });

  it("the member's choice: push only, email only, both, neither", () => {
    expect(planChannels(chat, { ...on, categoryChoice: { push: true, email: false } })).toEqual({ push: { send: true }, email: { send: false, reason: "member_choice" } });
    expect(planChannels(chat, { ...on, categoryChoice: { push: false, email: true } })).toEqual({ push: { send: false, reason: "member_choice" }, email: { send: true } });
    expect(planChannels(chat, { ...on, categoryChoice: { push: true, email: true } })).toEqual({ push: { send: true }, email: { send: true } });
    expect(planChannels(chat, { ...on, categoryChoice: { push: false, email: false } })).toEqual({ push: { send: false, reason: "member_choice" }, email: { send: false, reason: "member_choice" } });
  });

  it("D1: never answered follows the owner's policy (allowed), an explicit no always blocks, push is unaffected", () => {
    expect(MARKETING_UNANSWERED_ALLOWED).toBe(true);
    expect(planChannels(marketing, { ...on, marketingEmail: null }).email).toEqual({ send: true });
    const no = planChannels(marketing, { ...on, marketingEmail: false });
    expect(no.email).toEqual({ send: false, reason: "no_marketing_consent" });
    expect(no.push).toEqual({ send: true });
    // the explicit no wins whatever the policy says
    expect(marketingAnswerAllows(false, true)).toBe(false);
    expect(marketingAnswerAllows(true, false)).toBe(true);
  });

  it("D1 stays configurable: with the policy off, never answered sends nothing (explicit opt-in)", () => {
    expect(planChannels(marketing, { ...on, marketingEmail: null, unansweredAllowed: false }).email).toEqual({ send: false, reason: "no_marketing_consent" });
  });

  it("a chat reminder is social: an explicit marketing NO does not touch it, but the optional-email switch does", () => {
    expect(planChannels(chat, { ...on, marketingEmail: false }).email).toEqual({ send: true });
    expect(planChannels(chat, { ...on, optionalEmail: false }).email).toEqual({ send: false, reason: "optional_email_off" });
  });

  it("no device, push off, no address", () => {
    expect(planChannels(marketing, { ...on, hasPushDevice: false }).push).toEqual({ send: false, reason: "no_device" });
    expect(planChannels(marketing, { ...on, pushAllowed: false }).push).toEqual({ send: false, reason: "push_off" });
    expect(planChannels(marketing, { ...on, hasEmail: false }).email).toEqual({ send: false, reason: "no_email" });
  });

  it("the daily marketing cap is one campaign", () => {
    expect(underDailyCap(0)).toBe(true);
    expect(underDailyCap(1)).toBe(false);
  });
});

describe("E. the 48-hour chat reminder", () => {
  const t = { afterHours: 48, windowHours: 24 };
  const facts = (over: Partial<ChatReminderFacts> = {}): ChatReminderFacts => ({
    conversationId: "c1",
    conversationType: "direct",
    recipientId: "me",
    unreadSince: hoursAgo(49),
    messageExists: true,
    recipientReplied: false,
    mentionedInUnread: false,
    muted: false,
    archived: false,
    hidden: false,
    blocked: false,
    messageRequest: false,
    left: false,
    ...over,
  });

  it("before 48 hours: nothing. At 48 hours and after: due, anchored on the batch's first unread message", () => {
    expect(chatReminderDecision(t, facts({ unreadSince: hoursAgo(47.9) }), NOW)).toEqual({ due: false, reason: "not_yet" });
    expect(chatReminderDecision(t, facts({ unreadSince: hoursAgo(48) }), NOW)).toEqual({ due: true, ref: "c1", anchor: hoursAgo(48) });
    expect(chatReminderDecision(t, facts(), NOW)).toEqual({ due: true, ref: "c1", anchor: hoursAgo(49) });
    expect(chatReminderDecision(t, facts({ unreadSince: hoursAgo(72) }), NOW)).toEqual({ due: false, reason: "too_late" });
  });

  it("cancelled by reading or replying — decided from facts read at delivery, nothing written when they read", () => {
    expect(chatReminderDecision(t, facts({ unreadSince: null }), NOW)).toEqual({ due: false, reason: "read" });
    expect(chatReminderDecision(t, facts({ recipientReplied: true }), NOW)).toEqual({ due: false, reason: "answered" });
  });

  it("the batch begins after the recipient's own last message: a reply ends the batch, later messages start a new one", () => {
    const unread = [hoursAgo(60), hoursAgo(55), hoursAgo(10)];
    expect(batchStart(unread, null)).toBe(hoursAgo(60));
    expect(batchStart(unread, hoursAgo(58))).toBe(hoursAgo(55));
    expect(batchStart(unread, hoursAgo(5))).toBeNull();
    expect(batchStart([], null)).toBeNull();
  });

  it("a group chat only when the unread message mentions them (owner, 2026-11-03)", () => {
    expect(chatReminderDecision(t, facts({ conversationType: "group" }), NOW)).toEqual({ due: false, reason: "group_without_mention" });
    expect(chatReminderDecision(t, facts({ conversationType: "group", mentionedInUnread: true }), NOW).due).toBe(true);
  });

  it("never for a muted, archived (D5), hidden or blocked chat, a message request, a chat they left, or a deleted message", () => {
    for (const [k, reason] of [["muted", "muted"], ["archived", "archived"], ["hidden", "hidden"], ["blocked", "blocked"], ["messageRequest", "message_request"], ["left", "left"]] as const) {
      expect(chatReminderDecision(t, facts({ [k]: true }), NOW), k).toEqual({ due: false, reason });
    }
    expect(chatReminderDecision(t, facts({ messageExists: false }), NOW)).toEqual({ due: false, reason: "message_gone" });
  });

  it("every hour inside the 24-hour window gives the SAME anchor — a skipped or repeated run cannot send twice", () => {
    const anchors = new Set<string>();
    for (let h = 0; h < 24; h++) {
      const r = chatReminderDecision(t, facts({ unreadSince: hoursAgo(48) }), new Date(NOW.getTime() + h * 3_600_000));
      if (r.due) anchors.add(r.anchor);
    }
    expect(anchors.size).toBe(1);
  });

  it("the window the runner reads: 72 to 48 hours ago", () => {
    expect(chatReminderWindow(t, NOW)).toEqual({ from: hoursAgo(72), until: hoursAgo(48) });
  });
});

describe("Everyone (owner, 2026-11-05: all old users receive it once activated)", () => {
  it("every member is due once — new, old, active, away, any age — with one constant anchor", () => {
    const def = { audience: "marketing" as const, trigger: { type: "everyone" as const } };
    for (const m of [member({}), member({ age: null }), member({ age: { result: "minor", eligibleOn: "2028-05-01" } })]) {
      expect(evaluateCampaign(def, m, NOW)).toEqual({ due: true, anchor: "all" });
    }
  });
  it("suspended and deleting accounts still get nothing", () => {
    const def = { audience: "marketing" as const, trigger: { type: "everyone" as const } };
    expect(evaluateCampaign(def, member({ suspended: true }), NOW)).toEqual({ due: false, reason: "suspended" });
  });
});
