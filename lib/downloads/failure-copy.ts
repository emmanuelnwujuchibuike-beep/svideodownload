/**
 * The two sentences a member reads when a link cannot be served.
 *
 * ── Owner, 2026-09-13 ───────────────────────────────────────────────────────
 *
 *   "I don't like this kind of error message that says couldn't fetch this
 *    video may be private or regional locked, it should be: oops looks like
 *    your link can not be served at the moment, try again later or upgrade to
 *    pro to download all restricted videos."
 *
 *   "I want failed error 502 download shows this error message instead:
 *    error 502 failed, upgrade to pro to download all restricted videos."
 *
 * Both live here, and nowhere else, because the metadata route (server) and
 * the download card (client) each used to carry their own sentence and the
 * two had drifted — the route said "may be private, region-locked… Instagram,
 * Facebook need cookies", the card said "HTTP 502". One file, two constants,
 * imported by both. No logic, so it is safe on either side of the network.
 *
 * ⚠️ What "upgrade to Pro" promises here is a PRODUCT decision, not something
 * the pipeline enforces today: `server/extractors/index.ts` runs the same
 * direct → yt-dlp → proxy chain for every plan. Keep that in mind before
 * gating anything on this sentence.
 */

/** Metadata could not be extracted — the link failed every extractor. */
export const LINK_NOT_SERVABLE_MESSAGE =
  "Oops — looks like your link can't be served at the moment. Try again later, or upgrade to Pro to download all restricted videos.";

/** The download request itself answered 502, after the automatic retries. */
export const DOWNLOAD_502_MESSAGE =
  "Error 502: download failed. Upgrade to Pro to download all restricted videos.";

/**
 * EVERY OTHER download failure (owner, 2026-10-04: "make all download errors
 * message, says upgrade to pro, pro downloads all restricted videos").
 *
 * 502 and the extraction refusal already carried the line; three paths did not,
 * and they are the ones a member actually hits most:
 *
 *   · the retry toast, which said only "Download failed — tap retry"
 *   · the status fallback, which said "HTTP 403" / "HTTP 500"
 *   · any response with no readable body
 *
 * "HTTP 403" is the worst of them: it reads as the site being broken, when the
 * usual cause is a platform refusing US — exactly the case the Pro line is about.
 *
 * 🔴 NOT used for the daily-limit (429) branch, deliberately. A quota is not a
 * restriction: that path already names the real reason and offers an upgrade
 * button, and telling somebody who has hit their cap that Pro "downloads all
 * restricted videos" answers a question they did not ask while hiding the one
 * they did.
 */
export const DOWNLOAD_FAILED_MESSAGE =
  "Download failed. Upgrade to Pro to download all restricted videos.";

/**
 * The same failure, for someone who must NOT be told to upgrade (owner, 2026-12-01: "This error shouldn't show …
 * upgrade to pro on a user that is already in pro or business plan").
 *
 * `pitch` is true only when the visitor is KNOWN to be on the free plan (signed out, or /api/me answered "free").
 * A paying member — or a member whose plan has not loaded yet — gets the sentence without the Pro line, so a paid
 * account is never asked to buy what it already has. The three sentences above map to fixed paid wordings; any
 * other text carrying the line (e.g. the worker's copy of the extraction sentence) has it removed.
 */
const PAID_WORDING: Record<string, string> = {
  [LINK_NOT_SERVABLE_MESSAGE]: "Oops — looks like your link can't be served at the moment. Please try again later.",
  [DOWNLOAD_502_MESSAGE]: "Error 502: download failed. Please try again.",
  [DOWNLOAD_FAILED_MESSAGE]: "Download failed. Please try again.",
};

export function failureCopyFor(message: string, pitch: boolean): string {
  if (pitch) return message;
  const fixed = PAID_WORDING[message];
  if (fixed) return fixed;
  const stripped = message
    .replace(/,?\s*or upgrade to Pro to download all restricted videos\.?/i, ".")
    .replace(/\s*Upgrade to Pro to download all restricted videos\.?/i, "")
    .replace(/\.\.$/, ".")
    .trim();
  return stripped || message;
}

/**
 * The sentence for a failed download response, given its status.
 *
 * One function so the client cannot grow a fourth phrasing — the drift this
 * file was created to end.
 */
export function downloadFailureMessage(status: number): string {
  if (status === 502) return DOWNLOAD_502_MESSAGE;
  return DOWNLOAD_FAILED_MESSAGE;
}
