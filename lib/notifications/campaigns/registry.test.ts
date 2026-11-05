import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { MEMBER_EMAIL_KINDS } = await import("@/lib/email/consent");
const { CAMPAIGN_KEY_RE, CAMPAIGNS, campaignByKey } = await import("@/lib/notifications/campaigns/registry");
const { ENGAGEMENT_CATEGORIES } = await import("@/lib/notifications/campaigns/prefs");
const { defaultPriorityFor } = await import("@/lib/notifications/priority");
const { NOTIFICATIONS } = await import("@/lib/platform/notifications-registry");
type CampaignDef = import("@/lib/notifications/campaigns/registry").CampaignDef;

/*
  The campaign registry is a single source of truth, so it gets the registry treatment: every entry points at
  things that EXIST (a notification type the database accepts, an email kind consent.ts classifies, a page the
  link opens) — and the checker is shown to fail on a bad fixture, so a green run means something.
*/

const MIGRATION = readFileSync("supabase/migrations/0322_engagement_campaigns.sql", "utf8");
const allowedTypes = new Set([...(/notifications_type_chk check \(\s*type in \(([\s\S]*?)\)\s*\);/.exec(MIGRATION)?.[1] ?? "").matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]!));
const registryTypes = new Set(NOTIFICATIONS.map((n) => n.id as string));

/** An in-app path that a page file actually serves (the route groups this app uses). */
function pageExists(path: string): boolean {
  const clean = path.split(/[?#]/)[0]!.replace(/\/$/, "");
  return ["app", join("app", "(app)"), join("app", "(marketing)")].some((root) => existsSync(join(process.cwd(), root, clean, "page.tsx")));
}

const EMOJI = /\p{Extended_Pictographic}/u;

function campaignProblems(defs: readonly CampaignDef[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const c of defs) {
    const at = c.key;
    if (!CAMPAIGN_KEY_RE.test(c.key)) out.push(`${at}: key does not fit 0322's check`);
    if (seen.has(c.key)) out.push(`${at}: duplicate key`);
    seen.add(c.key);
    if (!registryTypes.has(c.notificationType)) out.push(`${at}: type ${c.notificationType} is not in the notification registry`);
    if (!allowedTypes.has(c.notificationType)) out.push(`${at}: type ${c.notificationType} is not in 0322's type check`);
    const emailClass = (MEMBER_EMAIL_KINDS as Record<string, string>)[c.emailKind];
    if (!emailClass) out.push(`${at}: email kind ${c.emailKind} is not classified in consent.ts`);
    if (c.audience === "marketing" && emailClass !== "marketing") out.push(`${at}: a marketing campaign must send a marketing email kind (got ${emailClass})`);
    if (c.audience === "social" && emailClass !== "optional") out.push(`${at}: a social campaign sends an optional email kind (got ${emailClass})`);
    if (!(ENGAGEMENT_CATEGORIES as readonly string[]).includes(c.category)) out.push(`${at}: unknown engagement category ${c.category}`);
    if ((c.kind === "chat_reminder") !== (c.trigger.type === "chat_unread")) out.push(`${at}: only the chat reminder kind uses the chat trigger`);
    if (c.kind === "chat_reminder" && c.audience !== "social") out.push(`${at}: chat reminders are social, not marketing`);
    if (defaultPriorityFor(c.notificationType) !== c.priority) out.push(`${at}: priority ${c.priority} disagrees with priority.ts (${defaultPriorityFor(c.notificationType)})`);
    if (c.audience === "marketing" && c.priority !== "low") out.push(`${at}: marketing pushes are low priority`);
    if (!c.channels.length) out.push(`${at}: no channel`);
    const { push, email } = c.copy;
    if (push.title.length > 60 || push.body.length > 120) out.push(`${at}: push copy too long`);
    if (email.subject.length > 70 || email.intro.length > 200) out.push(`${at}: email copy too long`);
    for (const text of [push.title, push.body, email.subject, email.heading, email.intro, email.ctaLabel]) if (EMOJI.test(text)) out.push(`${at}: emoji in copy`);
    for (const p of [push.url, email.ctaPath]) {
      if (!p.startsWith("/") || p.startsWith("//")) out.push(`${at}: ${p} is not an in-app path`);
      else if (!pageExists(p)) out.push(`${at}: ${p} has no page`);
    }
    if (!email.illustration) out.push(`${at}: no illustration key`);
  }
  return out;
}

describe("the campaign registry", () => {
  it("every campaign points at things that exist and agree", () => {
    const problems = campaignProblems(CAMPAIGNS);
    expect(problems, problems.join("\n")).toEqual([]);
  });

  it("teeth: a bad fixture is caught on every rule", () => {
    const good = CAMPAIGNS[0] as CampaignDef;
    const bad: CampaignDef[] = [
      { ...good, key: "Bad Key" },
      { ...good, key: "dup_one" },
      { ...good, key: "dup_one" },
      { ...good, key: "bad_type", notificationType: "made_up_type" as never },
      { ...good, key: "bad_email", emailKind: "new_message" },
      { ...good, key: "bad_link", copy: { ...good.copy, push: { ...good.copy.push, url: "/no-such-page-anywhere" } } },
      { ...good, key: "bad_offsite", copy: { ...good.copy, email: { ...good.copy.email, ctaPath: "//evil.example" } } },
      { ...good, key: "bad_emoji", copy: { ...good.copy, push: { ...good.copy.push, title: "Hi \u{1F525}" } } },
      { ...good, key: "bad_chat", kind: "chat_reminder" },
    ];
    const problems = campaignProblems(bad).join("\n");
    for (const expected of ["Bad Key: key", "duplicate key", "bad_type: type made_up_type is not in the notification registry", "bad_type: type made_up_type is not in 0322", "bad_email: a marketing campaign", "has no page", "//evil.example is not an in-app path", "emoji", "only the chat reminder kind"]) {
      expect(problems).toContain(expected);
    }
  });

  it("covers the brief: onboarding at 0, 24 and 48 hours", () => {
    const starts = CAMPAIGNS.flatMap((c) => (c.trigger.type === "signup_age" ? [c.trigger.fromHours] : []));
    expect([...starts].sort((a, b) => a - b)).toEqual([0, 24, 48]);
  });

  it("covers the brief: download-only, AI-only, Reels-only, social-only and the not-yet-explored, each once", () => {
    const segments = CAMPAIGNS.flatMap((c) => (c.trigger.type === "feature_segment" ? [c.trigger.segment] : []));
    expect([...segments].sort()).toEqual(["ai_only", "download_only", "reels_only", "social_only", "unexplored"]);
  });

  it("covers the brief and D3: inactivity at 2, 5, 10, 21, 30, 60, 90, 120 and 150 days, each band ending where the next begins, nothing from 180", () => {
    const bands = (CAMPAIGNS as readonly CampaignDef[]).flatMap((c) => (c.trigger.type === "inactive_days" ? [c.trigger] : [])).sort((a, b) => a.days - b.days);
    expect(bands.map((b) => b.days)).toEqual([2, 5, 10, 21, 30, 60, 90, 120, 150]);
    for (let i = 0; i + 1 < bands.length; i++) expect(bands[i]!.untilDays, `band ${bands[i]!.days}`).toBe(bands[i + 1]!.days);
    expect(bands.at(-1)!.untilDays).toBe(180);
  });

  it("covers the brief: one 48-hour chat reminder, social, on both channels", () => {
    const chat = CAMPAIGNS.filter((c) => c.kind === "chat_reminder");
    expect(chat).toHaveLength(1);
    expect(chat[0]).toMatchObject({ audience: "social", trigger: { type: "chat_unread", afterHours: 48 }, channels: ["push", "email"] });
  });

  it("finds a campaign by key, and nothing for an unknown one", () => {
    expect(campaignByKey("come_back_2d")?.kind).toBe("inactivity");
    expect(campaignByKey("nope")).toBeNull();
  });
});
