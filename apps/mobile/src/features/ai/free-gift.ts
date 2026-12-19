/**
 * The free-creation gift on Frenz AI's tools (owner 2026-12-19: "Free is not always and are set by admin and there is
 * currently no free. Free should show a gift icon that animates and when tapped it should show the description").
 *
 * The gift shows ONLY when the server says this member has a free creation right now — never a standing promise.
 * Pure: which tools, the words, and whether to show it from the server's answers.
 */
import type { AiQuoteAnswer, LipSyncQuoteAnswer, VoiceCloneConfigView } from "@frenzsave/sdk";

export type FreeGiftKind = "video" | "voice" | "lipSync";

export const FREE_GIFT_TITLE = "You have a free AI creation available";
export const FREE_NOT_ALWAYS = "Free creations are set by Frenz and aren't always available — voice cloning, lip sync and the other tools aren't always free.";

/** The description shown when the gift is tapped. `seconds`/`resolution` are the server's free-video rules. */
export function freeGiftText(kind: FreeGiftKind, opts: { remaining?: number | null } = {}): { title: string; body: string } {
  const what =
    kind === "video"
      ? "Your next video can be free: 3 seconds at 720p, no sound."
      : kind === "voice"
        ? opts.remaining && opts.remaining > 1
          ? `You can clone ${opts.remaining} voices free this month.`
          : "Your next voice clone is free."
        : "Your next lip sync is free.";
  return { title: FREE_GIFT_TITLE, body: `${what} ${FREE_NOT_ALWAYS}` };
}

/** Text / Image to Video: the server says the member has a free video left (whatever these settings are). */
export function videoFreeAvailable(a: AiQuoteAnswer | null): boolean {
  return !!(a && a.ok && a.complimentary?.available);
}
/** Voice clone: a free voice is left this month and the next one costs nothing. */
export function voiceFreeAvailable(cfg: VoiceCloneConfigView | null): boolean {
  return !!cfg && cfg.available && cfg.config.enabled && cfg.free.remaining > 0 && cfg.quote.totalCents === 0;
}
/** Lip sync: the server's quote says this one is complimentary. */
export function lipSyncFreeAvailable(q: LipSyncQuoteAnswer | null): boolean {
  return !!q?.billing.complimentary;
}
