/**
 * Gift and wallet helpers shared by every client (pure, dependency-free). The server and the database are the
 * authority on every amount; these only format, check what the member typed, and preview a conversion with the same
 * arithmetic as lib/gift/conversion-rules.ts (gifts.test.ts compares them on many amounts).
 */
import type { ConversionDirection, ConversionPreview, ConversionRules } from "./types";

/** At most this many copies of one sticker in one send (lib/gift/batch.ts). */
export const GIFT_BATCH_MAX = 10;
/** A gift note's length, counted in code points (lib/gift/batch.ts). */
export const GIFT_NOTE_MAX = 200;

/** 5000 → "50.00" (FGC minor units, or FC cents at 100 per coin). */
export function coinText(minor: number): string {
  if (!Number.isFinite(minor)) return "—";
  const neg = minor < 0;
  const v = Math.abs(Math.trunc(minor));
  return `${neg ? "−" : ""}${Math.floor(v / 100).toLocaleString("en-US")}.${String(v % 100).padStart(2, "0")}`;
}

const COIN_FMT = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "FC 1,234.56" — Frenz Coin from US cents, written as the website writes it (features/wallet/money.ts fc). */
export function fcText(cents: number, centsPerCoin = 100): string {
  const sign = cents < 0 ? "−" : "";
  return `${sign}FC\u00a0${COIN_FMT.format(Math.trunc(Math.abs(cents)) / centsPerCoin)}`;
}

/** "+FC 50.00" / "−FC 56.00" for activity rows. */
export function signedFcText(cents: number, centsPerCoin = 100): string {
  if (cents === 0) return fcText(0, centsPerCoin);
  return `${cents > 0 ? "+" : "−"}${fcText(Math.abs(cents), centsPerCoin)}`;
}

// eslint-disable-next-line no-control-regex -- the point is to find control characters
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;

/** The note as it will be stored (trimmed, blank = none), or why it can't be sent. */
export function giftNote(raw: string): { ok: true; note: string | null } | { ok: false; reason: "note_too_long" | "note_invalid" } {
  const t = raw.trim();
  if (!t) return { ok: true, note: null };
  if (CONTROL.test(t)) return { ok: false, reason: "note_invalid" };
  if ([...t].length > GIFT_NOTE_MAX) return { ok: false, reason: "note_too_long" };
  return { ok: true, note: t };
}

/** One idempotency key per intended send, reused on every retry of it. */
export function giftKey(random: () => number = Math.random): string {
  let s = "gift_";
  for (let i = 0; i < 32; i++) s += Math.floor(random() * 16).toString(16);
  return s;
}

/** What the member is told for each refusal the gift route can give (the server's text is the fallback). */
export function giftFailureText(reason: string | null | undefined, serverText: string | null | undefined): string {
  switch (reason) {
    case "insufficient":
      return "Not enough Gift Coins for this. Convert some Frenz Coins to Gift Coins in your wallet first.";
    case "sticker_changed":
      return "This sticker's price just changed. Check the new price and confirm again.";
    case "sticker_unavailable":
      return "This sticker isn't available any more.";
    case "gifting_not_configured":
    case "gifting_invalid":
      return "Gifts aren't available yet.";
    case "blocked":
      return "You can't send a gift to this person.";
    case "daily_limit":
      return "That would pass your daily gifting limit. Nothing was sent.";
    case "quantity_invalid":
      return `Choose from 1 to ${GIFT_BATCH_MAX} gifts.`;
    case "note_too_long":
      return `Keep the note to ${GIFT_NOTE_MAX} characters.`;
    case "note_invalid":
      return "That note can't be sent. Use plain text on one line.";
    case "disabled":
      return "Frenz Coin isn't available right now.";
    default:
      return serverText || "Couldn't send the gift. Nothing was taken.";
  }
}

/** A conversion preview, exactly as the website's previewConversion (BigInt; every rounding favours the platform). */
export function previewConversion(rules: ConversionRules, direction: ConversionDirection, amount: number): ConversionPreview {
  const leg = direction === "fc_to_fgc" ? rules.fcToFgc : rules.fgcToFc;
  if (!Number.isSafeInteger(amount) || amount < leg.minIn || amount > leg.maxIn) return { ok: false, reason: "amount_out_of_range", min: leg.minIn, max: leg.maxIn };
  const x = BigInt(amount);
  const num = BigInt(leg.rateNum);
  const den = BigInt(leg.rateDen);
  const gross = (x * num) / den;
  const remainder = x * num - gross * den;
  const percent = (gross * BigInt(leg.feeBp) + 9_999n) / 10_000n;
  const fee = percent + BigInt(leg.feeFlat);
  const net = gross - fee;
  if (gross <= 0n || net <= 0n) return { ok: false, reason: "below_fee", min: leg.minIn, max: leg.maxIn };
  return { ok: true, direction, input: amount, gross: Number(gross), fee: Number(fee), net: Number(net), remainder: Number(remainder), version: rules.version };
}
