/**
 * The app's install id (0359): a random id kept in the Keychain, sent as X-Frenz-Device so the server can count free
 * saves per phone as well as per account. It identifies nothing about the person or the phone — it is random, made
 * here once — and the server stores only a keyed hash of it. The Keychain keeps it across sign-outs.
 */
import { Platform } from "react-native";

export const DEVICE_KEY = "frenz.device.v1";
const VALID = /^[A-Za-z0-9_-]{16,64}$/;

export function newDeviceId(random: () => number = Math.random): string {
  let s = "";
  for (let i = 0; i < 32; i++) s += Math.floor(random() * 16).toString(16);
  return s;
}

let cached: Promise<string | null> | null = null;

export function getDeviceId(): Promise<string | null> {
  if (Platform.OS === "web") return Promise.resolve(null);
  cached ??= (async () => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const SecureStore = require("expo-secure-store") as typeof import("expo-secure-store");
      const have = await SecureStore.getItemAsync(DEVICE_KEY);
      if (have && VALID.test(have)) return have;
      const id = newDeviceId();
      await SecureStore.setItemAsync(DEVICE_KEY, id, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
      return id;
    } catch {
      cached = null;
      return null;
    }
  })();
  return cached;
}
