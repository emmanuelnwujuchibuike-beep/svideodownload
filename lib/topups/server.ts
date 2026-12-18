import "server-only";

import { marketRate } from "@/lib/ai/character-replace/fx-rate-server";
import { supplierConfigured } from "@/lib/store/config";
import { autoPriceCents } from "@/lib/store/money";
import { dtOneCall } from "@/lib/store/suppliers/dtone";
import { SupplierHttpError } from "@/lib/store/suppliers/types";
import { createAdminClient } from "@/lib/supabase/admin";

import { inTopupCountry, parseOperators, parsePlan, TOPUP_COUNTRY, type TopupOperator, type TopupPlan, type TopupService } from "./dtone-plans";

/**
 * Airtime, data and bills (0358). Every plan a member sees is read live from DT One and priced here, on the server;
 * the purchase route reads the plan AGAIN and prices it again before store_reserve_topup takes a coin, so a stale
 * screen can never buy at an old price (the member's shown price must equal the fresh one, or nothing is taken).
 */

export interface PricedPlan extends Omit<TopupPlan, "wholesaleMinor" | "wholesaleCurrency"> {
  priceCents: number;
}

export type TopupsState = { ok: true; marginBps: number; markupCents: number } | { ok: false; reason: "off" | "paused" | "not_connected" };

/** Whether top-ups can be sold right now, and the owner's top-up price rule. */
export async function topupsState(): Promise<TopupsState> {
  if (!supplierConfigured("dtone")) return { ok: false, reason: "not_connected" };
  const { data } = await createAdminClient().from("store_suppliers").select("enabled, topups_enabled, paused_reason, topup_margin_bps, topup_markup_cents").eq("id", "dtone").maybeSingle();
  const s = data as { enabled: boolean; topups_enabled: boolean; paused_reason: string | null; topup_margin_bps: number; topup_markup_cents: number } | null;
  if (!s || !s.enabled || !s.topups_enabled) return { ok: false, reason: "off" };
  if (s.paused_reason) return { ok: false, reason: "paused" };
  return { ok: true, marginBps: Number(s.topup_margin_bps ?? 600), markupCents: Number(s.topup_markup_cents ?? 0) };
}

/** A plan's coin price, or null when its cost can't be converted exactly (such a plan is not sold). */
export async function pricePlan(p: TopupPlan, rule: { marginBps: number; markupCents: number }): Promise<PricedPlan | null> {
  let perUsd: number | null = null;
  if (p.wholesaleCurrency !== "USD") perUsd = (await marketRate(p.wholesaleCurrency).catch(() => null))?.rate.perUsd ?? null;
  const priceCents = autoPriceCents(p.wholesaleMinor, p.wholesaleCurrency, perUsd, rule.marginBps, rule.markupCents);
  if (priceCents === null) return null;
  const { wholesaleMinor: _w, wholesaleCurrency: _c, ...rest } = p;
  return { ...rest, priceCents };
}

export async function lookupOperators(e164: string): Promise<TopupOperator[]> {
  return parseOperators(await dtOneCall<unknown>("/lookup/mobile-number", { method: "POST", body: { mobile_number: e164 } }, {}));
}

async function productPages(query: string, maxPages = 5): Promise<TopupPlan[]> {
  const out: TopupPlan[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const list = await dtOneCall<unknown>(`/products?${query}&per_page=100&page=${page}`, { method: "GET" }, {});
    if (!Array.isArray(list) || list.length === 0) break;
    for (const p of list as Record<string, unknown>[]) {
      const plan = parsePlan(p);
      if (plan) out.push(plan);
    }
    if (list.length < 100) break;
  }
  return out;
}

async function priceAll(plans: TopupPlan[], rule: { marginBps: number; markupCents: number }): Promise<PricedPlan[]> {
  const priced = await Promise.all(plans.map((p) => pricePlan(p, rule)));
  return priced.filter((p): p is PricedPlan => p !== null).sort((a, b) => a.priceCents - b.priceCents);
}

/** A phone's plans: airtime and data from its operator. */
export async function plansForOperator(operatorId: string, rule: { marginBps: number; markupCents: number }): Promise<PricedPlan[]> {
  const plans = await productPages(`type=FIXED_VALUE_RECHARGE&operator_id=${encodeURIComponent(operatorId)}`);
  return priceAll(plans.filter((p) => p.service !== "bill" && p.operatorId === operatorId && inTopupCountry(p)), rule);
}

/** A country's bills (DT One Utilities, service 3). */
export async function billsForCountry(iso3: string, rule: { marginBps: number; markupCents: number }): Promise<PricedPlan[]> {
  if (iso3 !== TOPUP_COUNTRY) return []; // Nigeria only
  const plans = await productPages(`type=FIXED_VALUE_RECHARGE&service_id=3&country_iso_code=${encodeURIComponent(iso3)}`);
  return priceAll(plans.filter((p) => p.service === "bill" && inTopupCountry(p)), rule);
}

/** One plan, read fresh from DT One. Null when DT One doesn't have it or we can't sell it exactly. */
export async function freshPlan(id: string): Promise<TopupPlan | null> {
  if (!/^\d{1,18}$/.test(id)) return null;
  try {
    return parsePlan(await dtOneCall<Record<string, unknown>>(`/products/${id}`, { method: "GET" }, {}));
  } catch (e) {
    if (e instanceof SupplierHttpError && e.httpStatus === 404) return null;
    throw e;
  }
}

export const SERVICE_LABEL: Record<TopupService, string> = { airtime: "Airtime", data: "Data", bill: "Bill payment" };

/** The words a member sees for a store_reserve_topup refusal. */
export function topupRefusal(reason: string): string {
  switch (reason) {
    case "insufficient":
      return "Your wallet doesn't have enough Frenz Coin for this. Add funds first.";
    case "price_changed":
      return "The price just changed. Check the new price and try again.";
    case "supplier_paused":
    case "unavailable":
      return "Top-ups aren't available right now.";
    case "idempotency_conflict":
      return "This order changed while it was being sent. Please try again.";
    case "invalid":
      return "This order isn't valid. Check the number and try again.";
    default:
      return "Your wallet can't make purchases right now.";
  }
}
