/**
 * The fixed-IP route to Flutterwave (owner, 2026-11-06). Flutterwave's transfers need the caller's IP on a whitelist and
 * Vercel has no fixed IP, so with FLUTTERWAVE_VIA_WORKER=1 on Vercel every Flutterwave call goes through the Railway
 * worker, whose static outbound IPs are the ones whitelisted (app/api/internal/flutterwave-relay).
 *
 * The worker stores no Flutterwave key: the caller sends it per request, so WORKER_SECRET alone can never move money.
 * Only the calls lib/flutterwave/client.ts really makes are allowed through, so this is not a general proxy.
 */
export const RELAY_ROUTE = "/api/internal/flutterwave-relay";
/** Set by the relay ONLY on Flutterwave's own answer. Anything without it is the relay or the edge, never a refusal. */
export const RELAY_MARKER_HEADER = "x-frenz-relay";
export const RELAY_MARKER_VALUE = "upstream";
export const RELAY_KEY_HEADER = "x-flutterwave-key";

export type RelayMethod = "GET" | "POST" | "PUT";

const ALLOWED: Record<RelayMethod, RegExp[]> = {
  GET: [/^\/transfers\/rates$/, /^\/transfers$/, /^\/transactions$/, /^\/transactions\/verify_by_reference$/, /^\/transactions\/[A-Za-z0-9_-]+\/verify$/, /^\/payment-plans\/[A-Za-z0-9_-]+$/, /^\/subscriptions$/],
  POST: [/^\/payments$/, /^\/accounts\/resolve$/, /^\/transfers$/],
  PUT: [/^\/subscriptions\/[A-Za-z0-9_-]+\/cancel$/],
};

/** Is this exactly a call the client makes? The path must stay on Flutterwave's v3 API: no traversal, host or fragment tricks. */
export function relayCallAllowed(method: string, path: string): boolean {
  const rules = ALLOWED[method as RelayMethod];
  if (!rules || !path.startsWith("/") || path.includes("..") || path.includes("\\") || path.includes("#")) return false;
  const pathname = path.split("?", 1)[0]!;
  return rules.some((r) => r.test(pathname));
}

export type RelayTarget = { kind: "direct" } | { kind: "relay"; url: string; secret: string } | { kind: "misconfigured" };

/**
 * Where a call goes. No worker URL means we ARE the worker (or the switch has no target): direct, from this machine's IP.
 * Switch on with a URL but no shared secret is misconfigured: the relay would refuse it, so nothing is sent.
 */
export function relayTarget(env: Record<string, string | undefined> = process.env): RelayTarget {
  const url = (env.DOWNLOAD_WORKER_URL ?? "").trim().replace(/\/$/, "");
  if (env.FLUTTERWAVE_VIA_WORKER !== "1" || !url) return { kind: "direct" };
  const secret = env.WORKER_SECRET ?? "";
  return secret ? { kind: "relay", url: `${url}${RELAY_ROUTE}`, secret } : { kind: "misconfigured" };
}
