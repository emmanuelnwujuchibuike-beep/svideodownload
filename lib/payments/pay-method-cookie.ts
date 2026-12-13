/**
 * "Card (USD)" on the payment sheet (owner 2026-12-13: "I want Ghana users too also be able to pay with card and USD").
 *
 * Ghana's cedis mobile-money payment failed on Bachs's page, and since 428cdad a dollar checkout no longer asks Bachs
 * for card, so nothing made sure card in dollars was offered. The sheet now has two buttons:
 *
 *   Pay with wallet     → Bachs offers the member's own ways to pay (as before)
 *   Pay by card in USD  → a card-only DOLLAR checkout (payment_method_types ["USD_CARD"]), any country
 *
 * The choice travels as this short-lived cookie, set by the sheet the moment the button is tapped and cleared by the
 * other button, so every checkout route (some build their own request) carries it without a change, and
 * `bachsChargeFor` reads it on the server. It only narrows HOW the member pays; the price and its checks are unchanged.
 */
export const CARD_USD_COOKIE = "frenz_pay_card_usd";
/** Long enough for the checkout request, short enough that a later payment never inherits it. */
export const CARD_USD_COOKIE_MAX_AGE_S = 120;
/** The ways a card-in-dollars checkout may be paid (Bachs payment-method corridors). */
export const CARD_USD_METHODS = ["USD_CARD"] as const;

/** Does a Cookie header carry the card-in-dollars choice? */
export function cardUsdPicked(cookieValue: string | undefined | null): boolean {
  return cookieValue === "1";
}

/** Browser only: remember (or forget) the choice for the checkout request about to be sent. Never throws. */
export function setCardUsdChoice(on: boolean): void {
  if (typeof document === "undefined") return;
  try {
    document.cookie = `${CARD_USD_COOKIE}=${on ? "1" : ""}; Max-Age=${on ? CARD_USD_COOKIE_MAX_AGE_S : 0}; Path=/; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
  } catch {
    /* a sandboxed embed: no cookies, the checkout opens with every way to pay */
  }
}
