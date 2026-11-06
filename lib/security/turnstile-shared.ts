/**
 * Cloudflare Turnstile: what the browser widget and the server check share (owner, 2026-11-06). Client-safe.
 */

/** The `action` each widget declares, so a token minted on one form cannot be spent on another. */
export type TurnstileAction = "email_code" | "admin_login" | "admin_reauth" | "admin_reset";

/** Why the browser could not get a token. */
export type TurnstileProblem = "blocked" | "failed" | "timeout" | "unsupported";

/** Plain words for each, written for the visitor, never naming an internal error. */
export function turnstileMessage(p: TurnstileProblem): string {
  switch (p) {
    case "blocked":
      return "Your browser blocked our security check. Turn off any content blocker for frenzsave.com, or try another browser, then try again.";
    case "unsupported":
      return "This browser can't run our security check. Please update it or use another browser.";
    case "timeout":
      return "The security check is taking too long. Check your connection and try again.";
    case "failed":
      return "We couldn't confirm you're a person. Please try again.";
  }
}

/** The body field every protected route reads the token from. */
export const TURNSTILE_FIELD = "turnstileToken";
