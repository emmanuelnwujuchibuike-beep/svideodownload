import type { Subscriber } from "@/lib/monetization/stats";

/**
 * How the admin's subscriber list describes one subscription (owner 2026-12-19: "see the date users subscribe and date
 * their subscription will expire and other subscriptions details"). Pure, so the wording is tested.
 *
 * Truth rule: a date that was never recorded says so ("Not recorded") — it is never filled from another column.
 */

const CARD_PROVIDERS = new Set(["paystack", "stripe", "apple", "flutterwave"]);

export interface SubscriberView {
  started: string;
  ends: string;
  /** "Renews on card", "Ends then", "No end date". */
  renewal: string;
  /** Whole days until the end; null with no end date. Negative = past due. */
  daysLeft: number | null;
  /** "Ends in 3 days" for a subscription about to lapse, else null. */
  warning: string | null;
  price: string | null;
  renewals: string | null;
  lastChange: string | null;
}

const DAY = 86_400_000;

export function formatDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export function formatMinor(amountMinor: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).format(amountMinor / 100);
  } catch {
    return `${(amountMinor / 100).toFixed(2)} ${currency}`;
  }
}

export function subscriberView(s: Subscriber, now: number = Date.now()): SubscriberView {
  const end = s.periodEnd ? new Date(s.periodEnd).getTime() : NaN;
  const daysLeft = Number.isFinite(end) ? Math.ceil((end - now) / DAY) : null;
  const renews = !s.cancelAtPeriodEnd && CARD_PROVIDERS.has(s.provider);
  return {
    started: formatDate(s.startedAt) ?? "Not recorded",
    ends: formatDate(s.periodEnd) ?? "No end date",
    renewal: daysLeft === null ? "No end date" : renews ? "Renews on card" : "Ends then",
    daysLeft,
    warning:
      daysLeft === null || renews
        ? null
        : daysLeft < 0
          ? "Past its end date"
          : daysLeft <= 7
            ? daysLeft === 0
              ? "Ends today"
              : `Ends in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`
            : null,
    price: s.contract ? `${formatMinor(s.contract.amountMinor, s.contract.currency)}${s.contract.interval ? ` / ${s.contract.interval}` : ""}` : null,
    renewals: s.renewals > 0 ? `${s.renewals} renewal${s.renewals === 1 ? "" : "s"}${s.lastRenewalAt ? `, last ${formatDate(s.lastRenewalAt)}` : ""}` : null,
    lastChange: formatDate(s.updatedAt),
  };
}
