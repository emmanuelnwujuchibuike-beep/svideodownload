/**
 * This phone's Secret Chat identity: the private key stays in the Keychain / Keystore (this device only, never in a
 * backup); the public key is published so others can encrypt to it. Randomness from expo-crypto.
 */
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";

import { getApi } from "@/lib/api";

import { identityKeyName, identityState, type IdentityState } from "./identity-rules";
import { fromHex, newSecretKey, publicSpki, toHex } from "./secret-crypto";

const OPTS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

async function localSecret(userId: string): Promise<Uint8Array | null> {
  const hex = await SecureStore.getItemAsync(identityKeyName(userId), OPTS);
  return hex && /^[0-9a-f]{64}$/.test(hex) ? fromHex(hex) : null;
}

/** Where the key is, and this phone's secret when it has one. */
export async function checkIdentity(userId: string): Promise<{ state: IdentityState; secret: Uint8Array | null }> {
  const [secret, server] = await Promise.all([localSecret(userId), getApi().secretPublicKey(userId)]);
  return { state: identityState(secret ? publicSpki(secret) : null, server), secret };
}

/** Make (or reuse) this phone's key and publish it. Others encrypt to this phone from now on. */
export async function claimSecretChats(userId: string): Promise<Uint8Array> {
  let secret = await localSecret(userId);
  const fresh = !secret;
  if (!secret) {
    secret = newSecretKey(Crypto.getRandomBytes(48));
    await SecureStore.setItemAsync(identityKeyName(userId), toHex(secret), OPTS);
  }
  try {
    await getApi().uploadSecretPublicKey(publicSpki(secret));
  } catch (e) {
    if (fresh) await SecureStore.deleteItemAsync(identityKeyName(userId), OPTS).catch(() => undefined);
    throw e;
  }
  return secret;
}

/** A fresh 12-byte nonce for one message. */
export const newNonce = () => Crypto.getRandomBytes(12);
