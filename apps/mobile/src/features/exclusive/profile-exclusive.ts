/**
 * Exclusive on a profile in the app — the rules, kept apart from the screens so they are tested.
 *
 * Getting accepted by Apple comes first (owner, 2026-12-19). App Review 3.1.1: digital content bought inside an iPhone
 * app must use In-App Purchase, and 3.1.3 forbids pointing people to another way to pay. So the iPhone app never sells
 * Exclusive and never shows a price or tells anyone where to buy it: the server sends no price to it at all
 * (lib/sub/app-offer.ts), and here Subscribe is Android only. Inquire moves no money, so it works on both. A member who
 * already subscribes sees what they subscribed to on every device (3.1.3(b) multiplatform access).
 */
import type { AppExclusive, SubMembership } from "@frenzsave/sdk";

import { usdText } from "./exclusive-rules";

export type OfferAction = "subscribe" | "inquire" | "subscribed" | "none";

/** What the Exclusive card on someone's profile offers this viewer. */
export function offerAction(ex: AppExclusive | null | undefined, membership: SubMembership | undefined, os: string): OfferAction {
  if (!ex) return "none";
  if (membership?.state === "active") return "subscribed";
  if (ex.inquiry) return "inquire";
  if (os !== "ios" && ex.sellable && ex.quote) return "subscribe";
  return "none";
}

/** "$5.50 / 30 days (includes a 10% purchase fee)" — Android only; null on iPhone, for inquiry, or with no quote. */
export function priceSummary(ex: AppExclusive | null | undefined, os: string): string | null {
  if (!ex?.quote || ex.inquiry || os === "ios") return null;
  return `${usdText(ex.quote.totalCents)} / ${ex.quote.periodDays} days · includes the ${ex.quote.feePercent}% purchase fee`;
}

/** "1 month", "3 months". */
export const monthsLabel = (m: number) => (m === 1 ? "1 month" : `${m} months`);

/** "Subscribed until 12 Jan 2027" / "Subscribed". */
export function subscribedLine(membership: SubMembership | undefined, now = new Date()): string | null {
  if (membership?.state !== "active") return null;
  if (!membership.until) return "Subscribed";
  const d = new Date(membership.until);
  if (Number.isNaN(d.getTime())) return "Subscribed";
  const sameYear = d.getFullYear() === now.getFullYear();
  return `Subscribed until ${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) })}`;
}

/**
 * Typed dollars → whole cents, without floating point: "5" → 500, "5.5" → 550, "5.50" → 550, "$12.05" → 1205.
 * Null for anything else (more than two decimals, letters, empty).
 */
export function centsFromDollars(text: string): number | null {
  const t = text.trim().replace(/^\$/, "").replace(/,/g, "");
  const m = /^(\d{1,6})(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const cents = Number(m[1]) * 100 + (m[2] ? Number(m[2].padEnd(2, "0")) : 0);
  return Number.isSafeInteger(cents) ? cents : null;
}

/** Cents → what the price field shows: 550 → "5.50", 500 → "5". */
export function dollarsField(cents: number | null | undefined): string {
  if (!cents || cents < 0) return "";
  const whole = Math.trunc(cents / 100);
  const rest = cents % 100;
  return rest ? `${whole}.${String(rest).padStart(2, "0")}` : String(whole);
}

/** Why a price can't be saved, or null — the admin's bounds, the same the server checks. */
export function priceProblem(cents: number | null, bounds: { minPriceCents: number; maxPriceCents: number }): string | null {
  if (cents === null) return "Enter a price in US dollars, like 5 or 4.99.";
  if (cents < bounds.minPriceCents) return `The lowest price is ${usdText(bounds.minPriceCents)}.`;
  if (cents > bounds.maxPriceCents) return `The highest price is ${usdText(bounds.maxPriceCents)}.`;
  return null;
}

/** What a subscriber pays for a price: price + the purchase fee, as the server works it out (lib/creator/membership/engine.ts subscriptionCharge: basis points, rounded down). */
export function withFee(priceCents: number, feePercent: number): number {
  const price = Math.max(0, Math.floor(priceCents));
  const bp = Math.min(10_000, Math.max(0, Math.round(feePercent * 100)));
  return price + Math.floor((price * bp) / 10_000);
}

/* ── How Exclusive works (owner, 2026-12-19: "make it known how Exclusive works and how content is distributed") ── */

export interface HowItem {
  icon: "film-outline" | "lock-closed-outline" | "eye-off-outline" | "people-outline" | "chatbubbles-outline" | "wallet-outline" | "shield-checkmark-outline" | "time-outline" | "ban-outline";
  title: string;
  body: string;
}

/**
 * The explainer. On iPhone it says how Exclusive and its content work, and how creators are paid, but nothing about
 * buying (no price, no "subscribe at …") — App Review 3.1.1 / 3.1.3.
 */
export function howExclusiveWorks(os: string, fees: { purchaseFeePercent?: number; withdrawalFeePercent?: number } = {}): { members: HowItem[]; creators: HowItem[] } {
  const ios = os === "ios";
  const members: HowItem[] = [
    { icon: "film-outline", title: "Personal content, AI movies, series and more", body: "Creators post personal photos and videos, AI films, series, lessons and behind-the-scenes that aren't on their public profile." },
    { icon: "eye-off-outline", title: "Blurred until unlocked", body: "Everyone sees a heavily blurred preview and how many posts there are. The real photos, videos and captions are only sent to people who have access." },
    ...(ios
      ? [{ icon: "people-outline" as const, title: "Your subscriptions are here", body: "Creators you subscribe to show in Exclusive, and their posts open on any device you sign in on." }]
      : [{ icon: "wallet-outline" as const, title: "Subscribe from your wallet", body: `Subscribing unlocks every post for the period you choose. You pay the creator's price${fees.purchaseFeePercent ? ` plus a ${fees.purchaseFeePercent}% purchase fee` : ""} from your Frenz Coin wallet, shown before you confirm.` }]),
    { icon: "chatbubbles-outline", title: "Inquire", body: "Some creators take inquiries. Tap Inquire to open a chat with them about their content." },
    { icon: "lock-closed-outline", title: "Private by design", body: "Exclusive posts can't be reposted, shared to stories or downloaded, and carry the creator's watermark." },
    { icon: "ban-outline", title: "Never explicit", body: "Sexual or explicit content is not allowed and is removed. Mature posts (non-sexual nudity, violence) stay covered unless you turn them on." },
  ];
  const creators: HowItem[] = [
    { icon: "film-outline", title: "Set it up from your profile", body: "Open the Exclusive tab on your profile, set your monthly price (or choose Inquiry with an auto message), and go live." },
    { icon: "people-outline", title: "Who sees your posts", body: "Each post goes to your subscribers only. Everyone else sees the blurred preview on your profile and in Exclusive." },
    { icon: "wallet-outline", title: "You keep your full price", body: `Your earnings go to an Exclusive balance of its own, separate from coins and AI credits.${fees.purchaseFeePercent ? ` The ${fees.purchaseFeePercent}% purchase fee is paid by the subscriber.` : ""}` },
    { icon: "time-outline", title: "When money is yours", body: "A new payment clears after 24 working hours. Refunded or disputed payments come off your balance and end that subscription." },
    { icon: "shield-checkmark-outline", title: "Withdrawals", body: `Withdraw to your bank account once it's checked.${fees.withdrawalFeePercent ? ` A ${fees.withdrawalFeePercent}% withdrawal fee applies; you see what reaches your bank before you confirm.` : ""}` },
  ];
  return { members, creators };
}
