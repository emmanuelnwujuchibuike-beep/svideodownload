/**
 * Secret Chat encryption, byte-for-byte the website's (lib/crypto/secret-chat.ts, WebCrypto):
 *   - each device has an ECDH P-256 key pair; the public half is published as base64 SPKI;
 *   - two people share an AES-GCM-256 key: the ECDH shared secret's x-coordinate (what WebCrypto's
 *     deriveKey({name:"ECDH"}, …, {name:"AES-GCM", length:256}) uses);
 *   - each message: a fresh 12-byte nonce; body = base64(ciphertext ‖ 16-byte tag), iv = base64(nonce).
 * Pure and dependency-injected for randomness (the app passes expo-crypto bytes), so a test can check it against
 * Node's WebCrypto in both directions.
 */
import { gcm } from "@noble/ciphers/aes.js";
import { p256 } from "@noble/curves/nist.js";

/** The fixed DER header of a P-256 SubjectPublicKeyInfo, before the 65-byte uncompressed point. */
const SPKI_PREFIX = Uint8Array.from([0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00]);

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
export function toBase64(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!, b = bytes[i + 1], c = bytes[i + 2];
    out += B64[a >> 2]! + B64[((a & 3) << 4) | ((b ?? 0) >> 4)]! + (b === undefined ? "=" : B64[((b & 15) << 2) | ((c ?? 0) >> 6)]!) + (c === undefined ? "=" : B64[c & 63]!);
  }
  return out;
}
export function fromBase64(s: string): Uint8Array<ArrayBuffer> {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0, acc = 0, n = 0;
  for (const ch of clean) {
    acc = (acc << 6) | B64.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[n++] = (acc >> bits) & 255;
    }
  }
  return out.slice(0, n);
}
const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder();

export function toHex(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
export function fromHex(h: string): Uint8Array {
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** The public key, as the website publishes it (base64 SPKI). */
export function publicSpki(secretKey: Uint8Array): string {
  const point = p256.getPublicKey(secretKey, false); // 0x04 ‖ x ‖ y
  const der = new Uint8Array(SPKI_PREFIX.length + point.length);
  der.set(SPKI_PREFIX);
  der.set(point, SPKI_PREFIX.length);
  return toBase64(der);
}

/** The 65-byte point inside a published key; throws on anything that isn't a P-256 SPKI. */
export function pointOf(spkiB64: string): Uint8Array {
  const der = fromBase64(spkiB64);
  if (der.length !== SPKI_PREFIX.length + 65 || SPKI_PREFIX.some((b, i) => der[i] !== b)) throw new Error("Not a P-256 public key.");
  return der.slice(SPKI_PREFIX.length);
}

/** A new identity from 48+ random bytes (expo-crypto in the app). */
export function newSecretKey(seed: Uint8Array): Uint8Array {
  return p256.utils.randomSecretKey(seed);
}

/** The AES-256 key two people share: the ECDH secret's x-coordinate, exactly what WebCrypto derives. */
export function sharedKey(mySecret: Uint8Array, theirSpkiB64: string): Uint8Array {
  return p256.getSharedSecret(mySecret, pointOf(theirSpkiB64), true).slice(1);
}

export interface Sealed {
  body: string;
  iv: string;
}

export function seal(key: Uint8Array, plaintext: string, nonce: Uint8Array): Sealed {
  if (nonce.length !== 12) throw new Error("A 12-byte nonce is required.");
  return { body: toBase64(gcm(key, nonce).encrypt(utf8.encode(plaintext))), iv: toBase64(nonce) };
}

/** The message, or null when it can't be opened here (another device's key, or tampered). */
export function open(key: Uint8Array, sealed: Sealed): string | null {
  try {
    return fromUtf8.decode(gcm(key, fromBase64(sealed.iv)).decrypt(fromBase64(sealed.body)));
  } catch {
    return null;
  }
}
