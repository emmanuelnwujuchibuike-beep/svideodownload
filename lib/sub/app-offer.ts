/**
 * The profile's Exclusive card for the native app (app/api/v1/app/people/[handle], app/api/v1/app/profile), from
 * the same `subTabFor` the website's tab reads (lib/sub/profile.ts) — the server's numbers, never the app's.
 *
 * Apple (App Review 3.1.1) and the owner's October rule: Exclusive is never sold in the iPhone app. So for the iPhone
 * app no price leaves the server at all (`quote: null`, `sellable: false`); the card there offers Inquire (no money)
 * or nothing. Android and the website get the quote and the durations on offer.
 */
import type { SubTabData } from "@/features/profile/profile-tabs";

/** Which app is asking (the SDK's X-Client header); anything else is the website. */
export function appClientOf(request: Request): "ios" | "android" | "web" {
  const c = request.headers.get("x-client");
  return c === "ios" || c === "android" ? c : "web";
}

export interface AppExclusiveOption {
  months: number;
  totalCents: number;
  regularTotalCents: number;
  savingsPercent: number;
  promotion: { id: string; name: string; endsAt: string } | null;
}

export interface AppExclusive {
  /** the creator's price is "as inquiry": Inquire opens a chat with their auto message (POST /api/sub/inquire) */
  inquiry: boolean;
  /** this app may sell it (never on iPhone) and a price is on offer */
  sellable: boolean;
  quote: { priceCents: number; feeCents: number; totalCents: number; feePercent: number; periodDays: number; options: AppExclusiveOption[] } | null;
  /** the creator's own settings and the admin's bounds — only on the creator's own profile */
  owner: { settings: NonNullable<SubTabData["settings"]>; bounds: SubTabData["bounds"] } | null;
}

export function appExclusive(sub: SubTabData | null, client: "ios" | "android" | "web", isOwner: boolean): AppExclusive | null {
  if (!sub) return null;
  if (isOwner) {
    if (!sub.settings) return null;
    return { inquiry: sub.settings.pricingMode === "inquiry", sellable: false, quote: null, owner: { settings: sub.settings, bounds: sub.bounds } };
  }
  const inquiry = sub.inquiry === true;
  const q = !inquiry && client !== "ios" ? sub.quote : null;
  const options: AppExclusiveOption[] = (q?.options ?? []).map((o) => ({ months: o.months, totalCents: o.totalCents, regularTotalCents: o.regularTotalCents, savingsPercent: o.savingsPercent, promotion: o.promotion }));
  return {
    inquiry,
    sellable: !!q,
    quote: q ? { priceCents: q.priceCents, feeCents: q.feeCents, totalCents: q.totalCents, feePercent: q.feePercent, periodDays: q.periodDays, options } : null,
    owner: null,
  };
}
