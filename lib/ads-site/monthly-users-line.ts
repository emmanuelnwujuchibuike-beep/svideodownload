/**
 * "Over ___ users monthly" (owner, 2026-12-05) — the parts the admin editor (a client component) shares with the server:
 * no database here. The stored number is read and written by lib/ads-site/monthly-users.ts.
 */
export const MONTHLY_USERS_KEY = "ecosystem_monthly_users";
export const MONTHLY_USERS_MAX = 10_000_000_000;

/** A stored value, cleaned: a whole number from 0 up to the cap, or 0. */
export function cleanMonthlyUsers(raw: unknown): number {
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw.replace(/[,\s]/g, "")) : NaN;
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(MONTHLY_USERS_MAX, Math.floor(n));
}

/** The line as the page shows it, or null when no number is set (0 — never a made-up figure). */
export function monthlyUsersLine(n: number): string | null {
  return n > 0 ? `Over ${n.toLocaleString("en-US")} users monthly` : null;
}
