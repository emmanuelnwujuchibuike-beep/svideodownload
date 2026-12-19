import { X509Certificate, createHash, verify as verifySignature } from "node:crypto";

/**
 * StoreKit 2 / App Store Server Notifications V2 signed payloads (JWS, ES256, x5c chain) — verified HERE, never trusted
 * from the app. Apple's own rule (and the brief's): "Never credit a wallet based only on a frontend success response."
 *
 * A payload is believed only when ALL of these hold:
 *   1. the header is ES256 with a three-certificate x5c chain: leaf, intermediate, root;
 *   2. the root is byte-for-byte Apple Root CA - G3 (pinned by SHA-256 fingerprint, not by name);
 *   3. leaf is signed by the intermediate and the intermediate by the root, each valid at the payload's signed date;
 *   4. the intermediate carries Apple's WWDR marker (1.2.840.113635.100.6.2.1) and the leaf Apple's App Store receipt
 *      signing marker (1.2.840.113635.100.6.11.1);
 *   5. the JWS signature verifies with the leaf's key.
 * Anything else is refused with a reason code (never the payload's own text).
 *
 * Server-only: node:crypto (no "server-only" import so the unit tests can load it directly).
 */

/** Apple Root CA - G3, SHA-256 of the DER (https://www.apple.com/certificateauthority/). */
export const APPLE_ROOT_CA_G3_SHA256 = "63343abfb89a6a03ebb57e9b3f5fa7be7c4f5c756f3017b3a8c488c3653e9179";

const OID_WWDR_INTERMEDIATE = Buffer.from("060a2a864886f76364060201", "hex");
const OID_RECEIPT_SIGNING = Buffer.from("060a2a864886f76364060b01", "hex");

export type JwsRefusal = "malformed" | "alg" | "chain_length" | "untrusted_root" | "chain_signature" | "expired_certificate" | "not_apple_certificate" | "bad_signature";

export type JwsResult<T> = { ok: true; payload: T } | { ok: false; reason: JwsRefusal };

function b64url(s: string): Buffer {
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

function signedDateOf(payload: Record<string, unknown>): Date {
  const ms = typeof payload.signedDate === "number" ? payload.signedDate : Date.now();
  return new Date(ms);
}

function validAt(cert: X509Certificate, at: Date): boolean {
  return new Date(cert.validFrom) <= at && at <= new Date(cert.validTo);
}

/**
 * Verify a signed payload. `trustedRootSha256` exists only for the unit tests (a test chain); production callers never
 * pass it.
 */
export function verifyAppleJws<T extends Record<string, unknown>>(jws: string, opts: { trustedRootSha256?: string } = {}): JwsResult<T> {
  const parts = typeof jws === "string" ? jws.split(".") : [];
  if (parts.length !== 3 || parts.some((p) => !p || !/^[A-Za-z0-9_-]+$/.test(p)) || jws.length > 64_000) return { ok: false, reason: "malformed" };
  const [h, p, s] = parts as [string, string, string];
  let header: { alg?: unknown; x5c?: unknown };
  let payload: T;
  try {
    header = JSON.parse(b64url(h).toString("utf8"));
    payload = JSON.parse(b64url(p).toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (!payload || typeof payload !== "object") return { ok: false, reason: "malformed" };
  if (header.alg !== "ES256") return { ok: false, reason: "alg" };
  if (!Array.isArray(header.x5c) || header.x5c.length !== 3 || !header.x5c.every((c) => typeof c === "string")) return { ok: false, reason: "chain_length" };
  let leaf: X509Certificate, inter: X509Certificate, root: X509Certificate;
  try {
    [leaf, inter, root] = (header.x5c as string[]).map((c) => new X509Certificate(Buffer.from(c, "base64"))) as [X509Certificate, X509Certificate, X509Certificate];
  } catch {
    return { ok: false, reason: "malformed" };
  }
  const rootSha = createHash("sha256").update(root.raw).digest("hex");
  if (rootSha !== (opts.trustedRootSha256 ?? APPLE_ROOT_CA_G3_SHA256)) return { ok: false, reason: "untrusted_root" };
  if (!leaf.verify(inter.publicKey) || !inter.verify(root.publicKey) || !root.verify(root.publicKey)) return { ok: false, reason: "chain_signature" };
  if (!inter.ca || leaf.ca) return { ok: false, reason: "chain_signature" };
  const at = signedDateOf(payload);
  if (![leaf, inter, root].every((c) => validAt(c, at))) return { ok: false, reason: "expired_certificate" };
  if (!inter.raw.includes(OID_WWDR_INTERMEDIATE) || !leaf.raw.includes(OID_RECEIPT_SIGNING)) return { ok: false, reason: "not_apple_certificate" };
  const good = verifySignature("sha256", Buffer.from(`${h}.${p}`), { key: leaf.publicKey, dsaEncoding: "ieee-p1363" }, b64url(s));
  if (!good) return { ok: false, reason: "bad_signature" };
  return { ok: true, payload };
}

/** SHA-256 of the signed payload, kept on the row instead of the payload itself. */
export function jwsDigest(jws: string): string {
  return createHash("sha256").update(jws).digest("hex");
}

