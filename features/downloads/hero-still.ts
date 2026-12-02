/** Reduce Motion, Data Saver, or a low-memory device: one still frame, nothing moves. Its own tiny module so a page that only needs
 *  this check (the Frenz AI welcome hero) does not pull in the whole landing hero (hero-fx.tsx). */
export function wantsStill(): boolean {
  const nav = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };
  return (
    !!nav.connection?.saveData ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    (typeof nav.deviceMemory === "number" && nav.deviceMemory < 2) ||
    (nav.hardwareConcurrency || 4) <= 2
  );
}
