/**
 * Frenz AI · Lip Sync in the app — the website's flow (features/ai/lip-sync/use-lip-sync-workspace.ts): a video, then
 * what they should say (typed, or an audio file), the server's quote, then create → upload → start. Pure rules here.
 * On iPhone nothing is spent (App Store 3.1.1, lib/ai/ios-rule.ts): only a free (complimentary) lip sync starts.
 */
import type { LipSyncQuoteAnswer } from "@frenzsave/sdk";

import { freeOnly } from "./video-rules";

export const IOS_LIP_SYNC_LINE = "On iPhone, Frenz AI makes your free lip sync only.";

export type Span = { selectedMs: number; trim: { startMs: number; endMs: number } | null; problem: string | null };

/** How much of the video is used: all of it, or the first `maxSec` seconds of a longer one. */
export function lipSyncSpan(durationMs: number, maxSec: number, minSec: number): Span {
  const max = Math.round(maxSec * 1000);
  const min = Math.round(minSec * 1000);
  const d = Math.max(0, Math.round(durationMs));
  if (d < min) return { selectedMs: d, trim: null, problem: `Use a video at least ${minSec} seconds long.` };
  if (d > max) return { selectedMs: max, trim: { startMs: 0, endMs: max }, problem: null };
  return { selectedMs: d, trim: null, problem: null };
}

export function canStartLipSync(os: string, a: LipSyncQuoteAnswer | null): boolean {
  if (!a) return false;
  return freeOnly(os) ? a.billing.complimentary : true;
}

/** The line under Generate: free, the credits (never on iPhone), or why it can't run here. */
export function lipSyncPriceLine(a: LipSyncQuoteAnswer | null, os: string): string | null {
  if (!a) return null;
  if (a.billing.complimentary) return "Free — your complimentary lip sync";
  if (freeOnly(os)) return a.billing.reason ?? "Your free lip sync has been used.";
  return typeof a.quote.credits === "number" ? `${a.quote.credits} credits` : null;
}
