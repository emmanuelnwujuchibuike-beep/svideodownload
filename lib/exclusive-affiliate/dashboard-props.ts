import "server-only";

import type { ComponentProps } from "react";

import type { AffiliateDashboard } from "@/features/exclusive-affiliate/affiliate-dashboard";

import { affiliateSummary, commissionHistory, creatorOptIn, myAffiliate } from "./server";

export type AffiliateDashboardProps = ComponentProps<typeof AffiliateDashboard>;

/**
 * Everything the Exclusive affiliate dashboard opens with, for the signed-in member — terms, their application and
 * status, their links, figures and history, and the creator switch. One loader for both places it is shown:
 * /exclusive/affiliate and the Creator Lounge (owner, 2026-11-27: "what should be in the creator lounge is the exclusive
 * affiliate, and it should open the exclusive setup also in the creator lounge page").
 */
export async function loadAffiliateDashboardProps(userId: string): Promise<AffiliateDashboardProps> {
  const [me, optIn] = await Promise.all([myAffiliate(userId), creatorOptIn(userId)]);
  const active = me.ok && (me.affiliate?.status === "approved" || me.affiliate?.status === "suspended");
  const [summary, history] = active ? await Promise.all([affiliateSummary(userId), commissionHistory(userId)]) : [null, null];
  return {
    unavailable: me.ok ? null : me.error,
    initialAffiliate: me.ok ? me.affiliate : null,
    terms: me.ok
      ? { rateBp: me.config.rateBp, basis: me.config.basis, fixedCents: me.config.fixedCents, subsequentPurchases: me.config.subsequentPurchases, attributionDays: me.config.attributionDays, holdDays: me.config.holdDays, payoutMinCents: me.config.payoutMinCents, minTransactionCents: me.config.minTransactionCents, enabled: me.config.enabled }
      : null,
    initialSummary: summary?.ok ? summary.summary : null,
    initialHistory: history?.ok ? { items: history.items, next: history.next } : null,
    initialOptIn: optIn.ok ? optIn.optedIn : null,
  };
}
