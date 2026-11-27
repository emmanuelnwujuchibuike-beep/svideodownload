/**
 * The season sale and the crossed-out original price — the pure, client-safe half (owner, 2026-11-27):
 *
 *   "The initial Pro and Business price should be set by admin, and a discount price — the current price I set now —
 *    should show, slashing the old price."
 *   "A Season 50% off that will show on the Upgrade to Pro when users reach the daily limit."
 *   "Each time the Upgrade to Pro card shows it should show a 12 hrs countdown on the bonus price, saying ending soon.
 *    Price goes back to normal after the countdown. Note: the countdown should reset every time it finishes."
 *
 * The percentage is never typed in — it is worked out from the two real prices, so the badge can never claim a saving
 * the prices do not show. The price a member is CHARGED is the current price (the payment plans); the original is shown
 * only for comparison.
 */
export interface SeasonSale {
  enabled: boolean;
  /** e.g. "Season sale" */
  label: string;
  /** the countdown's length — it starts again each time it ends */
  hours: number;
}

export const DEFAULT_SALE: SeasonSale = { enabled: false, label: "Season sale", hours: 12 };

/** A stored sale → a safe one: off unless switched on, a short label, 1–72 hours. */
export function cleanSale(s: unknown): SeasonSale {
  const v = (s ?? {}) as Partial<SeasonSale>;
  const hours = Number(v.hours);
  return {
    enabled: v.enabled === true,
    label: typeof v.label === "string" && v.label.trim() ? v.label.trim().slice(0, 40) : DEFAULT_SALE.label,
    hours: Number.isFinite(hours) && hours >= 1 && hours <= 72 ? Math.round(hours) : DEFAULT_SALE.hours,
  };
}

/** The number in a display price — "$4.99" → 4.99, "₦2,500" → 2500; null when there is none. */
export function priceAmount(price: string | undefined | null): number | null {
  const m = (price ?? "").replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

/** The % off, from the two real prices — null when there is no real saving. */
export function percentOff(tier: { price: string; originalPrice?: string | null }): number | null {
  const now = priceAmount(tier.price);
  const was = priceAmount(tier.originalPrice);
  if (now === null || was === null || !(was > now) || !(now > 0)) return null;
  return Math.round((1 - now / was) * 100);
}

/**
 * When this device's countdown ends. A countdown that has run out starts a fresh one (the owner's "resets every time it
 * finishes"); one still running is kept, so re-opening the sheet does not restart it.
 */
export function saleEndsAt(storedEndsAt: number | null, hours: number, now = Date.now()): number {
  if (storedEndsAt !== null && Number.isFinite(storedEndsAt) && storedEndsAt > now && storedEndsAt - now <= hours * 3_600_000) return storedEndsAt;
  return now + hours * 3_600_000;
}

/** "11:59:58" */
export function formatCountdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}
