import { describe, expect, it, vi } from "vitest";

import { turnstileEnforced, verifyTurnstile } from "./turnstile";
import { turnstileMessage } from "./turnstile-shared";

/** A fake siteverify: records what it was sent, answers what it is told. */
function cloudflare(answer: unknown, status = 200) {
  const sent: { url: string; form: URLSearchParams }[] = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: String(url), form: new URLSearchParams(String(init?.body ?? "")) });
    return new Response(JSON.stringify(answer), { status });
  }) as unknown as typeof fetch;
  return { fetchImpl, sent };
}

const ON = { TURNSTILE_SECRET_KEY: "secret-123" } as unknown as NodeJS.ProcessEnv;
const OFF = {} as unknown as NodeJS.ProcessEnv;

describe("verifyTurnstile — switched by configuration", () => {
  it("passes everything, and asks nobody, while no secret is set", async () => {
    const cf = cloudflare({ success: false });
    expect(await verifyTurnstile(undefined, { action: "email_code", env: OFF, fetchImpl: cf.fetchImpl })).toEqual({ ok: true, skipped: "disabled" });
    expect(cf.sent).toHaveLength(0);
    expect(turnstileEnforced(OFF)).toBe(false);
    expect(turnstileEnforced({ TURNSTILE_SECRET_KEY: "   " } as unknown as NodeJS.ProcessEnv)).toBe(false);
    expect(turnstileEnforced(ON)).toBe(true);
  });
});

describe("verifyTurnstile — enforced", () => {
  it("refuses a missing, empty or oversized token without asking Cloudflare", async () => {
    const cf = cloudflare({ success: true });
    for (const t of [undefined, null, "", "   ", 42, "x".repeat(2049)]) {
      expect(await verifyTurnstile(t, { action: "email_code", env: ON, fetchImpl: cf.fetchImpl }), String(t).slice(0, 10)).toEqual({ ok: false, reason: "missing" });
    }
    expect(cf.sent).toHaveLength(0);
  });

  it("accepts a token Cloudflare confirms, sending the secret, the token, the visitor's IP and an idempotency key", async () => {
    const cf = cloudflare({ success: true, action: "admin_login" });
    expect(await verifyTurnstile(" tok ", { action: "admin_login", ip: "102.89.4.7", env: ON, fetchImpl: cf.fetchImpl })).toEqual({ ok: true });
    expect(cf.sent).toHaveLength(1);
    const { url, form } = cf.sent[0]!;
    expect(url).toBe("https://challenges.cloudflare.com/turnstile/v0/siteverify");
    expect(form.get("secret")).toBe("secret-123");
    expect(form.get("response")).toBe("tok");
    expect(form.get("remoteip")).toBe("102.89.4.7");
    expect(form.get("idempotency_key")).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("🔴 refuses a token Cloudflare rejects (teeth: a check that ignored `success` would let this through)", async () => {
    const cf = cloudflare({ success: false, "error-codes": ["invalid-input-response"] });
    expect(await verifyTurnstile("forged", { action: "email_code", env: ON, fetchImpl: cf.fetchImpl })).toEqual({ ok: false, reason: "invalid" });
    const reused = cloudflare({ success: false, "error-codes": ["timeout-or-duplicate"] });
    expect(await verifyTurnstile("used-once", { action: "email_code", env: ON, fetchImpl: reused.fetchImpl })).toEqual({ ok: false, reason: "invalid" });
  });

  it("refuses a token minted on another form; Cloudflare's test keys (empty action) still pass", async () => {
    const other = cloudflare({ success: true, action: "email_code" });
    expect(await verifyTurnstile("t", { action: "admin_login", env: ON, fetchImpl: other.fetchImpl })).toEqual({ ok: false, reason: "action" });
    const test = cloudflare({ success: true, action: "" });
    expect(await verifyTurnstile("XXXX.DUMMY.TOKEN.XXXX", { action: "admin_login", env: ON, fetchImpl: test.fetchImpl })).toEqual({ ok: true });
  });

  it("lets the request through when Cloudflare cannot answer — never when it says no", async () => {
    const down = vi.fn(async () => {
      throw new Error("ECONNRESET");
    }) as unknown as typeof fetch;
    expect(await verifyTurnstile("t", { action: "email_code", env: ON, fetchImpl: down })).toEqual({ ok: true, skipped: "unreachable" });
    expect(await verifyTurnstile("t", { action: "email_code", env: ON, fetchImpl: cloudflare({}, 502).fetchImpl })).toEqual({ ok: true, skipped: "unreachable" });
    expect(await verifyTurnstile("t", { action: "email_code", env: ON, fetchImpl: cloudflare({ success: false, "error-codes": ["internal-error"] }).fetchImpl })).toEqual({ ok: true, skipped: "unreachable" });
  });

  it("never sends a made-up IP: no header means no remoteip", async () => {
    for (const ip of ["anonymous", "", null, undefined, "not an ip"]) {
      const cf = cloudflare({ success: true });
      await verifyTurnstile("t", { action: "email_code", ip, env: ON, fetchImpl: cf.fetchImpl });
      expect(cf.sent[0]!.form.has("remoteip"), String(ip)).toBe(false);
    }
    const v6 = cloudflare({ success: true });
    await verifyTurnstile("t", { action: "email_code", ip: "2c0f:2a80:1::7", env: ON, fetchImpl: v6.fetchImpl });
    expect(v6.sent[0]!.form.get("remoteip")).toBe("2c0f:2a80:1::7");
  });
});

describe("the visitor's words", () => {
  it("every problem has its own plain sentence, naming no internal error", () => {
    const all = (["blocked", "failed", "timeout", "unsupported"] as const).map(turnstileMessage);
    expect(new Set(all).size).toBe(4);
    for (const m of all) expect(m).not.toMatch(/error|token|turnstile|captcha|undefined/i);
  });
});
