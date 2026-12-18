/**
 * Add Frenz Coins by bank transfer (0357): the Frenz Bachs account number and your own wallet number to put in the
 * narration. Any amount, from any Nigerian bank. Moves no money: when the transfer arrives, Bachs tells the server and the
 * coins are added (or our team matches it by hand if the wallet number was left out).
 */
import { fcText, type BankTransferInfo } from "@frenzsave/sdk";
import * as Clipboard from "expo-clipboard";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { AppText, Icon, Notice } from "@/components/ui";
import { chatTime } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

import { nairaText } from "./deposit";

const STATUS = { credited: "Added", unmatched: "Being checked", rejected: "Not added" } as const;

function Row({ label, value, copy }: { label: string; value: string; copy?: boolean }) {
  const { theme } = useTheme();
  const [done, setDone] = useState(false);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm, paddingVertical: 10 }}>
      <AppText variant="caption" tone="secondary" style={{ width: 110 }}>
        {label}
      </AppText>
      <AppText variant="bodyStrong" style={{ flex: 1 }} selectable>
        {value}
      </AppText>
      {copy ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Copy ${label.toLowerCase()}`}
          hitSlop={8}
          onPress={() => void Clipboard.setStringAsync(value).then(() => (setDone(true), setTimeout(() => setDone(false), 1500)))}
          style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, height: 30, borderRadius: theme.radius.pill, backgroundColor: theme.colors.fill }}
        >
          <Icon name={done ? "checkmark" : "copy-outline"} size={14} />
          <AppText variant="caption">{done ? "Copied" : "Copy"}</AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

export function BankTransferPanel({ info, centsPerCoin }: { info: BankTransferInfo; centsPerCoin: number }) {
  const { theme } = useTheme();
  if (!info.account || !info.walletNumber) return null;
  const hold = info.holdHours > 0 ? (info.holdHours === 1 ? "1 hour" : `${info.holdHours} hours`) : null;
  return (
    <View style={{ gap: theme.spacing.md }}>
      <View style={{ paddingHorizontal: theme.spacing.md, borderRadius: theme.radius.md, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border }}>
        <Row label="Bank" value={info.account.bankName} />
        <Row label="Account number" value={info.account.accountNumber} copy />
        <Row label="Account name" value={info.account.accountName} />
        <Row label="Narration" value={info.walletNumber} copy />
        {info.koboPerUsd ? <Row label="Rate" value={`${nairaText(info.koboPerUsd)} = $1.00`} /> : null}
      </View>
      <Notice tone="info">
        {`Put your wallet number ${info.walletNumber} in the transfer narration, then send any amount. Bachs takes 1% (at most ₦300) and the rest becomes Frenz Coins at the rate above${hold ? `, spendable after ${hold}` : ""}. Without the wallet number our team matches it by hand, which takes longer.`}
      </Notice>
      {info.recent.length ? (
        <View style={{ gap: 4 }}>
          <AppText variant="caption" tone="secondary">
            Your transfers
          </AppText>
          {info.recent.map((t) => (
            <View key={t.id} style={{ flexDirection: "row", justifyContent: "space-between", paddingVertical: 6 }}>
              <AppText variant="caption">
                {nairaText(t.paidMinor)} · {chatTime(t.receivedAt)}
              </AppText>
              <AppText variant="caption" tone={t.status === "credited" ? "accent" : "secondary"}>
                {STATUS[t.status]}
                {t.amountCents !== null ? ` ${fcText(t.amountCents, centsPerCoin)}` : ""}
              </AppText>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
