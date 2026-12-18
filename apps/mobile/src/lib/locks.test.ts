import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { DEFAULT_LOCKS, lockName, needsAuthToChange, parseLocks, paymentLockOn } from "./lock-rules";

/* Owner 2026-12-18: Private History with Face ID; the wallet balance shown with Face ID or PIN; Face ID or PIN for
   every wallet purchase. */
const SRC = resolve(__dirname, "..");
const read = (p: string) => readFileSync(join(SRC, p), "utf8");
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : /\.tsx?$/.test(f) && !f.includes(".test.") ? [join(dir, f)] : []));

/** Every SDK call that spends from the wallet. */
const SPENDS = /\b(?:buyStoreProduct|buyTopup|payAdCampaign|sendGift|convertCoins)\(/;
/** A spend is guarded when the same function asks first: confirmWalletPayment comes before the spend call. */
function unguardedSpends(src: string): number {
  let bad = 0;
  const re = new RegExp(SPENDS.source, "g");
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const fnStart = Math.max(src.lastIndexOf("async () =>", m.index), src.lastIndexOf("async function", m.index));
    const before = src.slice(Math.max(0, fnStart), m.index);
    if (fnStart < 0 || !/if \(!\(await confirmWalletPayment\(/.test(before)) bad++;
  }
  return bad;
}

describe("lock settings", () => {
  it("are all on by default, and a broken or partial stored value never turns one off", () => {
    expect(DEFAULT_LOCKS).toEqual({ privateHistory: true, walletBalance: true, walletPayments: true, secretChats: true, gifts: true });
    expect(parseLocks(null)).toEqual(DEFAULT_LOCKS);
    expect(parseLocks("{not json")).toEqual(DEFAULT_LOCKS);
    expect(parseLocks('{"walletBalance":"no"}')).toEqual(DEFAULT_LOCKS);
    expect(parseLocks('{"walletBalance":false}')).toEqual({ ...DEFAULT_LOCKS, walletBalance: false });
  });
  it("turning a lock off needs the unlock; turning it on never does", () => {
    expect(needsAuthToChange(true, false)).toBe(true);
    expect(needsAuthToChange(false, true)).toBe(false);
    expect(needsAuthToChange(true, true)).toBe(false);
  });
  it("gifts have their own switch; every other payment follows Wallet payments", () => {
    expect(paymentLockOn({ ...DEFAULT_LOCKS, gifts: false }, "gift")).toBe(false);
    expect(paymentLockOn({ ...DEFAULT_LOCKS, gifts: false }, "payment")).toBe(true);
    expect(paymentLockOn({ ...DEFAULT_LOCKS, walletPayments: false }, "gift")).toBe(true);
    expect(parseLocks('{"gifts":false}').gifts).toBe(false);
    expect(read("features/gift/GiftSheet.tsx")).toMatch(/confirmWalletPayment\([^;]*, "gift"\)/);
    expect(read("app/security.tsx")).toMatch(/title="Gifts"[^\n]*change\("gifts", v\)/);
  });
  it("names the phone's own unlock", () => {
    expect(lockName("face", true)).toBe("Face ID");
    expect(lockName("passcode", false)).toBe("PIN");
  });
});

describe("wallet payments ask for Face ID or the passcode first", () => {
  it("every spend from the wallet, in every file, is guarded", () => {
    const sites = files(SRC).filter((f) => SPENDS.test(readFileSync(f, "utf8")) && !f.includes("/lib/"));
    expect(sites.length).toBeGreaterThanOrEqual(5);
    const bad = sites.filter((f) => unguardedSpends(readFileSync(f, "utf8")) > 0).map((f) => relative(SRC, f));
    expect(bad).toEqual([]);
  });
  it("🔴 the check has teeth", () => {
    expect(unguardedSpends("const pay = async () => { setBusy(true); await getApi().buyTopup({}); }")).toBe(1);
    expect(unguardedSpends('const pay = async () => { if (!(await confirmWalletPayment("Pay"))) return; await getApi().buyTopup({}); }')).toBe(0);
    // a confirm in an EARLIER function doesn't cover a later spend
    expect(unguardedSpends('const a = async () => { if (!(await confirmWalletPayment("x"))) return; }; const b = async () => { await api.sendGift({}); }')).toBe(1);
  });
  it("a cancelled or failed unlock pays nothing", () => {
    const lock = read("lib/device-lock.ts");
    const fn = lock.slice(lock.indexOf("export async function confirmWalletPayment"));
    expect(fn).toMatch(/return \(await unlock\(what\)\) === "ok";/);
  });
});

describe("the wallet balance stays hidden until unlocked", () => {
  it("on the wallet page and on the Profile card", () => {
    const wallet = read("app/wallet.tsx");
    expect(wallet).toMatch(/const visible = shown && \(!locks\.walletBalance \|\| balanceOpen\);/);
    expect(wallet).toMatch(/if \(await openBalance\(\)\) setShown\(true\);/);
    expect(wallet).not.toMatch(/value=\{shown \?/);
    expect(read("features/wallet/WalletCard.tsx")).toMatch(/w\.coin\.hideBalance \|\| \(locks\.walletBalance && !balanceOpen\)/);
  });
  it("and hides again when the app goes to the background", () => {
    expect(read("lib/device-lock.ts")).toMatch(/st !== "active" && balanceOpen\) \{\s*balanceOpen = false;/);
  });
  it("Private History opens through the lock, not a 'soon' row", () => {
    expect(read("app/history.tsx")).toMatch(/unlockPrivateHistory\(\)/);
    const settings = read("app/settings.tsx");
    expect(settings).toMatch(/\/security/);
    expect(settings).not.toMatch(/Private History[^\n]*soon/i);
  });
});
