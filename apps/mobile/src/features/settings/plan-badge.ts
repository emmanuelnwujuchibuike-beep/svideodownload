/** The plan-badge switch's reading of the stored 0366 audience: anything but "nobody" is on (the default is everyone). */
export function planBadgeOn(stored: unknown): boolean {
  return stored !== "nobody";
}
