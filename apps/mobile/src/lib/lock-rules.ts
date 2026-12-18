/**
 * Face ID / passcode locks (owner 2026-12-18): Private History, showing the wallet balance, paying from the
 * wallet, and Secret Chats. Pure rules here (tests); device-lock.ts asks the phone.
 */
export interface LockSettings {
  /** Private History opens only after Face ID, Touch ID or the phone's passcode. */
  privateHistory: boolean;
  /** The wallet's balances stay hidden until Face ID or the passcode shows them. */
  walletBalance: boolean;
  /** Every payment from the wallet asks for Face ID or the passcode first. */
  walletPayments: boolean;
  /** Secret Chats open only after Face ID, Touch ID or the phone's passcode (owner: "private chat"). */
  secretChats: boolean;
}

/** On by default: a member turns a lock off, never has to find it to turn it on. */
export const DEFAULT_LOCKS: LockSettings = { privateHistory: true, walletBalance: true, walletPayments: true, secretChats: true };

export function parseLocks(raw: string | null): LockSettings {
  if (!raw) return DEFAULT_LOCKS;
  try {
    const v = JSON.parse(raw) as Partial<Record<keyof LockSettings, unknown>>;
    const pick = (k: keyof LockSettings) => (typeof v[k] === "boolean" ? (v[k] as boolean) : DEFAULT_LOCKS[k]);
    return { privateHistory: pick("privateHistory"), walletBalance: pick("walletBalance"), walletPayments: pick("walletPayments"), secretChats: pick("secretChats") };
  } catch {
    return DEFAULT_LOCKS;
  }
}

/** What the phone can unlock with, in its own words. */
export type LockKind = "face" | "fingerprint" | "iris" | "passcode" | "none";

export function lockName(kind: LockKind, ios: boolean): string {
  if (kind === "face") return ios ? "Face ID" : "face unlock";
  if (kind === "fingerprint") return ios ? "Touch ID" : "fingerprint";
  if (kind === "iris") return "iris unlock";
  return ios ? "passcode" : "PIN";
}

/** Turning a lock OFF needs the phone's unlock; turning one on never does. */
export const needsAuthToChange = (from: boolean, to: boolean) => from && !to;
