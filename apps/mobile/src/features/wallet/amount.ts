/** "12.5" → 1250 minor units (FC cents or FGC minor units, 100 a coin); null when it isn't a plain amount. */
export function parseCoinAmount(text: string): number | null {
  const t = text.trim().replace(/,/g, "");
  if (!/^\d{1,9}(\.\d{0,2})?$/.test(t)) return null;
  const [whole, frac = ""] = t.split(".");
  const minor = Number(whole) * 100 + Number((frac + "00").slice(0, 2));
  return minor > 0 ? minor : null;
}
