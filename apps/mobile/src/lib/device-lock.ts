/**
 * Face ID, Touch ID or the phone's own passcode (PIN on Android), for Private History, the wallet balance and wallet
 * payments (lock-rules.ts). Settings stay in the Keychain on this phone. An unlock of the wallet balance lasts until
 * the app goes to the background. A phone with no passcode at all has nothing to ask for: the check passes, and the
 * Security page says so.
 */
import * as LocalAuthentication from "expo-local-authentication";
import { AppState, Platform } from "react-native";
import { useSyncExternalStore } from "react";

import { DEFAULT_LOCKS, lockName, parseLocks, paymentLockOn, type LockKind, type LockSettings } from "./lock-rules";

const KEY = "frenz.locks.v1";

let locks: LockSettings = DEFAULT_LOCKS;
let loaded = false;
let balanceOpen = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

async function store() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return Platform.OS === "web" ? null : (require("expo-secure-store") as typeof import("expo-secure-store"));
}

export async function loadLocks(): Promise<LockSettings> {
  if (loaded) return locks;
  try {
    const s = await store();
    locks = parseLocks(s ? await s.getItemAsync(KEY) : null);
  } catch {
    locks = DEFAULT_LOCKS;
  }
  loaded = true;
  emit();
  return locks;
}

export async function saveLocks(next: LockSettings): Promise<void> {
  locks = next;
  if (!next.walletBalance) balanceOpen = false;
  emit();
  try {
    const s = await store();
    await s?.setItemAsync(KEY, JSON.stringify(next));
  } catch {
    /* kept for this visit; the next change tries again */
  }
}

// Leaving the app hides the balance again.
AppState.addEventListener("change", (st) => {
  if (st !== "active" && balanceOpen) {
    balanceOpen = false;
    emit();
  }
});

function subscribe(l: () => void) {
  listeners.add(l);
  if (!loaded) void loadLocks();
  return () => listeners.delete(l);
}
let snapshot = { locks, balanceOpen };
function getSnapshot() {
  if (snapshot.locks !== locks || snapshot.balanceOpen !== balanceOpen) snapshot = { locks, balanceOpen };
  return snapshot;
}

/** The lock settings, and whether the wallet balance is showing now. */
export function useLocks() {
  return useSyncExternalStore(subscribe, getSnapshot);
}

/** What this phone unlocks with. */
export async function lockKind(): Promise<LockKind> {
  try {
    const [hw, enrolled, level] = await Promise.all([LocalAuthentication.hasHardwareAsync(), LocalAuthentication.isEnrolledAsync(), LocalAuthentication.getEnrolledLevelAsync()]);
    if (hw && enrolled) {
      const types = await LocalAuthentication.supportedAuthenticationTypesAsync();
      if (types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)) return "face";
      if (types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)) return "fingerprint";
      if (types.includes(LocalAuthentication.AuthenticationType.IRIS)) return "iris";
    }
    return level === LocalAuthentication.SecurityLevel.NONE ? "none" : "passcode";
  } catch {
    return "none";
  }
}

export const lockLabel = (kind: LockKind) => lockName(kind, Platform.OS === "ios");

/**
 * Ask for Face ID / Touch ID, falling back to the phone's passcode. "ok" when it passed — or when the phone has no
 * lock set at all (nothing to ask). "cancelled" when the person backed out; "failed" otherwise.
 */
export async function unlock(promptMessage: string): Promise<"ok" | "cancelled" | "failed"> {
  if (Platform.OS === "web") return "ok";
  try {
    if ((await lockKind()) === "none") return "ok";
    const res = await LocalAuthentication.authenticateAsync({ promptMessage, fallbackLabel: Platform.OS === "ios" ? "Use passcode" : "Use PIN", disableDeviceFallback: false, cancelLabel: "Cancel" });
    if (res.success) return "ok";
    return res.error === "user_cancel" || res.error === "system_cancel" || res.error === "app_cancel" ? "cancelled" : "failed";
  } catch {
    return "failed";
  }
}

/** Show the wallet balance: asks for the unlock when that lock is on. */
export async function openBalance(): Promise<boolean> {
  await loadLocks();
  if (locks.walletBalance && (await unlock("Show your wallet balance")) !== "ok") return false;
  balanceOpen = true;
  emit();
  return true;
}

export function closeBalance() {
  balanceOpen = false;
  emit();
}

/** Before any payment from the wallet. True when it may go ahead. */
export async function confirmWalletPayment(what: string, kind: "payment" | "gift" = "payment"): Promise<boolean> {
  await loadLocks();
  if (!paymentLockOn(locks, kind)) return true;
  return (await unlock(what)) === "ok";
}

/** Before opening Private History. */
export async function unlockPrivateHistory(): Promise<"ok" | "cancelled" | "failed"> {
  await loadLocks();
  if (!locks.privateHistory) return "ok";
  return unlock("Unlock Private");
}

/** Before opening a Secret Chat. */
export async function unlockSecretChats(): Promise<"ok" | "cancelled" | "failed"> {
  await loadLocks();
  if (!locks.secretChats) return "ok";
  return unlock("Open Secret Chats");
}
