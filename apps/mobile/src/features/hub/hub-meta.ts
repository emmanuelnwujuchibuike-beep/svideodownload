/**
 * Your profile hub in the app — the website's Insights and Only-you lists (lib/profile/hub.ts), owner 2026-12-19:
 * "the profile page and settings doesn't have reputation rank and list of ranks, and how to rank up like the website
 * and other profiles features, time capsule and the rest". Each key opens app/hub/[key].tsx, which reads
 * GET /api/v1/app/profile/hub/[key].
 */
import type { ProfileHubKey } from "@frenzsave/sdk";

import type { IconName } from "@/components/ui";

export interface HubItem {
  key: ProfileHubKey;
  title: string;
  blurb: string;
  icon: IconName;
}

export const HUB_ITEMS: readonly HubItem[] = [
  { key: "reputation", title: "Reputation", blurb: "Rank, trust and how to rank up", icon: "trophy-outline" },
  { key: "achievements", title: "Achievements", blurb: "What you've earned", icon: "ribbon-outline" },
  { key: "health", title: "Profile health", blurb: "What to improve", icon: "pulse-outline" },
  { key: "analytics", title: "Analytics", blurb: "Views, likes and reach", icon: "stats-chart-outline" },
  { key: "activity", title: "Recent activity", blurb: "What's been happening", icon: "notifications-outline" },
  { key: "journey", title: "Life journey", blurb: "Your milestones", icon: "flag-outline" },
  { key: "friends", title: "Top friends", blurb: "Your closest circle", icon: "people-outline" },
  { key: "capsules", title: "Time capsules", blurb: "Notes to the future", icon: "hourglass-outline" },
  { key: "journal", title: "Private journal", blurb: "Only you can read it", icon: "book-outline" },
];

export const HUB_GROUPS: readonly { title: string; sub: string; keys: readonly ProfileHubKey[] }[] = [
  { title: "Insights", sub: "How your profile is growing", keys: ["reputation", "achievements", "health", "analytics", "activity"] },
  { title: "Your story", sub: "What visitors see about you", keys: ["journey", "friends"] },
  { title: "Only you", sub: "Private — never shown to visitors", keys: ["capsules", "journal"] },
];

export function hubItem(key: string): HubItem | null {
  return HUB_ITEMS.find((i) => i.key === key) ?? null;
}

/** When a capsule opens, from a choice of distances (the server requires at least an hour). */
export const CAPSULE_WHEN = [
  { value: "1w", label: "In a week", days: 7 },
  { value: "1m", label: "In a month", days: 30 },
  { value: "6m", label: "In 6 months", days: 182 },
  { value: "1y", label: "In a year", days: 365 },
  { value: "5y", label: "In 5 years", days: 1826 },
] as const;
export type CapsuleWhen = (typeof CAPSULE_WHEN)[number]["value"];

/** The unlock time for a choice, at midnight local time on that day (like the website's date picker). */
export function capsuleUnlockAt(when: CapsuleWhen, now: Date = new Date()): string {
  const days = CAPSULE_WHEN.find((w) => w.value === when)!.days;
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return d.toISOString();
}

/** "in 47 days" / "tomorrow" / "today" for a locked capsule. */
export function opensIn(iso: string, now: number = Date.now()): string {
  const days = Math.ceil((Date.parse(iso) - now) / 86_400_000);
  if (!Number.isFinite(days) || days <= 0) return "today";
  if (days === 1) return "tomorrow";
  if (days < 60) return `in ${days} days`;
  const months = Math.round(days / 30.4);
  return months < 24 ? `in ${months} months` : `in ${Math.round(days / 365)} years`;
}
