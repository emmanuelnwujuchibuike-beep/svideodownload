import { webcrypto } from "node:crypto";
import { describe, expect, it } from "vitest";

import { fromBase64, newSecretKey, open, pointOf, publicSpki, seal, sharedKey, toBase64 } from "./secret-crypto";

const subtle = webcrypto.subtle;
const rand = (n: number) => webcrypto.getRandomValues(new Uint8Array(n));

/* The website's exact calls (lib/crypto/secret-chat.ts): P-256 ECDH keys exported as SPKI, deriveKey → AES-GCM-256. */
async function webSide() {
  const pair = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveKey", "deriveBits"]);
  const spki = toBase64(new Uint8Array(await subtle.exportKey("spki", pair.publicKey)));
  const keyFor = async (otherSpki: string) => {
    const other = await subtle.importKey("spki", fromBase64(otherSpki), { name: "ECDH", namedCurve: "P-256" }, true, []);
    return subtle.deriveKey({ name: "ECDH", public: other }, pair.privateKey, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  };
  return { spki, keyFor };
}

describe("Secret Chats: the app and the website open each other's messages", () => {
  it("a message the website encrypts, the app decrypts", async () => {
    const web = await webSide();
    const mine = newSecretKey(rand(48));
    const key = await web.keyFor(publicSpki(mine));
    const iv = rand(12);
    const cipher = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode("hello from the web 👋")));
    expect(open(sharedKey(mine, web.spki), { body: toBase64(cipher), iv: toBase64(iv) })).toBe("hello from the web 👋");
  });
  it("a message the app encrypts, the website decrypts", async () => {
    const web = await webSide();
    const mine = newSecretKey(rand(48));
    const sealed = seal(sharedKey(mine, web.spki), "hi from the app", rand(12));
    const key = await web.keyFor(publicSpki(mine));
    const plain = await subtle.decrypt({ name: "AES-GCM", iv: fromBase64(sealed.iv) }, key, fromBase64(sealed.body));
    expect(new TextDecoder().decode(plain)).toBe("hi from the app");
  });
  it("the check has teeth: another key, or a changed byte, opens nothing", async () => {
    const web = await webSide();
    const mine = newSecretKey(rand(48));
    const sealed = seal(sharedKey(mine, web.spki), "secret", rand(12));
    expect(open(sharedKey(newSecretKey(rand(48)), web.spki), sealed)).toBeNull();
    const bytes = fromBase64(sealed.body);
    bytes[0] = bytes[0]! ^ 1;
    expect(open(sharedKey(mine, web.spki), { ...sealed, body: toBase64(bytes) })).toBeNull();
  });
  it("publishes the same SPKI shape WebCrypto imports, and refuses anything else", async () => {
    const spki = publicSpki(newSecretKey(rand(48)));
    await expect(subtle.importKey("spki", fromBase64(spki), { name: "ECDH", namedCurve: "P-256" }, true, [])).resolves.toBeTruthy();
    expect(() => pointOf(toBase64(rand(91)))).toThrow();
  });
  it("base64 round-trips like btoa/atob", () => {
    for (const n of [0, 1, 2, 3, 31, 32, 33]) {
      const b = rand(n);
      expect(toBase64(b)).toBe(Buffer.from(b).toString("base64"));
      expect(Array.from(fromBase64(toBase64(b)))).toEqual(Array.from(b));
    }
  });
});
