/**
 * The one check for a "?next=" destination after signing in (2026-10-11).
 *
 * Before this, /login, /login/mfa-challenge, the auth callback and the auth panel
 * all used `next` as given. `/login?next=@evil.com` made the callback redirect to
 * `https://frenzsave.com@evil.com` — which a browser reads as the host evil.com —
 * and `?next=https://evil.com` went straight there from the login page. An open
 * redirect behind a real sign-in page is a phishing tool.
 *
 * Only a same-site PATH is accepted: it starts with a single "/", never "//" or
 * "/\" (both mean another host to a browser), carries no control characters or
 * backslashes, and is a sensible length. Anything else falls back.
 */
// owner 2026-12-01: a member lands on their own PROFILE (/me), not the feed, when nothing else was asked for
export function safeNext(raw: string | null | undefined, fallback = "/me"): string {
  if (typeof raw !== "string") return fallback;
  const v = raw.trim();
  if (!v || v.length > 512) return fallback;
  if (!v.startsWith("/") || v.startsWith("//") || v.startsWith("/\\")) return fallback;
  if (/[\\\u0000-\u001f\u007f]/.test(v)) return fallback;
  // a path the URL parser keeps on our own host, and nothing else
  try {
    const u = new URL(v, "https://frenzsave.invalid");
    if (u.host !== "frenzsave.invalid") return fallback;
    return `${u.pathname}${u.search}${u.hash}`;
  } catch {
    return fallback;
  }
}

/**
 * WHERE A SIGN-IN LANDS (owner 2026-12-01: "sign in / login should land on the profile page — only entering the app or
 * website already signed in, or as anonymous, lands on the download / landing page").
 *
 * Always the member's own profile (/me) — unless the sign-in was asked for to finish a TASK (the free trial, a checkout,
 * a page that needed an account), which it then returns to. The feed and the landing are never a sign-in's destination:
 * an old "?next=/home" (or "/", "/feed", "/downloads") from any link means "nothing particular", so it is the profile.
 */
const NOT_A_TASK = new Set(["/", "/home", "/feed", "/downloads", "/login", "/signup", "/welcome"]);

export function afterSignIn(raw: string | null | undefined): string {
  const dest = safeNext(raw, "/me");
  const path = dest.split(/[?#]/)[0] || "/";
  return NOT_A_TASK.has(path) ? "/me" : dest;
}
