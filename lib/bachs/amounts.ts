/** Bachs money is a decimal string at two places. Pure, so client-safe code and tests can use it. */

/** "75000.00" / 75000 → 7500000, exactly; null when it is not a plain decimal with at most two places. */
export function bachsMinor(v: unknown): number | null {
  const text = typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : typeof v === "string" ? v.trim() : "";
  const m = /^(\d{1,13})(?:\.(\d{1,2})0*)?$/.exec(text);
  return m ? Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0")) : null;
}
