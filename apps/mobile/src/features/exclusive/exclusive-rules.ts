/**
 * Exclusive in the app — the rules, kept apart from the screens so they are tested.
 *
 * Exclusive is specially made content people pay for: AI movies, series, lessons, behind the scenes. It is not
 * "adult content". Frenz is 18+ (members confirm their age once, after signing in). A post its creator labels Mature
 * (suggestive, violent or strong language) stays hidden until the member turns "Show mature content" on. Sexually
 * explicit content is never allowed, Mature or not (owner, 2026-10-18; confirmed 2026-12-19).
 *
 * On iPhone the Mature switch lives on the website only, and Exclusive is never sold in the iPhone app.
 */
import { FrenzsaveError, type AgeState, type ExclusiveDiscoverCreator } from "@frenzsave/sdk";

export const EXCLUSIVE_ABOUT = "Specially made content from creators — AI movies, series, lessons and more.";
export const MATURE_ABOUT = "Posts labelled Mature are suggestive, violent or use strong language. They stay hidden until you turn them on. Frenz never allows sexually explicit content.";
export const MATURE_WEB_NOTE = "On iPhone, turn this on at frenzsave.com in Account → Personalization. It applies here straight away.";

/** The oldest year of birth the check accepts (the server checks again). */
export const DOB_MIN_YEAR = 1900;

/** "YYYY-MM-DD" from what was typed, or null when it isn't a real past date. */
export function dobIso(day: string, month: string, year: string, now = new Date()): string | null {
  if (!/^\d{1,2}$/.test(day.trim()) || !/^\d{1,2}$/.test(month.trim()) || !/^\d{4}$/.test(year.trim())) return null;
  const d = Number(day);
  const m = Number(month);
  const y = Number(year);
  if (y < DOB_MIN_YEAR || m < 1 || m > 12 || d < 1) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  // 31 February rolls into March: not a real date
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  if (date.getTime() > now.getTime()) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Who must answer the age screen before using the app: anyone not known to be an adult. */
export function needsAgeScreen(age: AgeState | null): boolean {
  return !!age && age.status !== "adult";
}

/** The Mature switch is in the app on Android only; on iPhone it is on the website. */
export function matureSwitchInApp(os: string): boolean {
  return os !== "ios";
}

/** Exclusive is never sold in the iPhone app (no purchase, no price, no link out to pay). */
export function sellsInApp(os: string): boolean {
  return os !== "ios";
}

export type OpenRefusal = "age" | "mature" | "locked" | "signin" | "other";

/** Why opening an Exclusive post was refused (the server's own code, never guessed from the words). */
export function openRefusal(e: unknown): OpenRefusal {
  if (!(e instanceof FrenzsaveError)) return "other";
  const code = (e.details as { code?: unknown } | undefined)?.code;
  if (code === "age_required") return "age";
  if (code === "mature_off") return "mature";
  if (e.status === 401) return "signin";
  if (e.status === 403 || e.status === 404) return "locked";
  return "other";
}

/** "$5.50 / 30 days" in US dollars from integer cents — no floating point on money. */
export function usdText(cents: number): string {
  const c = Math.max(0, Math.trunc(cents));
  const whole = Math.trunc(c / 100);
  const rest = c % 100;
  return `$${whole.toLocaleString("en-US")}${rest ? `.${String(rest).padStart(2, "0")}` : ""}`;
}

/** What a discover card says about the price: inquiry, the server's total, or nothing on iPhone. */
export function priceLine(c: Pick<ExclusiveDiscoverCreator, "inquiry" | "totalCents" | "periodDays">, os: string): string | null {
  if (c.inquiry) return "Price on inquiry";
  if (!sellsInApp(os)) return null;
  return `${usdText(c.totalCents)} / ${c.periodDays} days`;
}
