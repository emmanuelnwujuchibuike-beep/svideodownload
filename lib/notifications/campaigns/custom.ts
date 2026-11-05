import { z } from "zod";

import type { CampaignChannel, CampaignDef, CampaignTrigger } from "@/lib/notifications/campaigns/registry";
import { CAMPAIGN_KEY_RE } from "@/lib/notifications/campaigns/registry";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  ADMIN-CREATED CAMPAIGNS — the model (Smart Notification Engine, Phase 4)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * An administrator creates a campaign without touching code. It is stored as ONE `notification_campaigns` row (0322):
 * the row's `content` holds what the admin wrote, its `channels`, `status` and local window are the row's own columns.
 * No new table, no new column, no new notification type: every campaign maps onto the types, consent classes and
 * engagement categories that already exist (TYPE_META), and onto the existing trigger shapes the segment evaluators
 * already decide (AUDIENCE_META) — so the same rules (D1, D2, D3, the daily cap) govern a campaign whoever wrote it.
 *
 * Pure: no database. Validated here, so the API route, the store and the tests share one definition.
 */

export const CAMPAIGN_TYPES = ["welcome", "getting_started", "feature_discovery", "feature_tips", "come_back", "product_update"] as const;
export type CampaignType = (typeof CAMPAIGN_TYPES)[number];

/** The existing notification type, email kind (all MARKETING), engagement category and kind each campaign type uses. */
export const TYPE_META: Record<CampaignType, { label: string; kind: CampaignDef["kind"]; notificationType: CampaignDef["notificationType"]; emailKind: CampaignDef["emailKind"]; category: CampaignDef["category"]; template: string }> = {
  welcome: { label: "Welcome", kind: "onboarding", notificationType: "welcome", emailKind: "welcome", category: "onboarding", template: "onboarding_welcome" },
  getting_started: { label: "Getting started", kind: "onboarding", notificationType: "feature_tip", emailKind: "feature_tip", category: "onboarding", template: "onboarding_discover" },
  feature_discovery: { label: "Feature discovery", kind: "discovery", notificationType: "feature_tip", emailKind: "feature_tip", category: "feature_tips", template: "discover_unexplored" },
  feature_tips: { label: "Feature tips", kind: "discovery", notificationType: "feature_tip", emailKind: "feature_tip", category: "feature_tips", template: "discover_after_downloads" },
  come_back: { label: "Come back / inactivity", kind: "inactivity", notificationType: "come_back", emailKind: "come_back", category: "come_back", template: "come_back_2d" },
  product_update: { label: "Other product updates", kind: "discovery", notificationType: "feature_tip", emailKind: "feature_tip", category: "feature_tips", template: "onboarding_discover" },
};

/** D3, exactly: each band ends where the next begins, and nothing is sent from 180 days. */
const BANDS: [number, number][] = [
  [2, 5],
  [5, 10],
  [10, 21],
  [21, 30],
  [30, 60],
  [60, 90],
  [90, 120],
  [120, 150],
  [150, 180],
];

const INACTIVE = ["inactive_2d", "inactive_5d", "inactive_10d", "inactive_21d", "inactive_30d", "inactive_60d", "inactive_90d", "inactive_120d", "inactive_150d"] as const;
export const AUDIENCES = ["everyone", "new_members", "not_explored", "not_recent", ...INACTIVE] as const;
export type Audience = (typeof AUDIENCES)[number];

export const AUDIENCE_META: Record<Audience, { label: string; trigger: CampaignTrigger }> = {
  // owner, 2026-11-05: "all old users should receive the push and email once activated" — once each
  everyone: { label: "Everyone — every member, once each", trigger: { type: "everyone" } },
  new_members: { label: "Newly registered members (first 3 days)", trigger: { type: "signup_age", fromHours: 0, toHours: 72 } },
  not_explored: { label: "Signed-in members who have not explored every feature", trigger: { type: "feature_segment", segment: "any", minAccountAgeDays: 3, maxInactiveDays: 1, cooldownDays: 14 } },
  not_recent: { label: "Members who have not used Frenz recently (2–179 days)", trigger: { type: "inactive_days", days: 2, untilDays: 180, minAccountAgeHours: 72 } },
  ...(Object.fromEntries(
    BANDS.map(([days, untilDays], i) => [INACTIVE[i]!, { label: `Inactive ${days}–${untilDays - 1} days`, trigger: { type: "inactive_days", days, untilDays, minAccountAgeHours: 72 } }]),
  ) as Record<(typeof INACTIVE)[number], { label: string; trigger: CampaignTrigger }>),
};

/** An in-app path only — never another site, never the API, never a protocol-relative URL. */
const IN_APP = /^\/(?!\/)(?!api\/)[A-Za-z0-9\-._~/?#=&%+:@!$'()*,;[\]]{0,200}$/;
const text = (min: number, max: number) => z.string().trim().min(min).max(max);

export const CampaignInput = z
  .object({
    name: text(3, 80),
    description: z.string().trim().max(500).default(""),
    type: z.enum(CAMPAIGN_TYPES),
    audience: z.enum(AUDIENCES),
    channels: z.array(z.enum(["push", "email"])).min(1).max(2).transform((c) => [...new Set(c)] as CampaignChannel[]),
    email: z.object({
      subject: text(3, 78),
      heading: text(3, 90),
      body: text(10, 600),
      ctaLabel: text(2, 30),
      ctaPath: z.string().trim().regex(IN_APP, "An in-app path such as /ai"),
      image: z.object({ src: z.string().trim().url().max(500).startsWith("https://"), alt: text(2, 120) }).nullable().default(null),
    }),
    push: z.object({ title: text(2, 60), body: text(2, 140), url: z.string().trim().regex(IN_APP, "An in-app path such as /home") }),
    startsAt: z.string().datetime({ offset: true }),
    endsAt: z.string().datetime({ offset: true }).nullable().default(null),
    localWindow: z
      .object({ start: z.number().int().min(0).max(23), end: z.number().int().min(1).max(24) })
      .refine((w) => w.start < w.end, "The window must end after it starts")
      .default({ start: 10, end: 20 }),
  })
  .strict()
  .refine((c) => !c.endsAt || Date.parse(c.endsAt) > Date.parse(c.startsAt), { message: "The end must be after the start", path: ["endsAt"] });
export type CampaignInput = z.infer<typeof CampaignInput>;

/** What `notification_campaigns.content` holds for an admin-created campaign. */
export interface CustomContent extends Omit<CampaignInput, "channels" | "localWindow"> {
  v: 1;
  custom: true;
}

export type StoredStatus = "draft" | "active" | "paused" | "archived";
export type DisplayStatus = "draft" | "scheduled" | "active" | "paused" | "completed" | "archived";

export interface CampaignRow {
  key: string;
  status: StoredStatus;
  channels: string[] | null;
  content: unknown;
  segment: unknown;
  local_window_start: number | null;
  local_window_end: number | null;
  activated_at: string | null;
  created_at: string;
  updated_at: string;
}

export function isCustom(content: unknown): content is CustomContent {
  return !!content && typeof content === "object" && (content as { custom?: unknown }).custom === true;
}

/**
 * Scheduled and Completed are DERIVED from the stored status and the dates — never stored, so they can never disagree
 * with the dates: an active campaign before its start is Scheduled; an active or paused one past its end is Completed.
 */
export function displayStatus(row: Pick<CampaignRow, "status" | "content">, now: Date = new Date()): DisplayStatus {
  if (row.status === "archived" || row.status === "draft") return row.status;
  const c = isCustom(row.content) ? row.content : null;
  if (c?.endsAt && Date.parse(c.endsAt) <= now.getTime()) return "completed";
  if (row.status === "active" && c && Date.parse(c.startsAt) > now.getTime()) return "scheduled";
  return row.status;
}

/** Is this row allowed to send at `now`? Only an active campaign, inside its dates. */
export function sendsNow(row: Pick<CampaignRow, "status" | "content">, now: Date): boolean {
  return displayStatus(row, now) === "active";
}

/** An admin-created campaign as the engine's CampaignDef — the same shape the code-declared ones have. */
export function toCampaignDef(row: Pick<CampaignRow, "key" | "channels" | "content">): CampaignDef | null {
  if (!isCustom(row.content) || !CAMPAIGN_KEY_RE.test(row.key)) return null;
  const c = row.content;
  const t = TYPE_META[c.type];
  const a = AUDIENCE_META[c.audience];
  if (!t || !a) return null;
  const channels = (row.channels ?? []).filter((x): x is CampaignChannel => x === "push" || x === "email");
  if (!channels.length) return null;
  return {
    key: row.key,
    kind: t.kind,
    audience: "marketing",
    category: t.category,
    notificationType: t.notificationType,
    emailKind: t.emailKind,
    priority: "low",
    channels,
    trigger: a.trigger,
    localWindow: true,
    copy: {
      push: { title: c.push.title, body: c.push.body, url: c.push.url },
      email: { subject: c.email.subject, heading: c.email.heading, intro: c.email.body, ctaLabel: c.email.ctaLabel, ctaPath: c.email.ctaPath, illustration: c.email.image ? "custom" : "" },
    },
  };
}

/** A key for a new campaign: readable, unique enough, and inside 0322's key check. */
export function newCampaignKey(name: string, rand: () => number = Math.random): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 30) || "campaign";
  const tail = Math.floor(rand() * 36 ** 6).toString(36).padStart(6, "0");
  const key = `c_${slug}_${tail}`;
  return CAMPAIGN_KEY_RE.test(key) ? key : `c_campaign_${tail}`;
}

/** What may happen from each status. Editing is for drafts only; activation needs the admin's explicit confirmation. */
export const TRANSITIONS: Record<"activate" | "pause" | "resume" | "archive", StoredStatus[]> = {
  activate: ["draft"],
  pause: ["active"],
  resume: ["paused"],
  archive: ["draft", "active", "paused"],
};
export const TARGET: Record<keyof typeof TRANSITIONS, StoredStatus> = { activate: "active", pause: "paused", resume: "active", archive: "archived" };

/** The rules an admin must see before activating (shown in the dashboard and returned by the API). */
export const ACTIVATION_RULES = {
  consent:
    "Marketing email follows owner decision D1: a member who never answered receives product-update email until they turn it off; an explicit 'off' always blocks it, and so do the global optional-email switch and the unsubscribe link.",
  legal: "⚠️ D1 is an opt-out default, NOT explicit opt-in. It requires LEGAL REVIEW before any marketing campaign is activated.",
  age: "D2: only members whose age check confirms they are adults receive marketing. Unknown age and known minors are excluded.",
  cap: "One engagement nudge per member per local day: streak reminders always come first; a campaign never goes on a day a streak push went or is due, or another campaign already went.",
  window: "Sent only inside the member's own local window (10:00–20:00 by default). Quiet hours and Do Not Disturb still hold pushes.",
  channels: "Push and email are decided and recorded separately, from the member's own choices; a push never stands in for an email.",
} as const;
