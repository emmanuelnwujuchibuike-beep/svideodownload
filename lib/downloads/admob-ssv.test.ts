import { createSign, generateKeyPairSync } from "node:crypto";

import { describe, expect, it } from "vitest";

import { parseVerifierKeys, verifySsv } from "./admob-ssv";

const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
const keys = parseVerifierKeys({ keys: [{ keyId: 3335741209, pem }] });
const sign = (msg: string) => createSign("sha256").update(msg).sign({ key: privateKey, dsaEncoding: "der" }).toString("base64url");
const SESSION = "11111111-2222-4333-8444-555555555555";
const USER = "00000000-0000-4000-8000-000000000001";
const message = `ad_network=5450213213286189855&ad_unit=1234567890&custom_data=${SESSION}&reward_amount=1&reward_item=save&timestamp=1766140000000&transaction_id=abc123&user_id=${USER}`;

describe("AdMob server-side verification", () => {
  it("a callback signed by Google's key is accepted, with its session and member", () => {
    const q = `${message}&signature=${sign(message)}&key_id=3335741209`;
    expect(verifySsv(q, keys)).toEqual({ customData: SESSION, userId: USER, transactionId: "abc123", adUnit: "1234567890" });
  });
  it("🔴 a changed field, another key, an unknown key id or no signature is refused", () => {
    const sig = sign(message);
    expect(verifySsv(`${message.replace(USER, "00000000-0000-4000-8000-000000000002")}&signature=${sig}&key_id=3335741209`, keys)).toBeNull();
    const other = generateKeyPairSync("ec", { namedCurve: "prime256v1" }).privateKey;
    const forged = createSign("sha256").update(message).sign({ key: other, dsaEncoding: "der" }).toString("base64url");
    expect(verifySsv(`${message}&signature=${forged}&key_id=3335741209`, keys)).toBeNull();
    expect(verifySsv(`${message}&signature=${sig}&key_id=999`, keys)).toBeNull();
    expect(verifySsv(message, keys)).toBeNull();
    expect(verifySsv(`${message}&signature=not-base64!!&key_id=3335741209`, keys)).toBeNull();
  });
  it("teeth: malformed key lists yield no keys", () => {
    expect(parseVerifierKeys(null).size).toBe(0);
    expect(parseVerifierKeys({ keys: [{ pem: "x" }] }).size).toBe(0);
  });
});
