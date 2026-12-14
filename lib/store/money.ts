/**
 * Decimal-safe money for the store. Everything is integer minor units (cents, kobo); a supplier's decimal is parsed
 * EXACTLY from its text (never through a float multiply), and anything with more places than the currency has is
 * refused rather than rounded.
 */

/** "10.11" / 10.11 / "500000" → integer minor units at `places` decimals; null when not a plain non-negative decimal. */
export function decimalToMinor(v: unknown, places = 2): number | null {
  const text = typeof v === "number" ? (Number.isFinite(v) && v >= 0 ? v.toFixed(Math.min(places + 4, 10)) : "") : typeof v === "string" ? v.trim() : "";
  const m = /^(\d{1,13})(?:\.(\d+))?$/.exec(text);
  if (!m) return null;
  const frac = (m[2] ?? "").replace(/0+$/, "");
  if (frac.length > places) return null;
  const out = Number(m[1]) * 10 ** places + Number(frac.padEnd(places, "0") || "0");
  return Number.isSafeInteger(out) ? out : null;
}

/** A non-negative safe integer, or null. */
export function wholeMinor(v: unknown): number | null {
  const n = typeof v === "string" && /^\d{1,15}$/.test(v.trim()) ? Number(v.trim()) : v;
  return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : null;
}

/** US cents worth `minor` units of `currency` at `perUsd` units per dollar (rounded UP: a cost is never understated). */
export function minorToUsdCents(minor: number, currency: string, perUsd: number | null): number | null {
  if (currency.toUpperCase() === "USD") return minor;
  if (!perUsd || !Number.isFinite(perUsd) || perUsd <= 0) return null;
  // `minor` is in the currency's minor units (2 places assumed for NGN), perUsd in whole units per dollar
  return Math.ceil(minor / perUsd);
}

export function usdLabel(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const a = Math.abs(cents);
  return `${sign}$${Math.floor(a / 100).toLocaleString("en-US")}.${String(a % 100).padStart(2, "0")}`;
}

export function minorLabel(minor: number, currency: string): string {
  const cur = currency.toUpperCase();
  const sym = cur === "USD" ? "$" : cur === "NGN" ? "₦" : `${cur} `;
  const sign = minor < 0 ? "-" : "";
  const a = Math.abs(minor);
  return `${sign}${sym}${Math.floor(a / 100).toLocaleString("en-US")}.${String(a % 100).padStart(2, "0")}`;
}

/**
 * The automatic retail price (0352/0353, owner 2026-12-14: "earn $1 on every subscription from the store"): the
 * wholesale cost in US cents, plus the supplier's margin in basis points (0 by default), rounded UP, plus the flat
 * profit per sale (markupCents, 100 by default). Null when the cost can't be converted exactly (no market rate for a
 * non-dollar cost) — such a product is not sold rather than priced by a guess.
 */
export function autoPriceCents(wholesaleMinor: number | null, wholesaleCurrency: string | null, perUsd: number | null, marginBps: number, markupCents = 0): number | null {
  if (wholesaleMinor === null || wholesaleMinor <= 0 || !wholesaleCurrency) return null;
  const cost = minorToUsdCents(wholesaleMinor, wholesaleCurrency, perUsd);
  if (cost === null || cost <= 0) return null;
  const m = Math.min(Math.max(0, Math.trunc(marginBps)), 10_000);
  const flat = Math.min(Math.max(0, Math.trunc(markupCents)), 100_000);
  return Math.ceil((cost * (10_000 + m)) / 10_000) + flat;
}
