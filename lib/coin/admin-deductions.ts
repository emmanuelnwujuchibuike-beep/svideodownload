/** Why an admin deducts Frenz Coins (0324). Pure, so the route and the console share it. Mirrors the table's check. */
export const COIN_DEDUCTION_CATEGORIES = ["fraud", "plan_usage", "other"] as const;
export type CoinDeductionCategory = (typeof COIN_DEDUCTION_CATEGORIES)[number];

export const COIN_DEDUCTION_LABEL: Record<CoinDeductionCategory, string> = {
  fraud: "Fraud",
  plan_usage: "Plan usage",
  other: "Other reason",
};

export const isCoinDeductionCategory = (v: unknown): v is CoinDeductionCategory => typeof v === "string" && (COIN_DEDUCTION_CATEGORIES as readonly string[]).includes(v);
