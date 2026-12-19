import { X509Certificate, createHash, createPrivateKey, generateKeyPairSync, sign } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { APPLE_ROOT_CA_G3_SHA256, verifyAppleJws } from "./jws";

/*
 * A real ES256 chain, made fresh by OpenSSL for every run in a temporary folder and deleted afterwards (no key is ever
 * stored in the repository): a root, an intermediate carrying Apple's WWDR marker OID, a leaf carrying the App Store
 * receipt-signing marker OID, and the same leaf key WITHOUT the marker. Only the root's fingerprint differs from
 * Apple's, and that is passed in explicitly — production never passes it.
 */
const dir = mkdtempSync(join(tmpdir(), "frenz-apple-jws-"));
const ssl = (...args: string[]) => execFileSync("openssl", args, { cwd: dir, stdio: "pipe" });
const ext = (name: string, body: string) => writeFileSync(join(dir, name), body);
for (const n of ["root", "int", "leaf"]) ssl("ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", `${n}.key`);
ssl("req", "-x509", "-new", "-key", "root.key", "-sha256", "-days", "3650", "-subj", "/CN=Frenz Test Root", "-addext", "basicConstraints=critical,CA:TRUE", "-out", "root.crt");
ext("int.ext", "basicConstraints=critical,CA:TRUE\n1.2.840.113635.100.6.2.1=ASN1:NULL\n");
ext("leaf.ext", "basicConstraints=critical,CA:FALSE\n1.2.840.113635.100.6.11.1=ASN1:NULL\n");
ext("plain.ext", "basicConstraints=critical,CA:FALSE\n");
ssl("req", "-new", "-key", "int.key", "-subj", "/CN=Frenz Test Intermediate", "-out", "int.csr");
ssl("x509", "-req", "-in", "int.csr", "-CA", "root.crt", "-CAkey", "root.key", "-CAcreateserial", "-days", "3650", "-sha256", "-extfile", "int.ext", "-out", "int.crt");
ssl("req", "-new", "-key", "leaf.key", "-subj", "/CN=Frenz Test Leaf", "-out", "leaf.csr");
ssl("x509", "-req", "-in", "leaf.csr", "-CA", "int.crt", "-CAkey", "int.key", "-CAcreateserial", "-days", "3650", "-sha256", "-extfile", "leaf.ext", "-out", "leaf.crt");
ssl("x509", "-req", "-in", "leaf.csr", "-CA", "int.crt", "-CAkey", "int.key", "-CAcreateserial", "-days", "3650", "-sha256", "-extfile", "plain.ext", "-out", "nomark.crt");
const fx = (f: string) => readFileSync(join(dir, f), "utf8");
const der = (pem: string) => new X509Certificate(pem).raw.toString("base64");
const ROOT = fx("root.crt"), INT = fx("int.crt"), LEAF = fx("leaf.crt"), NOMARK = fx("nomark.crt");
const KEY = createPrivateKey(fx("leaf.key"));
rmSync(dir, { recursive: true, force: true });
const ROOT_SHA = createHash("sha256").update(new X509Certificate(ROOT).raw).digest("hex");
const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");

function jws(payload: object, opts: { chain?: string[]; alg?: string; key?: typeof KEY } = {}): string {
  const h = b64u(JSON.stringify({ alg: opts.alg ?? "ES256", x5c: opts.chain ?? [der(LEAF), der(INT), der(ROOT)] }));
  const p = b64u(JSON.stringify(payload));
  const s = sign("sha256", Buffer.from(`${h}.${p}`), { key: opts.key ?? KEY, dsaEncoding: "ieee-p1363" });
  return `${h}.${p}.${b64u(s)}`;
}

const tx = { transactionId: "2000000001", originalTransactionId: "2000000001", bundleId: "com.frenzsave.app", productId: "com.frenzsave.app.coins.500", signedDate: Date.now() };
const trust = { trustedRootSha256: ROOT_SHA };

describe("verifyAppleJws", () => {
  it("accepts a payload signed by a leaf whose chain reaches the trusted root", () => {
    const v = verifyAppleJws(jws(tx), trust);
    expect(v).toEqual({ ok: true, payload: tx });
  });

  it("pins Apple's root by fingerprint: the same chain is refused without the test override", () => {
    expect(verifyAppleJws(jws(tx))).toEqual({ ok: false, reason: "untrusted_root" });
    expect(APPLE_ROOT_CA_G3_SHA256).toMatch(/^[0-9a-f]{64}$/);
  });

  it("refuses a changed payload", () => {
    const [h, , s] = jws(tx).split(".");
    const forged = `${h}.${b64u(JSON.stringify({ ...tx, productId: "com.frenzsave.app.coins.100000" }))}.${s}`;
    expect(verifyAppleJws(forged, trust)).toEqual({ ok: false, reason: "bad_signature" });
  });

  it("refuses a leaf without Apple's receipt-signing marker", () => {
    expect(verifyAppleJws(jws(tx, { chain: [der(NOMARK), der(INT), der(ROOT)] }), trust)).toEqual({ ok: false, reason: "not_apple_certificate" });
  });

  it("refuses a chain out of order, a short chain, another algorithm and junk", () => {
    expect(verifyAppleJws(jws(tx, { chain: [der(INT), der(LEAF), der(ROOT)] }), trust)).toEqual({ ok: false, reason: "chain_signature" });
    expect(verifyAppleJws(jws(tx, { chain: [der(LEAF), der(ROOT)] }), trust)).toEqual({ ok: false, reason: "chain_length" });
    expect(verifyAppleJws(jws(tx, { alg: "none" }), trust)).toEqual({ ok: false, reason: "alg" });
    expect(verifyAppleJws("a.b", trust)).toEqual({ ok: false, reason: "malformed" });
    expect(verifyAppleJws("eyJ.e30.x", trust).ok).toBe(false);
  });

  it("refuses a payload signed by a key that isn't the leaf's", () => {
    const k = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey;
    expect(verifyAppleJws(jws(tx, { key: k }), trust)).toEqual({ ok: false, reason: "bad_signature" });
  });
});
