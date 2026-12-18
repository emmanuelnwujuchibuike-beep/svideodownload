/**
 * The chat options sheet's choices, each the website's own (features/social/thread-options-sheet.tsx and
 * report-sheet.tsx; options-spec.test.ts reads those files and fails if they drift).
 */

/** Disappearing messages: the website's Off / 24 hours / 7 days / 30 days. A custom period set there is shown as its days. */
export const DISAPPEAR_CHOICES: { label: string; seconds: number | null }[] = [
  { label: "Off", seconds: null },
  { label: "24 hours", seconds: 86_400 },
  { label: "7 days", seconds: 604_800 },
  { label: "30 days", seconds: 2_592_000 },
];

/** "Off", "24 hours", … or, for a custom period, "12 days". */
export function disappearLabel(seconds: number | null): string {
  const hit = DISAPPEAR_CHOICES.find((c) => c.seconds === seconds);
  if (hit) return hit.label;
  const days = Math.round((seconds ?? 0) / 86_400);
  return days >= 1 ? `${days} day${days === 1 ? "" : "s"}` : `${Math.max(1, Math.round((seconds ?? 0) / 3600))} hours`;
}

/** Why a member is reported (the website's report sheet). */
export const REPORT_REASONS = ["Copyright / DMCA", "Inappropriate", "Spam", "Harassment", "Other"] as const;
