/**
 * Airtime, data and bills (0358) — the app side. The server (app/api/topups/*) reads every plan live from DT One
 * and prices it; the purchase re-reads and re-prices it before any coin is taken. Nothing here prices anything.
 *
 * Kept free of React Native so it can be tested; topup-spec.test.ts checks it against the website's files.
 */
import type { StoreOrder, TopupPlan, TopupService } from "@frenzsave/sdk";

import { nairaText } from "../wallet/deposit";

import { COUNTRIES } from "./countries";

export type TopupTab = TopupService | "history";
export const TOPUP_TABS: { value: TopupTab; label: string }[] = [
  { value: "airtime", label: "Airtime" },
  { value: "data", label: "Data" },
  { value: "bill", label: "Bills" },
  { value: "history", label: "History" },
];

/** The same rule the server applies (lib/topups/dtone-plans.ts normalizeMobile): E.164, a leading 00 becomes +. */
export const E164 = /^\+[1-9][0-9]{6,14}$/;
export function normalizeMobile(raw: string): string | null {
  const s = raw.trim().replace(/[\s().-]/g, "").replace(/^00/, "+");
  return E164.test(s) ? s : null;
}

/** DT One's account_number: 1–90 characters, not only spaces. */
export function accountOk(raw: string): boolean {
  const s = raw.trim();
  return s.length >= 1 && s.length <= 90 && !/[\u0000-\u001f]/.test(s);
}

export function plansFor(plans: TopupPlan[], service: TopupService): TopupPlan[] {
  return plans.filter((p) => p.service === service).sort((a, b) => a.priceCents - b.priceCents);
}

/** The billers (operators) in a country's bill plans, in the order DT One listed them, each once. */
export function billersOf(plans: TopupPlan[]): { id: string; name: string; category: string }[] {
  const seen = new Map<string, { id: string; name: string; category: string }>();
  for (const p of plans) if (!seen.has(p.operatorId)) seen.set(p.operatorId, { id: p.operatorId, name: p.operatorName, category: p.category });
  return [...seen.values()];
}

/** "1,000.00 NGN" — what the recipient gets, in its own currency. */
export function faceText(minor: number | null, currency: string | null): string | null {
  if (minor === null || !currency) return null;
  const whole = Math.floor(Math.abs(minor) / 100).toLocaleString("en-US");
  return `${whole}.${String(Math.abs(minor) % 100).padStart(2, "0")} ${currency}`;
}

export function planLine(p: TopupPlan): string {
  return [faceText(p.faceMinor, p.faceCurrency), p.validity ? `Valid ${p.validity}` : null].filter(Boolean).join(" · ");
}

export const isTopupOrder = (o: StoreOrder) => o.kind === "topup";

export const TOPUP_STAGE: Record<StoreOrder["stage"], { label: string; body: string; done: boolean }> = {
  confirming_payment: { label: "Taking payment", body: "Your coins are being taken from your wallet.", done: false },
  processing: { label: "Sending", body: "Your top-up is being sent to the operator.", done: false },
  securing_code: { label: "Waiting for the operator", body: "This can take a minute. You can leave this screen: it will be in History.", done: false },
  delivered: { label: "Delivered", body: "The operator confirmed your top-up.", done: true },
  returned: { label: "Refunded", body: "The top-up couldn't be delivered, so your coins went back to your wallet.", done: true },
  needs_attention: { label: "Being checked", body: "Our team is checking this top-up. Your coins are safe: it will be delivered or refunded.", done: true },
};

/** The country to start bill payment in: the device's region when it has one, otherwise Nigeria. */
export function defaultCountryIso3(locale: string | undefined): string {
  const region = locale?.match(/[-_]([A-Za-z]{2})(?:$|[-_])/)?.[1]?.toUpperCase();
  return COUNTRIES.find((c) => c[1] === region)?.[0] ?? "NGA";
}

export function countryName(iso3: string): string {
  return COUNTRIES.find((c) => c[0] === iso3)?.[2] ?? iso3;
}

export function searchCountries(q: string): readonly (readonly [string, string, string])[] {
  const s = q.trim().toLowerCase();
  if (!s) return COUNTRIES;
  return COUNTRIES.filter((c) => c[2].toLowerCase().includes(s) || c[0].toLowerCase() === s || c[1].toLowerCase() === s);
}

/** The confirm prompt before paying. Top-ups go to a real phone or account, so the recipient is named in full. */
export function confirmText(p: TopupPlan, recipient: string, price: string): { title: string; body: string } {
  const what = p.service === "bill" ? `${p.operatorName} account ${recipient}` : recipient;
  return { title: `Pay ${price}?`, body: `${p.operatorName} ${p.name} for ${what}. ${price} will be taken from your wallet. Check the ${p.service === "bill" ? "account number" : "number"}: a delivered top-up can't be returned.` };
}

/*
 * Nigeria only (owner 2026-12-18), enforced by the server (lib/topups/dtone-plans.ts NIGERIA_ONLY). The app shows the
 * entry only to members whose phone is set to Nigeria (its region or its time zone), and prices every plan in naira.
 */
export const TOPUP_COUNTRY = "NGA";

export function isNigeriaUser(locale: string | undefined, timeZone: string | undefined): boolean {
  const region = locale?.match(/[-_]([A-Za-z]{2})(?:$|[-_])/)?.[1]?.toUpperCase();
  return region === "NG" || timeZone === "Africa/Lagos";
}

/** "₦1,650.00" — the price in naira, from the server; coins only when the server has no naira rate. */
export function priceText(p: { priceCents: number; priceKobo?: number | null }, coins: (cents: number) => string): string {
  return typeof p.priceKobo === "number" ? nairaText(p.priceKobo) : coins(p.priceCents);
}
