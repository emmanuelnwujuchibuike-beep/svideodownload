import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The admin switch for "Pay by card in USD" (owner 2026-12-14: "hide the pay by USD and make it show when I turn it on,
 * from admin dashboard"). Bachs has the account's USD card payments under review, so a card-only dollar checkout is
 * refused until they approve it: the button stays hidden, and the server ignores the card choice, until this is on.
 * Default OFF. Stored in `settings` under one key; read with a 30-second cache (the payment sheet asks on open).
 */
export const CARD_USD_SWITCH_KEY = "bachs_card_usd";

let cache: { at: number; on: boolean } | null = null;

export function normalizeCardUsdSwitch(raw: unknown): boolean {
  return !!raw && typeof raw === "object" && (raw as { on?: unknown }).on === true;
}

/** Is "Pay by card in USD" switched on? Any failure reads as OFF (the button never shows on a guess). */
export async function cardUsdSwitchOn(): Promise<boolean> {
  if (cache && Date.now() - cache.at < 30_000) return cache.on;
  try {
    const { data, error } = await createAdminClient().from("settings").select("value").eq("key", CARD_USD_SWITCH_KEY).maybeSingle();
    if (error) return false;
    const on = normalizeCardUsdSwitch(data?.value);
    cache = { at: Date.now(), on };
    return on;
  } catch {
    return false;
  }
}

export async function setCardUsdSwitch(on: boolean): Promise<boolean> {
  const { error } = await createAdminClient().from("settings").upsert({ key: CARD_USD_SWITCH_KEY, value: { on } }, { onConflict: "key" });
  if (error) throw new Error(error.message);
  cache = { at: Date.now(), on };
  return on;
}
