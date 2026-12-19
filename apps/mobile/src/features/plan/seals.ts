/**
 * Which plan seals a member wears (owner, 2026-12-19: "give pro a crown badge and more premium badge for business
 * plan and for Ai plan on the app rather than just a pro writing"). The website's DiamondCrownBadge is the
 * authority: Pro is a crowned hexagon, Business a gold diamond, and free wears nothing. Frenz AI plans add their
 * own sparkle seal beside the site seal.
 */
import type { AiPlan, BillingPlan } from "@frenzsave/sdk";

export type Seal = "pro" | "business" | "ai_pro" | "ai_max";

export const SEAL_LABEL: Record<Seal, string> = {
  pro: "Pro member",
  business: "Business account",
  ai_pro: "Frenz AI Pro",
  ai_max: "Frenz AI Max",
};

/** Site seal first, then the AI seal. Unknown values wear nothing (never a guessed tier). */
export function sealsFor(plan: BillingPlan | null | undefined, aiPlan?: AiPlan | null): Seal[] {
  const out: Seal[] = [];
  if (plan === "pro" || plan === "business") out.push(plan);
  if (aiPlan === "ai_pro" || aiPlan === "ai_max") out.push(aiPlan);
  return out;
}
