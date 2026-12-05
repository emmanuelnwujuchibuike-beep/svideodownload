import "server-only";

import { publicAiPlansConfig, type AiPlansPublic } from "@/lib/ai/credits/config";
import { creditsToUsdCents } from "@/lib/ai/credits/units";
import { aiCurrencySymbol, getLandingSettings } from "@/lib/landing/settings";

/**
 * What ai.frenzsave.com says about money: the AI plans (price, daily and weekly credits), the credit packs, what one
 * credit is worth, and the complimentary creations — read when a page is (re)generated (hourly), never per visitor.
 *
 * 🔴 Only the admin's REAL settings. Without the service key (the GitHub build) the settings loader answers its
 * built-in defaults, which are not the owner's prices — so this answers `null` instead and the pages leave pricing out
 * until the live server regenerates them (AGENTS.md truth rule: a real number or nothing).
 */
export interface AiPack {
  id: string;
  credits: number;
  bonusCredits: number;
  /** what the pack costs, in US cents (credits × the credit value — the wallet is USD since 0159, wallet-config.ts) */
  priceMinor: number;
  highlight: boolean;
}

export interface AiSiteData {
  plans: AiPlansPublic;
  packs: AiPack[];
  /** a member-typed amount of credits, when allowed */
  custom: { minCredits: number; maxCredits: number } | null;
  /** the one-time complimentary creations for a new Free account, or null when none are offered */
  freeCreations: number | null;
}

export async function getAiSiteData(): Promise<AiSiteData | null> {
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
  try {
    const settings = await getLandingSettings();
    const cfg = settings.frenzAiPlans;
    const currency = { code: settings.frenzAiCurrency, symbol: aiCurrencySymbol(settings.frenzAiCurrency) };
    const cents = cfg.credits.centsPerCredit;
    return {
      plans: publicAiPlansConfig(cfg, currency),
      packs: cfg.wallet.packs
        .filter((p) => p.enabled && p.credits > 0)
        .map((p) => ({ id: p.id, credits: p.credits, bonusCredits: p.bonusCredits, priceMinor: creditsToUsdCents(p.credits, cents), highlight: p.highlight }))
        .sort((a, b) => a.credits - b.credits),
      custom: cfg.wallet.custom.enabled ? { minCredits: cfg.wallet.custom.minCredits, maxCredits: cfg.wallet.custom.maxCredits } : null,
      freeCreations: cfg.freeCreations.enabled && (cfg.freeCreations.free ?? 0) > 0 ? cfg.freeCreations.free : null,
    };
  } catch {
    return null;
  }
}

/** "$9.99", "₦5,000" — minor units in the AI currency. */
export function money(minor: number, symbol: string): string {
  const major = minor / 100;
  return `${symbol}${major.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(major) ? 0 : 2, maximumFractionDigits: 2 })}`;
}
