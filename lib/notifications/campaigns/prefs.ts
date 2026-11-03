/**
 * The member's channel choice per engagement category (0322, notification_settings.engagement_prefs).
 *
 * Owner, 2026-11-03: "Users can independently choose email only, push only, both or neither for optional
 * notification categories" — and "Email and push must both be delivered when both channels are enabled. Do
 * not suppress email merely because a push subscription exists." So the two switches are independent here,
 * and nothing in this module (or in segments.ts, which reads it) lets one channel turn the other off.
 *
 * Stored as one small JSON object on the member's existing settings row — no table, no row per category:
 *   {"come_back": {"push": true, "email": false}}
 * A missing category, a missing key or anything that is not a boolean reads as ON — the column is new and
 * every member's object starts empty. Unknown categories are dropped on write, never stored.
 *
 * Pure: no database, so every rule is pinned by prefs.test.ts.
 */

export const ENGAGEMENT_CATEGORIES = ["onboarding", "feature_tips", "come_back", "chat_reminders"] as const;
export type EngagementCategory = (typeof ENGAGEMENT_CATEGORIES)[number];

export interface CategoryChannels {
  push: boolean;
  email: boolean;
}
export type EngagementPrefs = Record<EngagementCategory, CategoryChannels>;
export type ChannelChoice = "both" | "push" | "email" | "none";

const isCategory = (k: string): k is EngagementCategory => (ENGAGEMENT_CATEGORIES as readonly string[]).includes(k);
const asObject = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Whatever is stored (or nothing) → every category's two switches, defaulting ON. */
export function parseEngagementPrefs(raw: unknown): EngagementPrefs {
  const stored = asObject(raw);
  const out = {} as EngagementPrefs;
  for (const c of ENGAGEMENT_CATEGORIES) {
    const v = asObject(stored[c]);
    out[c] = { push: v.push !== false, email: v.email !== false };
  }
  return out;
}

export function choiceOf(c: CategoryChannels): ChannelChoice {
  if (c.push && c.email) return "both";
  if (c.push) return "push";
  if (c.email) return "email";
  return "none";
}

export function channelsOf(choice: ChannelChoice): CategoryChannels {
  return { push: choice === "both" || choice === "push", email: choice === "both" || choice === "email" };
}

/**
 * The object to store after the member picks `choice` for `category`: the current choices kept, this one
 * replaced, anything unknown dropped. The caller writes it whole (the settings row is the member's own).
 */
export function withChoice(raw: unknown, category: EngagementCategory, choice: ChannelChoice): Record<EngagementCategory, CategoryChannels> {
  if (!isCategory(category)) throw new Error(`unknown engagement category: ${String(category)}`);
  return { ...parseEngagementPrefs(raw), [category]: channelsOf(choice) };
}
