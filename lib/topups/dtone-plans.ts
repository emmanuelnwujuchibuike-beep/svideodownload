import { decimalToMinor } from "@/lib/store/money";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  AIRTIME, DATA AND BILLS — reading DT One's catalogue (0358, owner 2026-12-18)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Built only from DT One's published API reference (developers.dtone.com, read 2026-12-18):
 *
 *   POST /lookup/mobile-number { mobile_number }        → [{ id, name, country { iso_code, name }, identified }]
 *   GET  /products?type=FIXED_VALUE_RECHARGE&operator_id=…            (a phone's plans)
 *   GET  /products?type=FIXED_VALUE_RECHARGE&service_id=3&country_iso_code=…   (Utilities: a country's bills)
 *   GET  /products/{id}                                  (one plan, re-read before any coin is taken)
 *   product { id, name, description, type, service { id, name, subservice { id, name } }, tags[],
 *             operator { id, name, country { iso_code } }, destination { amount, unit, unit_type },
 *             prices { wholesale { amount, unit } }, validity { quantity, unit },
 *             required_credit_party_identifier_fields [[…]], required_debit_party_identifier_fields,
 *             required_sender_fields, required_beneficiary_fields, required_statement_identifier_fields,
 *             required_additional_identifier_fields }
 *
 * DT One services: Mobile = 1 (Airtime, Data, Bundles), Utilities = 3 (Electricity, Water, Gas, Internet, TV).
 *
 * WHAT IS SOLD, and why not more:
 *   - FIXED_VALUE_RECHARGE only. A fixed plan has a fixed wholesale price, so the coin price is exact. Ranged plans
 *     (the member types an amount) are planned — see 0358.
 *   - Only a plan whose required fields we collect: the recipient (a mobile number OR an account number) and
 *     nothing else. A plan that needs a sender, a beneficiary, a statement reference or anything more is left out
 *     rather than sent half-filled — DT One would refuse it after the coins were reserved.
 */

export type TopupService = "airtime" | "data" | "bill";
export type RecipientKind = "mobile_number" | "account_number";

export interface TopupPlan {
  /** DT One's product id */
  id: string;
  name: string;
  service: TopupService;
  /** DT One's subservice name, e.g. "Airtime", "Data", "Electricity" */
  category: string;
  operatorId: string;
  operatorName: string;
  /** ISO 3166-1 alpha-3, as DT One names it */
  countryIso3: string | null;
  /** what the recipient receives, when it is money */
  faceMinor: number | null;
  faceCurrency: string | null;
  /** e.g. "30 days", when DT One gives one */
  validity: string | null;
  description: string | null;
  recipient: RecipientKind;
  wholesaleMinor: number;
  wholesaleCurrency: string;
}

export interface TopupOperator {
  id: string;
  name: string;
  countryIso3: string | null;
  countryName: string | null;
  /** DT One's best match for the number */
  identified: boolean;
}

export const E164 = /^\+[1-9][0-9]{6,14}$/;
/** DT One's account_number: 1–90 characters with at least one that is not a space */
export const ACCOUNT_NUMBER = /^(?=.*\S)[^\u0000-\u001f]{1,90}$/;

const EXTRA_REQUIREMENTS = [
  "required_debit_party_identifier_fields",
  "required_sender_fields",
  "required_beneficiary_fields",
  "required_statement_identifier_fields",
  "required_additional_identifier_fields",
] as const;

const emptyReq = (v: unknown) => v == null || (Array.isArray(v) && v.every((alt) => Array.isArray(alt) && alt.length === 0));

/**
 * Which recipient field a plan needs, or null when it needs something we don't collect. DT One lists alternatives
 * (an array of arrays): any ONE alternative satisfied is enough, so a plan is ours when one alternative is exactly
 * `mobile_number` or exactly `account_number`.
 */
export function recipientFor(p: Record<string, unknown>, fallback: RecipientKind): RecipientKind | null {
  for (const k of EXTRA_REQUIREMENTS) if (!emptyReq(p[k])) return null;
  const credit = p.required_credit_party_identifier_fields;
  if (emptyReq(credit)) return fallback;
  if (!Array.isArray(credit)) return null;
  const alts = credit.filter((a): a is unknown[] => Array.isArray(a)).map((a) => a.filter((x): x is string => typeof x === "string"));
  if (alts.some((a) => a.length === 1 && a[0] === fallback)) return fallback;
  for (const kind of ["mobile_number", "account_number"] as const) if (alts.some((a) => a.length === 1 && a[0] === kind)) return kind;
  return null;
}

export function serviceOf(p: Record<string, unknown>): TopupService | null {
  const svc = (p.service ?? {}) as { id?: unknown; subservice?: { name?: unknown } };
  const sid = Number(svc.id);
  if (sid === 3) return "bill";
  if (sid !== 1) return null;
  const sub = typeof svc.subservice?.name === "string" ? svc.subservice.name.toLowerCase() : "";
  const tags = Array.isArray(p.tags) ? p.tags.filter((t): t is string => typeof t === "string").map((t) => t.toUpperCase()) : [];
  if (sub.includes("airtime") || (tags.includes("AIRTIME") && !tags.includes("DATA"))) return "airtime";
  // Data and Bundles (data with minutes or texts) are both shown under Data
  return "data";
}

function validityText(v: unknown): string | null {
  const o = (v ?? {}) as { quantity?: unknown; unit?: unknown };
  const q = Number(o.quantity);
  if (!Number.isFinite(q) || q <= 0 || typeof o.unit !== "string") return null;
  const unit = o.unit.toLowerCase().replace(/s$/, "");
  return `${q} ${unit}${q === 1 ? "" : "s"}`;
}

/** One DT One product → a plan we can sell, or null when we can't sell it exactly. */
export function parsePlan(p: Record<string, unknown>): TopupPlan | null {
  if (p.type !== "FIXED_VALUE_RECHARGE") return null;
  if (typeof p.id !== "number" && typeof p.id !== "string") return null;
  const id = String(p.id);
  if (!/^\d{1,18}$/.test(id)) return null;
  const service = serviceOf(p);
  if (!service) return null;
  const recipient = recipientFor(p, service === "bill" ? "account_number" : "mobile_number");
  if (!recipient) return null;
  const whole = (((p.prices ?? {}) as { wholesale?: unknown }).wholesale ?? {}) as { amount?: unknown; unit?: unknown };
  const wholesaleMinor = decimalToMinor(whole.amount);
  if (wholesaleMinor === null || wholesaleMinor <= 0 || typeof whole.unit !== "string") return null;
  const op = (p.operator ?? {}) as { id?: unknown; name?: unknown; country?: { iso_code?: unknown } };
  if (typeof op.id !== "number" && typeof op.id !== "string") return null;
  const dest = (p.destination ?? {}) as { amount?: unknown; unit?: unknown; unit_type?: unknown };
  const isMoney = dest.unit_type === "CURRENCY" && typeof dest.unit === "string";
  const sub = ((p.service ?? {}) as { subservice?: { name?: unknown } }).subservice?.name;
  const desc = typeof p.description === "string" ? p.description.trim() : "";
  return {
    id,
    name: String(p.name ?? id).slice(0, 120),
    service,
    category: typeof sub === "string" && sub ? sub.slice(0, 40) : service === "bill" ? "Bill" : service === "airtime" ? "Airtime" : "Data",
    operatorId: String(op.id),
    operatorName: typeof op.name === "string" ? op.name.slice(0, 120) : "Operator",
    countryIso3: typeof op.country?.iso_code === "string" ? op.country.iso_code.toUpperCase() : null,
    faceMinor: isMoney ? decimalToMinor(dest.amount) : null,
    faceCurrency: isMoney ? String(dest.unit).toUpperCase() : null,
    validity: validityText(p.validity),
    description: desc ? desc.slice(0, 300) : null,
    recipient,
    wholesaleMinor,
    wholesaleCurrency: whole.unit.toUpperCase(),
  };
}

export function parseOperators(list: unknown): TopupOperator[] {
  if (!Array.isArray(list)) return [];
  const out: TopupOperator[] = [];
  for (const o of list as Record<string, unknown>[]) {
    if (typeof o?.id !== "number" && typeof o?.id !== "string") continue;
    const c = (o.country ?? {}) as { iso_code?: unknown; name?: unknown };
    out.push({
      id: String(o.id),
      name: typeof o.name === "string" ? o.name.slice(0, 120) : String(o.id),
      countryIso3: typeof c.iso_code === "string" ? c.iso_code.toUpperCase() : null,
      countryName: typeof c.name === "string" ? c.name.slice(0, 80) : null,
      identified: o.identified === true,
    });
  }
  // DT One's best match first, then the rest as it listed them
  return out.sort((a, b) => Number(b.identified) - Number(a.identified));
}

/** A typed phone number → E.164, or null. Spaces, dashes, dots and brackets are dropped; a leading 00 becomes +. */
export function normalizeMobile(raw: string): string | null {
  const s = raw.trim().replace(/[\s().-]/g, "").replace(/^00/, "+");
  return E164.test(s) ? s : null;
}

/*
 * Nigeria only (owner 2026-12-18: "data and airtime top up features should only [be] available to Nigerian users and
 * data, airtime and bills should be billed in naira rate converted from 1 Frenz coin"). Enforced on the server: the
 * lookup takes only +234 numbers, the plan lists only Nigerian plans, and the purchase refuses anything else.
 */
export const TOPUP_COUNTRY = "NGA";
export const NIGERIA_DIAL = "+234";
export const NIGERIA_ONLY = "Airtime, data and bills are for Nigerian numbers and accounts only.";

export const isNigerianMobile = (e164: string) => e164.startsWith(NIGERIA_DIAL);
export const inTopupCountry = (p: { countryIso3: string | null }) => p.countryIso3 === TOPUP_COUNTRY;

/**
 * A coin price in naira (kobo): price in US cents × the kobo-per-dollar rate a naira deposit buys coins at, rounded
 * half up. Integers only (the product stays far below 2^53), so no floating-point money.
 */
export function priceKobo(priceCents: number, koboPerUsd: number | null): number | null {
  if (!koboPerUsd || !Number.isSafeInteger(priceCents) || !Number.isSafeInteger(koboPerUsd) || priceCents < 0 || koboPerUsd <= 0) return null;
  const n = priceCents * koboPerUsd;
  return (n - (n % 100)) / 100 + (n % 100 >= 50 ? 1 : 0);
}
