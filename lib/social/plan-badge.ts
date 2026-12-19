/**
 * Who sees a member's Pro / Business badge (0366, owner 2026-12-19: "how users set up who can see their plan badge,
 * ON by default"). Pure: the website's profile, the app's profile route and both settings screens read this rule.
 */
export const PLAN_BADGE_AUDIENCES = ["everyone", "followers", "friends", "nobody"] as const;
export type PlanBadgeAudience = (typeof PLAN_BADGE_AUDIENCES)[number];

/** A stored value (or the older on/off switch) → the audience. Unknown → everyone, the default. */
export function planBadgeAudience(row: { plan_badge_visibility?: unknown; show_plan_badge?: unknown } | null | undefined): PlanBadgeAudience {
  const v = row?.plan_badge_visibility;
  if (typeof v === "string" && (PLAN_BADGE_AUDIENCES as readonly string[]).includes(v)) return v as PlanBadgeAudience;
  return row?.show_plan_badge === false ? "nobody" : "everyone";
}

/** Does this viewer see the badge? The member always sees their own. A friend counts as a follower. */
export function planBadgeShown(audience: PlanBadgeAudience, rel: { isSelf: boolean; isFriend: boolean; viewerFollows: boolean }): boolean {
  if (rel.isSelf) return true;
  if (audience === "everyone") return true;
  if (audience === "followers") return rel.viewerFollows || rel.isFriend;
  if (audience === "friends") return rel.isFriend;
  return false;
}
