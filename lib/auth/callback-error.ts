/**
 * /auth/callback sends a sign-in that didn't finish back here with
 * ?error=callback (&reason=…). Say so in plain words instead of showing the
 * page as if nothing happened. Our own fixed text only — never the raw reason.
 */
export function callbackError(error?: string, reason?: string): string | null {
  if (error !== "callback") return null;
  const r = (reason ?? "").toLowerCase();
  if (r.includes("access_denied") || r.includes("denied") || r.includes("cancel")) {
    return "Sign-in was cancelled. Choose an option to try again.";
  }
  // X lets people hide their email; without one Supabase refuses the sign-in
  // (no duplicate, email-less account) — tell them what to do instead.
  // Supabase: "Error getting user email from external provider". Not "Email link is invalid or has expired".
  if (r.includes("email") && r.includes("provider")) {
    return "Your X account didn't share an email address, so we can't match it to a Frenz account. Continue with Google or email instead.";
  }
  if (r.includes("expired") || r.includes("invalid")) {
    return "That sign-in link has expired. Please sign in again.";
  }
  return "Sign-in didn't finish. Please try again.";
}
