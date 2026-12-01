/** The UTC week a moment falls in, named by its Monday (e.g. "2026-11-30"). Shared by the server's weekly download
 *  counter (lib/rate-limit.ts) and the device's remembered limit (features/downloads/limit-state.ts). */
export function utcWeekOf(at = new Date()): string {
  const d = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
  const back = (d.getUTCDay() + 6) % 7; // days since Monday
  d.setUTCDate(d.getUTCDate() - back);
  return d.toISOString().slice(0, 10);
}
