import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { identityKeyName, identityState, MOVE_BODY } from "./identity-rules";

const read = (p: string) => readFileSync(resolve(__dirname, "../..", p), "utf8");

describe("where the Secret Chat key lives (one device per account, as on the website)", () => {
  it("ready only when this phone's key is the published one", () => {
    expect(identityState("K", "K")).toBe("ready");
    expect(identityState(null, null)).toBe("new");
    expect(identityState(null, "WEB")).toBe("elsewhere");
    expect(identityState("K", "WEB")).toBe("replaced");
    expect(identityState("K", null)).toBe("new");
  });
  it("says plainly what moving Secret Chats to this phone does before it happens", () => {
    expect(MOVE_BODY).toMatch(/one device at a time/);
    expect(MOVE_BODY).toMatch(/can't open new ones/);
  });
  it("keychain entry names are safe for any user id", () => {
    expect(identityKeyName("a1b2-c3")).toBe("frenz.secret.identity.a1b2c3");
  });
});

describe("the Secret Chat screen", () => {
  const room = read("app/secret/[id].tsx");
  const identity = read("features/secret/identity.ts");
  const thread = read("features/chat/use-chat.ts");
  it("opens behind Face ID / the passcode first, and leaves if that fails", () => {
    expect(room).toMatch(/const res = await unlockSecretChats\(\);[\s\S]*if \(res !== "ok"\) return router\.back\(\);/);
  });
  it("asks before taking Secret Chats from another device; sets up silently only when there's no key anywhere", () => {
    expect(room).toMatch(/if \(state === "new"\) \{\s*secret = await claimSecretChats\(userId\);/);
    expect(room).toMatch(/step: "move"/);
    expect(room).toContain('label="Use on this phone"');
  });
  it("seals every text on this phone; the server gets ciphertext and the nonce, never the words", () => {
    expect(room).toMatch(/useThread\(id, \{ seal: key \? \(t\) => seal\(key, t, newNonce\(\)\) : undefined \}\)/);
    expect(thread).toMatch(/body: sealed \? sealed\.body : body, \.\.\.\(sealed \? \{ encryptionIv: sealed\.iv \} : \{\}\)/);
  });
  it("the private key stays in this phone's keychain, never in a backup, and comes from secure randomness", () => {
    expect(identity).toMatch(/WHEN_UNLOCKED_THIS_DEVICE_ONLY/);
    expect(identity).toMatch(/newSecretKey\(Crypto\.getRandomBytes\(48\)\)/);
    expect(identity).not.toMatch(/Math\.random/);
  });
  it("the inbox opens secret chats in the app now (not a 'use the website' note)", () => {
    const inbox = read("app/(tabs)/messages.tsx");
    expect(inbox).toMatch(/pathname: "\/secret\/\[id\]"/);
    expect(inbox).toMatch(/startSecretChat\(/);
    expect(read("features/chat/NewMessage.tsx")).toContain("New secret chat");
  });
});
