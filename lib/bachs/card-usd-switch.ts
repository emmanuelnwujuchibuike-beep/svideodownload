import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The admin switch for "Pay by card in USD" (owner 2026-12-14: "hide the pay by USD and make it show when I turn it on,
 * from admin dashboard"). Bachs has the account's USD card payments under review, so a card-only dollar checkout is
 * refused until they approve it: the button stays hidden, and the server ignores the card choice, until this is on.
 * Default OFF. Stored in `settings` under one key; read with a 30-second cache (the payment sheet asks on open).
 *
 * 🔴 THE CARD FEE (owner 2026-12-14: "add a fee to usd card payment … because bachs cuts $ on every usd withdraw, so usd
 * card payment shouldnt charge the same with local currency payment"). A USD card payment lands in the Bachs USD wallet,
 * and Bachs takes $1 on every USD withdrawal; a local-currency payment does not pay that. So the card checkout charges
 * the price PLUS this flat fee. Only Bachs's amount grows: what the member is credited stays the price. Set on the same
 * admin tab as the switch (Admin → Pricing → USD card (Bachs)). Never set = $1.00, the withdrawal charge it covers.
 */
export const CARD_USD_SWITCH_KEY = "bachs_card_usd";

export const CARD_USD_FEE_DEFAULT_CENTS = 100;
/** A sanity ceiling for the admin's input: $50, far above any withdrawal charge. */
export const CARD_USD_FEE_MAX_CENTS = 5000;

export type CardUsdSettings = { on: boolean; feeCents: number };

let cache: { at: number; value: CardUsdSettings } | null = null;

export function normalizeCardUsdSwitch(raw: unknown): boolean {
  return !!raw && typeof raw === "object" && (raw as { on?: unknown }).on === true;
}

/** The fee in cents: a whole number 0…$50, else the $1.00 default (an unreadable fee is never a free or huge one). */
export function normalizeCardUsdFee(raw: unknown): number {
  const v = raw && typeof raw === "object" ? (raw as { feeCents?: unknown }).feeCents : undefined;
  return typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= CARD_USD_FEE_MAX_CENTS ? v : CARD_USD_FEE_DEFAULT_CENTS;
}

export function normalizeCardUsd(raw: unknown): CardUsdSettings {
  return { on: normalizeCardUsdSwitch(raw), feeCents: normalizeCardUsdFee(raw) };
}

/** The switch and the fee. Any failed read is OFF (the button never shows on a guess) and is not remembered. */
export async function cardUsdSettings(): Promise<CardUsdSettings> {
  if (cache && Date.now() - cache.at < 30_000) return cache.value;
  try {
    const { data, error } = await createAdminClient().from("settings").select("value").eq("key", CARD_USD_SWITCH_KEY).maybeSingle();
    if (error) return { on: false, feeCents: CARD_USD_FEE_DEFAULT_CENTS };
    const value = normalizeCardUsd(data?.value);
    cache = { at: Date.now(), value };
    return value;
  } catch {
    return { on: false, feeCents: CARD_USD_FEE_DEFAULT_CENTS };
  }
}

/** Is "Pay by card in USD" switched on? Any failure reads as OFF. */
export async function cardUsdSwitchOn(): Promise<boolean> {
  return (await cardUsdSettings()).on;
}

/**
 * Saves the switch, the fee, or both. Reads the stored row first (not the cache) so saving one never resets the other;
 * a failed read throws rather than saving over what is there.
 */
export async function saveCardUsd(change: { on?: boolean; feeCents?: number }): Promise<CardUsdSettings> {
  const db = createAdminClient();
  const { data, error: readError } = await db.from("settings").select("value").eq("key", CARD_USD_SWITCH_KEY).maybeSingle();
  if (readError) throw new Error(readError.message);
  const now = normalizeCardUsd(data?.value);
  const value: CardUsdSettings = { on: change.on ?? now.on, feeCents: change.feeCents ?? now.feeCents };
  const { error } = await db.from("settings").upsert({ key: CARD_USD_SWITCH_KEY, value }, { onConflict: "key" });
  if (error) throw new Error(error.message);
  cache = { at: Date.now(), value };
  return value;
}
