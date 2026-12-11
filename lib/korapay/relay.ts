/**
 * The fixed-IP route to Korapay PAYOUTS (owner, 2026-12-11: "kora requires IP whitelisting for payout and I will set it
 * with Railway"). Vercel has no fixed IP, so with KORAPAY_VIA_WORKER=1 on Vercel the payout calls go through the Railway
 * worker, whose static outbound IP is the one whitelisted in Korapay (app/api/internal/korapay-relay).
 *
 * Only the payout calls travel this way — disburse, the payout lookup, the account resolve. Checkouts and charge checks
 * keep going straight to Korapay (no whitelist there), so a worker outage can never stop a member paying.
 * The worker stores no Korapay key: the caller sends it per request, so WORKER_SECRET alone can never move money.
 * Same shape as the Flutterwave relay (lib/flutterwave/relay.ts).
 */
export const KORAPAY_RELAY_ROUTE = "/api/internal/korapay-relay";
/** Set by the relay ONLY on Korapay's own answer. Anything without it is the relay or the edge, never a refusal. */
export const KORAPAY_RELAY_MARKER_HEADER = "x-frenz-relay";
export const KORAPAY_RELAY_MARKER_VALUE = "korapay";
export const KORAPAY_RELAY_KEY_HEADER = "x-korapay-key";

export type KorapayRelayMethod = "GET" | "POST";

const ALLOWED: Record<KorapayRelayMethod, RegExp[]> = {
  GET: [/^\/transactions\/frenz_kpd_[A-Za-z0-9]{8,64}$/],
  POST: [/^\/transactions\/disburse$/, /^\/misc\/banks\/resolve$/],
};

/** Is this exactly a payout call the client makes? No traversal, query, host or fragment tricks. */
export function korapayRelayCallAllowed(method: string, path: string): boolean {
  const rules = ALLOWED[method as KorapayRelayMethod];
  if (!rules || !path.startsWith("/") || /\.\.|\\|#|\?/.test(path)) return false;
  return rules.some((r) => r.test(path));
}

/** Does this call need the whitelisted IP? Only the payout calls. */
export function korapayCallNeedsRelay(method: string, path: string): boolean {
  return korapayRelayCallAllowed(method, path);
}

export type KorapayRelayTarget = { kind: "direct" } | { kind: "relay"; url: string; secret: string } | { kind: "misconfigured" };

/**
 * Where a payout call goes. No worker URL means we ARE the worker (or the switch has no target): direct, from this
 * machine's IP. Switch on with a URL but no shared secret is misconfigured: the relay would refuse it, so nothing is sent.
 */
export function korapayRelayTarget(env: Record<string, string | undefined> = process.env): KorapayRelayTarget {
  const url = (env.DOWNLOAD_WORKER_URL ?? "").trim().replace(/\/+$/, "");
  if ((env.KORAPAY_VIA_WORKER ?? "").trim() !== "1" || !url) return { kind: "direct" };
  const secret = env.WORKER_SECRET ?? "";
  const origin = /^[a-z][a-z0-9+.-]*:\/\//i.test(url) ? url : `https://${url}`;
  return secret ? { kind: "relay", url: `${origin}${KORAPAY_RELAY_ROUTE}`, secret } : { kind: "misconfigured" };
}
