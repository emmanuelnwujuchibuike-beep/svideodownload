/** Token-wise name match, order and case ignored: every word of the shorter name must appear in the other. */
export function sameAccountHolder(a: string, b: string): boolean {
  const words = (s: string) => s.toUpperCase().replace(/[^A-Z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 1);
  const x = words(a);
  const y = words(b);
  if (!x.length || !y.length) return false;
  const [short, long] = x.length <= y.length ? [x, new Set(y)] : [y, new Set(x)];
  return short.every((w) => long.has(w));
}
