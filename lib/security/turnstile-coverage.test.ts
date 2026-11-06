import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * The bot check covers EVERY door (owner, 2026-11-06). Once captcha is switched on in Supabase, an auth call Supabase
 * captcha-checks that carries no token is refused, which would lock people out. And a route that mints accounts or codes
 * with the service key is never checked by Supabase at all, so it must check the token itself. This file finds every such
 * call in the codebase and holds each one to one of the two rules. A new sign-in form that forgets the token fails here,
 * not in production.
 */

const ROOT = process.cwd();
const src = (f: string) => readFileSync(join(ROOT, f), "utf8");

/** The auth-js calls Supabase captcha-checks: sign-up, password sign-in, OTP and magic link, recovery, resend, anonymous. */
const GUARDED = /\.auth\.(signUp|signInWithPassword|signInWithOtp|resetPasswordForEmail|signInAnonymously|resend)\(/g;
/** Clients whose calls Supabase does not captcha-check, because they go out with the service key. */
const CHECKED_CLIENTS = /(createAuthCheckClient|createRecoveryClient)\(/;

/** Every guarded call in a file that is neither carrying a token nor behind this file's own verifyTurnstile. */
export function unprotectedAuthCalls(code: string): string[] {
  const out: string[] = [];
  const verifiesItself = /verifyTurnstile\(/.test(code);
  for (const m of code.matchAll(GUARDED)) {
    const at = m.index ?? 0;
    const call = code.slice(at, at + 400);
    if (/captchaToken/.test(call.slice(0, call.indexOf(";") === -1 ? 400 : call.indexOf(";")))) continue;
    // the receiver: `createAuthCheckClient().auth…` directly, or a name bound to one of the checked clients
    const before = code.slice(Math.max(0, at - 80), at);
    const direct = CHECKED_CLIENTS.test(before.slice(-30));
    const name = /([A-Za-z_$][\w$]*)\s*$/.exec(before)?.[1];
    const bound = !!name && new RegExp(`(const|let)\\s+${name}\\s*=\\s*(await\\s+)?(createAuthCheckClient|createRecoveryClient)\\(`).test(code);
    if (verifiesItself && (direct || bound)) continue;
    out.push(`${m[1]} at ${code.slice(0, at).split("\n").length}`);
  }
  return out;
}

function sourceFiles(): string[] {
  const files: string[] = [];
  const walk = (d: string) => {
    for (const e of readdirSync(join(ROOT, d), { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (e.name !== "node_modules" && !e.name.startsWith(".")) walk(`${d}/${e.name}`);
      } else if (/\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) files.push(`${d}/${e.name}`);
    }
  };
  for (const d of ["app", "features", "lib", "components"]) walk(d);
  return files;
}

describe("every captcha-checked auth call carries a token or is checked by its own route", () => {
  it("finds none uncovered across app, features, lib and components", () => {
    const misses: string[] = [];
    let seen = 0;
    for (const f of sourceFiles()) {
      const code = src(f);
      seen += [...code.matchAll(GUARDED)].length;
      for (const miss of unprotectedAuthCalls(code)) misses.push(`${f}: ${miss}`);
    }
    expect(misses).toEqual([]);
    // the scan really scanned: the member password sign-in and the three admin routes
    expect(seen).toBeGreaterThanOrEqual(4);
  });

  it("teeth: a call with no token on an ordinary client is caught", () => {
    expect(unprotectedAuthCalls(`const { error } = await supabase.auth.signUp({ email, password });`)).toHaveLength(1);
    expect(unprotectedAuthCalls(`await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo } });`)).toHaveLength(1);
  });

  it("teeth: verifyTurnstile in the file does not excuse a call on the ordinary cookie client", () => {
    const code = `await verifyTurnstile(t, { action: "admin_login" });\nconst supabase = await createClient();\nawait supabase.auth.signInWithPassword({ email, password });`;
    expect(unprotectedAuthCalls(code)).toHaveLength(1);
  });

  it("teeth: a service-key client with no verifyTurnstile in its route is caught", () => {
    expect(unprotectedAuthCalls(`const check = createAuthCheckClient();\nawait check.auth.signInWithPassword({ email, password });`)).toHaveLength(1);
  });

  it("the two allowed shapes pass", () => {
    expect(unprotectedAuthCalls(`await supabase.auth.signInWithPassword({ email, password, options: { captchaToken } });`)).toEqual([]);
    expect(unprotectedAuthCalls(`await verifyTurnstile(t, o);\nconst check = createAuthCheckClient();\nawait check.auth.signInWithPassword({ email, password });`)).toEqual([]);
    expect(unprotectedAuthCalls(`await verifyTurnstile(t, o);\nconst supabase = await createRecoveryClient();\nawait supabase.auth.resetPasswordForEmail(email, {});`)).toEqual([]);
  });
});

/** `first` happens before every one of `then` in the code (comments included is fine: each name is distinctive). */
const before = (code: string, first: string, ...then: string[]) => then.every((t) => code.indexOf(first) > -1 && code.indexOf(t) > code.indexOf(first));

describe("the routes Supabase never checks verify the token themselves, before anything happens", () => {
  it("/api/auth/otp checks it before creating an account or minting a code", () => {
    const otp = src("app/api/auth/otp/route.ts");
    expect(otp).toMatch(/verifyTurnstile\(parsed\.data\.turnstileToken, \{ action: "email_code"/);
    expect(before(otp, "verifyTurnstile(", "admin.auth.admin.generateLink", "admin.auth.admin.createUser", "sendOtpEmail(email")).toBe(true);
    // after the rate limits, so a flood never reaches Cloudflare
    expect(before(otp, "otpLimiter.limit", "verifyTurnstile(")).toBe(true);
  });

  it("teeth: the order check fails when the code is minted first", () => {
    expect(before(`admin.auth.admin.generateLink(); verifyTurnstile(`, "verifyTurnstile(", "admin.auth.admin.generateLink")).toBe(false);
  });

  it("each admin route checks its own action, after the throttle and before the password or the email", () => {
    const cases: [string, string, string][] = [
      ["app/api/admin/auth/login/route.ts", "admin_login", ".auth.signInWithPassword("],
      ["app/api/admin/auth/reauth/route.ts", "admin_reauth", ".auth.signInWithPassword("],
      ["app/api/admin/auth/forgot-password/route.ts", "admin_reset", ".auth.resetPasswordForEmail("],
    ];
    for (const [file, action, call] of cases) {
      const code = src(file);
      expect(code, file).toContain(`verifyTurnstile(turnstileToken, { action: "${action}", ip })`);
      expect(before(code, "checkLoginAllowed(", "verifyTurnstile("), file).toBe(true);
      expect(code.lastIndexOf("verifyTurnstile("), file).toBeLessThan(code.lastIndexOf(call));
    }
  });
});

describe("each form asks for the action its route checks", () => {
  it("form ↔ route actions agree", () => {
    const pairs: [string, string][] = [
      ["features/auth/auth-panel.tsx", "email_code"],
      ["features/admin/admin-login-form.tsx", "admin_login"],
      ["features/admin/reauth-prompt.tsx", "admin_reauth"],
      ["features/admin/admin-password-forms.tsx", "admin_reset"],
    ];
    for (const [file, action] of pairs) expect(src(file), file).toContain(`useTurnstile("${action}")`);
  });
});

describe("cost: Cloudflare's script loads only where a widget is on screen", () => {
  it("exactly one file fetches the script, and only from an effect once its slot exists", () => {
    const hits = sourceFiles().filter((f) => src(f).includes("challenges.cloudflare.com/turnstile/v0/api.js"));
    expect(hits).toEqual(["features/auth/turnstile.tsx"]);
    const t = src("features/auth/turnstile.tsx");
    expect(t).toContain("if (!TURNSTILE_ON || !el) return;");
    expect(t).not.toMatch(/setInterval|requestAnimationFrame/);
  });

  it("/login's first screen carries no widget: it mounts from the email step", () => {
    expect(src("features/auth/auth-panel.tsx")).toContain(`{view !== "choices" ? human.slot : null}`);
  });
});
