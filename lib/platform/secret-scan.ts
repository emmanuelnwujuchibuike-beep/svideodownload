/**
 * Secret detection (2026-10-31) — the `secret-detection` governance gate, PLANNED until now.
 *
 * Patterns for the credentials this project actually holds (Supabase service-role JWTs, Stripe /
 * Paystack / Flutterwave live keys, Cloudflare and Upstash tokens, private keys, AWS-style keys).
 * secret-scan.test.ts runs them over every file git tracks; one hit fails the suite with the file and
 * line. Pure, so the patterns themselves are tested against fixtures (a scanner that matches nothing
 * proves nothing).
 */

export interface SecretRule {
  id: string;
  re: RegExp;
}

export const SECRET_RULES: SecretRule[] = [
  { id: "private-key", re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/ },
  // a Supabase service_role JWT: header + a payload that base64-decodes to "role":"service_role"
  { id: "supabase-service-role-jwt", re: /eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]*c2VydmljZV9yb2xl[A-Za-z0-9_-]*\.[A-Za-z0-9_-]{20,}/ },
  { id: "stripe-live", re: /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}/ },
  { id: "paystack-live", re: /\bsk_live_[a-f0-9]{30,}/ },
  { id: "flutterwave-secret", re: /\bFLWSECK-[A-Za-z0-9]{20,}(?:-X)?\b/ },
  { id: "aws-access-key", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { id: "github-token", re: /\bgh[pousr]_[A-Za-z0-9]{36,}\b/ },
  { id: "slack-token", re: /\bxox[baprs]-[A-Za-z0-9-]{20,}/ },
  { id: "google-api-key", re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { id: "anthropic-key", re: /\bsk-ant-[A-Za-z0-9_-]{30,}/ },
  { id: "openai-key", re: /\bsk-(?:proj-)?[A-Za-z0-9]{40,}\b/ },
  // NAME=value assignments of the env vars that must only ever live in Vercel / .env.local
  { id: "env-secret-assignment", re: /\b(?:SUPABASE_SERVICE_ROLE_KEY|UPSTASH_REDIS_REST_TOKEN|CLOUDFLARE_API_TOKEN|R2_SECRET_ACCESS_KEY|FLUTTERWAVE_SECRET_KEY|PAYSTACK_SECRET_KEY|CRON_SECRET)\s*=\s*["']?(?!process\b)(?![^"'\s]*(?:test|example|placeholder|your|changeme))(?=[^"'\s]*\d)[A-Za-z0-9_\-.]{24,}/ },
];

export interface SecretHit {
  rule: string;
  line: number;
}

export function scanText(text: string): SecretHit[] {
  const hits: SecretHit[] = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    if (l.length > 4000) continue; // minified / base64 assets: not where a key gets pasted
    for (const r of SECRET_RULES) if (r.re.test(l)) hits.push({ rule: r.id, line: i + 1 });
  }
  return hits;
}
