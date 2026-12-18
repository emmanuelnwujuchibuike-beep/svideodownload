/**
 * Ad campaigns in the app — the website's advertiser menu (`ad_catalog()`, 0196) read the same way, and the same rules
 * for what is for sale. The app can't import lib/ads-platform, so the few rules it needs are copied here and a test
 * reads the website's files to keep them the same (ad-spec.test.ts).
 *
 * Nothing here is a final price: the server re-checks every choice and the database locks the price at submission.
 * The app shows the list price while choosing, then the locked quote before anything is paid.
 *
 * The app sells fixed-length campaigns with one picture. Views-based campaigns, videos, slideshows, several placements
 * and location targeting stay on the website.
 */

export type AdCurrency = "CREDIT" | "USD" | "NGN";

export interface AdFormat {
  code: string;
  name: string;
  description: string | null;
  media_types: string[];
  width: number | null;
  height: number | null;
  min_width: number | null;
  min_height: number | null;
}
export interface AdPlacement {
  code: string;
  name: string;
  description: string | null;
  format_code: string;
}
export interface AdDuration {
  id: string;
  name: string;
  days: number;
}
export interface AdPrice {
  placement_code: string;
  duration_id: string;
  currency: AdCurrency;
  price_minor: number;
}
export interface AdMenu {
  adsEnabled: boolean;
  applicationsOpen: boolean;
  fixedEnabled: boolean;
  currency: AdCurrency;
  formats: AdFormat[];
  placements: AdPlacement[];
  durations: AdDuration[];
  prices: AdPrice[];
}

/** Mirrors lib/ads-platform/offer.ts — never offered to an advertiser (checked by the test). */
export const ADMIN_ONLY_FORMATS: readonly string[] = ["TOP_BANNER"];
export const ADMIN_ONLY_PLACEMENTS: readonly string[] = ["global_top_banner"];
export const BUNDLED_PLACEMENTS: readonly string[] = ["batch_download_reward", "download_completed_interstitial"];
/** Mirrors lib/ads-platform/rules.ts — the server refuses a submission made against another version. */
export const ADVERTISING_RULES_VERSION = "2026-10-07";
export const RULES_CHECKBOX_TEXT =
  "I have read and agree to the Frenzsave Advertising Rules. I confirm that my advertisement and destination URL do not contain scams, malicious links, phishing, deceptive content, privacy violations, or prohibited material.";
/** Mirrors lib/ads-platform/application.ts TEXT_LIMITS. */
export const TEXT_LIMITS = { name: 120, businessName: 120, headline: 90, description: 240 } as const;
/** Mirrors lib/ads-platform/creative-validation.ts IMAGE_MIME_TYPES. */
export const AD_IMAGE_TYPES: readonly string[] = ["image/webp", "image/jpeg", "image/png", "image/avif"];

const num = (v: unknown): number => (typeof v === "number" ? v : Number(v));

/** Validate the catalog. Anything malformed ⇒ null ⇒ nothing is for sale. */
export function parseAdMenu(raw: unknown): AdMenu | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const s = r.settings as Record<string, unknown> | null;
  if (r.v !== 1 || !s || typeof s !== "object") return null;
  for (const k of ["formats", "placements", "durations", "prices"]) if (!Array.isArray(r[k])) return null;
  const currency = s.display_currency;
  if (currency !== "USD" && currency !== "NGN" && currency !== "CREDIT") return null;
  return {
    adsEnabled: s.ads_enabled === true,
    applicationsOpen: s.applications_open === true,
    // absent before 0242 = fixed sales on
    fixedEnabled: s.fixed_enabled !== false,
    currency,
    formats: (r.formats as AdFormat[]).filter((f) => !ADMIN_ONLY_FORMATS.includes(f.code)).map((f) => ({ ...f, media_types: Array.isArray(f.media_types) ? f.media_types : [] })),
    placements: (r.placements as AdPlacement[]).filter((p) => !ADMIN_ONLY_PLACEMENTS.includes(p.code) && !BUNDLED_PLACEMENTS.includes(p.code) && !ADMIN_ONLY_FORMATS.includes(p.format_code)),
    durations: (r.durations as AdDuration[]).map((d) => ({ ...d, days: num(d.days) })),
    prices: (r.prices as AdPrice[]).map((p) => ({ ...p, price_minor: num(p.price_minor) })),
  };
}

export function listPrice(m: AdMenu, placementCode: string, durationId: string): number | null {
  const p = m.prices.find((x) => x.placement_code === placementCode && x.duration_id === durationId && x.currency === m.currency);
  return p ? p.price_minor : null;
}

export function placementsFor(m: AdMenu, formatCode: string): AdPlacement[] {
  return m.placements.filter((p) => p.format_code === formatCode && m.durations.some((d) => listPrice(m, p.code, d.id) !== null));
}

/** Formats the app can sell: on sale, with a placement that has a price, and taking a picture. */
export function appFormats(m: AdMenu): AdFormat[] {
  return m.formats.filter((f) => f.media_types.includes("image") && placementsFor(m, f.code).length > 0);
}

export function durationsFor(m: AdMenu, placementCode: string): AdDuration[] {
  return m.durations.filter((d) => listPrice(m, placementCode, d.id) !== null);
}

/** The lowest list price of a format, for "from $X". */
export function fromPrice(m: AdMenu, formatCode: string): number | null {
  const prices = placementsFor(m, formatCode).flatMap((p) => durationsFor(m, p.code).map((d) => listPrice(m, p.code, d.id) ?? Infinity));
  return prices.length ? Math.min(...prices) : null;
}

/** Can the app sell anything right now, and if not, why. */
export function menuState(m: AdMenu | null): "open" | "closed" | "website_only" | "unavailable" {
  if (!m) return "unavailable";
  if (!m.adsEnabled || !m.applicationsOpen) return "closed";
  if (!m.fixedEnabled || appFormats(m).length === 0) return "website_only";
  return "open";
}

/** Same as the website's formatMoney: USD cents → $12.50, NGN kobo → ₦1,250, credits → 120 credits. */
export function moneyText(minor: number, currency: string): string {
  if (currency === "CREDIT") return `${minor.toLocaleString("en-US")} ${minor === 1 ? "credit" : "credits"}`;
  const major = minor / 100;
  const symbol = currency === "USD" ? "$" : currency === "NGN" ? "₦" : `${currency} `;
  const whole = Number.isInteger(major);
  return `${symbol}${major.toLocaleString("en-US", { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 })}`;
}

/** The strip banner shows only the picture — no description (website: isStripFormat). */
export const isStripFormat = (f: Pick<AdFormat, "width" | "height">) => !f.width && !!f.height;

export function recommendedSize(f: AdFormat): string | null {
  if (isStripFormat(f)) return "an image 32–40 px tall, any width";
  if (!f.min_width || !f.min_height) return null;
  return `at least ${f.min_width} × ${f.min_height}`;
}

/** Website: normalizeDestination. */
export function normalizeLink(raw: string): string {
  const s = raw.trim();
  if (!s) return s;
  return /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`;
}
export function linkHost(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.hostname.replace(/^www\./, "") : null;
  } catch {
    return null;
  }
}

export interface AdForm {
  formatCode: string | null;
  placementCode: string | null;
  durationId: string | null;
  businessName: string;
  name: string;
  headline: string;
  description: string;
  link: string;
}
export const EMPTY_FORM: AdForm = { formatCode: null, placementCode: null, durationId: null, businessName: "", name: "", headline: "", description: "", link: "" };

/** What still stops the details step, in plain words (the server checks again). */
export function detailsProblems(f: AdForm, hasPicture: boolean): string[] {
  const out: string[] = [];
  if (!f.businessName.trim()) out.push("Add your business name.");
  if (!f.name.trim()) out.push("Name your campaign.");
  if (!hasPicture) out.push("Add your ad picture.");
  if (!linkHost(normalizeLink(f.link))) out.push("Add the link people go to (a website address).");
  return out;
}

/** The status a member reads — from the server's status, never guessed (website: dashboard statusLabel). */
export function campaignStatusText(c: { status: string; status_reason: string | null; start_at: string | null }, now = Date.now()): string {
  switch (c.status) {
    case "active":
      return c.start_at && Date.parse(c.start_at) > now ? "Scheduled" : "Live";
    case "paid":
      return "Verifying payment";
    case "validating":
      return "Validating";
    case "payment_processing":
      return "Payment processing";
    case "awaiting_payment":
      return "Ready for payment";
    case "draft":
      return "Draft";
    case "paused":
      return c.status_reason === "advertiser_paused" ? "Paused" : "Paused by Frenzsave";
    case "expired":
      return c.status_reason?.startsWith("delivery_") ? "Ended short of target" : "Expired";
    case "completed":
      return "Target reached";
    case "rejected":
      return "Failed checks";
    case "removed":
      return "Blocked";
    default:
      return c.status;
  }
}

/** Website: campaign-detail — a live campaign can be paused, and one the advertiser paused can be resumed. */
export function pauseAction(c: { status: string; status_reason: string | null }): "pause" | "resume" | null {
  if (c.status === "active") return "pause";
  if (c.status === "paused" && c.status_reason === "advertiser_paused") return "resume";
  return null;
}

/** The payment states (lib/ads-platform/payment-server.ts PaymentView) in plain words; `done` stops the polling. */
export const PAYMENT_TEXT: Record<string, { label: string; done: boolean }> = {
  verifying: { label: "Confirming your payment…", done: false },
  paid: { label: "Paid — getting your ad ready…", done: false },
  activating: { label: "Paid — getting your ad ready…", done: false },
  live: { label: "Your ad is live", done: true },
  review: { label: "Paid — your ad is being reviewed", done: true },
  failed: { label: "The payment didn't go through. Nothing was taken.", done: true },
  cancelled: { label: "The payment was cancelled.", done: true },
  expired: { label: "The payment session ran out.", done: true },
  refunded: { label: "This payment was refunded.", done: true },
  chargeback: { label: "This payment was disputed.", done: true },
};
export const PAYMENT_POLL_MS = 3000;
export const PAYMENT_POLL_LIMIT = 20;
