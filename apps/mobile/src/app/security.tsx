/**
 * Face ID & passcode (owner 2026-12-18): Private History, the wallet balance and wallet payments, each locked with
 * Face ID, Touch ID or the phone's passcode. All on by default; turning one off asks for the unlock first. Kept on
 * this phone only.
 */
import { useEffect, useState } from "react";
import { Alert, Platform } from "react-native";

import { SwitchRow } from "@/components/forms";
import { Card, Notice, Screen, ScreenHeader } from "@/components/ui";
import { lockKind, lockLabel, saveLocks, unlock, useLocks } from "@/lib/device-lock";
import { needsAuthToChange, type LockKind, type LockSettings } from "@/lib/lock-rules";

export default function SecurityScreen() {
  const { locks } = useLocks();
  const [kind, setKind] = useState<LockKind | null>(null);
  useEffect(() => {
    let live = true;
    void lockKind().then((k) => live && setKind(k));
    return () => {
      live = false;
    };
  }, []);
  const name = kind ? lockLabel(kind) : Platform.OS === "ios" ? "Face ID" : "your PIN";
  const title = kind === "face" || kind === "fingerprint" || kind === "iris" ? `${name} and passcode` : name;

  const change = async (k: keyof LockSettings, to: boolean) => {
    if (needsAuthToChange(locks[k], to)) {
      const r = await unlock("Turn off this lock");
      if (r !== "ok") {
        if (r === "failed") Alert.alert("Not changed", "That didn't unlock. Try again.");
        return;
      }
    }
    await saveLocks({ ...locks, [k]: to });
  };

  return (
    <Screen edges={[]}>
      <ScreenHeader title={Platform.OS === "ios" ? "Face ID & passcode" : "Unlock & PIN"} subtitle={`Use ${title} to protect what's private on this phone.`} />
      {kind === "none" ? <Notice tone="info">This phone has no passcode set, so there&apos;s nothing to ask for. Set one in your phone&apos;s Settings to use these locks.</Notice> : null}
      <Card padded={false}>
        <SwitchRow title="Private History" detail={`Open Private only with ${name}`} value={locks.privateHistory} onChange={(v) => void change("privateHistory", v)} />
        <SwitchRow title="Wallet balance" detail={`Show your balances only after ${name}`} value={locks.walletBalance} onChange={(v) => void change("walletBalance", v)} />
        <SwitchRow title="Wallet payments" detail={`Confirm every payment from your wallet with ${name}`} value={locks.walletPayments} onChange={(v) => void change("walletPayments", v)} />
        <SwitchRow title="Gifts" detail={`Confirm every gift with ${name}`} value={locks.gifts} onChange={(v) => void change("gifts", v)} />
        <SwitchRow title="Secret chats" detail={`Open your end-to-end encrypted chats only with ${name}`} value={locks.secretChats} onChange={(v) => void change("secretChats", v)} last />
      </Card>
    </Screen>
  );
}
