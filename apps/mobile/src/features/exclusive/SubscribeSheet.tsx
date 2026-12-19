/**
 * Subscribe to a creator's Exclusive from the Frenz Coin wallet — Android only (profile-exclusive.ts: never in the
 * iPhone app, App Review 3.1.1). The person picks a duration; the server prices it (price + the purchase fee, the same
 * numbers it sent) and takes AVAILABLE coins only, granting access in the same transaction (POST /api/sub/wallet-pay).
 * Nothing is taken if anything is refused. A short balance offers the wallet to top up.
 */
import type { AppExclusive, CoinWallet } from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Alert, Pressable, View } from "react-native";

import { SwitchRow } from "@/components/forms";
import { Sheet } from "@/components/Sheet";
import { AppText, Button, Notice } from "@/components/ui";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

import { usdText } from "./exclusive-rules";
import { monthsLabel } from "./profile-exclusive";

export function SubscribeSheet({ visible, creatorId, creatorName, ex, onClose, onSubscribed }: { visible: boolean; creatorId: string; creatorName: string; ex: AppExclusive; onClose(): void; onSubscribed(until: string | null): void }) {
  const { theme } = useTheme();
  const router = useRouter();
  const options = ex.quote?.options.length ? ex.quote.options : ex.quote ? [{ months: 1, totalCents: ex.quote.totalCents, regularTotalCents: ex.quote.totalCents, savingsPercent: 0, promotion: null }] : [];
  const [months, setMonths] = useState(options[0]?.months ?? 1);
  const [renew, setRenew] = useState(true);
  const [wallet, setWallet] = useState<CoinWallet | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const picked = options.find((o) => o.months === months) ?? options[0];

  useEffect(() => {
    if (!visible) return;
    const ctl = new AbortController();
    getApi()
      .coinWallet(ctl.signal)
      .then((w) => !ctl.signal.aborted && setWallet(w), () => undefined);
    return () => ctl.abort();
  }, [visible]);

  const short = !!wallet && !!picked && wallet.availableCents < picked.totalCents;

  const pay = () => {
    if (!picked || busy) return;
    Alert.alert(`Subscribe to ${creatorName}?`, `${usdText(picked.totalCents)} for ${monthsLabel(picked.months)}, from your Frenz Coin wallet. This includes the ${ex.quote?.feePercent ?? 0}% purchase fee.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Pay",
        onPress: () => {
          setBusy(true);
          setError(null);
          getApi()
            .subWalletPay({ creatorId, months: picked.months as 1 | 3 | 6 | 12, promotionId: picked.promotion?.id ?? null, autoRenew: renew })
            .then(
              (r) => {
                setBusy(false);
                onSubscribed(r.periodEnd);
                onClose();
                Alert.alert("You're subscribed", `Every exclusive post from ${creatorName} is unlocked.`);
              },
              (e: unknown) => {
                setBusy(false);
                setError(e instanceof Error && e.message ? e.message : "That didn't go through. Nothing was taken.");
              },
            );
        },
      },
    ]);
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={`Subscribe to ${creatorName}`}>
      <View style={{ gap: theme.spacing.md, paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.lg }}>
        <AppText tone="secondary">Unlocks every exclusive post for the time you choose.</AppText>
        <View style={{ gap: theme.spacing.sm }}>
          {options.map((o) => {
            const on = o.months === months;
            return (
              <Pressable
                key={o.months}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                onPress={() => setMonths(o.months)}
                style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: theme.spacing.md, borderRadius: theme.radius.md, borderWidth: on ? 2 : 1, borderColor: on ? theme.colors.accent : theme.colors.border, backgroundColor: theme.colors.surface }}
              >
                <View style={{ gap: 2 }}>
                  <AppText variant="bodyStrong">{monthsLabel(o.months)}</AppText>
                  {o.promotion ? (
                    <AppText variant="caption" tone="accent">
                      {o.promotion.name}
                    </AppText>
                  ) : o.savingsPercent > 0 ? (
                    <AppText variant="caption" tone="accent">
                      Save {o.savingsPercent}%
                    </AppText>
                  ) : null}
                </View>
                <View style={{ alignItems: "flex-end" }}>
                  <AppText variant="bodyStrong">{usdText(o.totalCents)}</AppText>
                  {o.regularTotalCents > o.totalCents ? (
                    <AppText variant="caption" tone="secondary" style={{ textDecorationLine: "line-through" }}>
                      {usdText(o.regularTotalCents)}
                    </AppText>
                  ) : null}
                </View>
              </Pressable>
            );
          })}
        </View>
        <AppText variant="caption" tone="secondary">
          Prices include the {ex.quote?.feePercent ?? 0}% purchase fee. The creator receives their full price.
        </AppText>
        <SwitchRow title="Renew from my wallet" detail="Renews at the end of the period if your wallet has enough. Turn it off any time." value={renew} onChange={setRenew} last />
        {wallet ? (
          <AppText variant="caption" tone="secondary">
            Wallet: {usdText(wallet.availableCents)} available
          </AppText>
        ) : null}
        {error ? <Notice tone="error">{error}</Notice> : null}
        {short ? (
          <>
            <Notice tone="info">Your wallet doesn&apos;t have enough for this. Top it up, then come back.</Notice>
            <Button
              label="Open wallet"
              icon="wallet-outline"
              onPress={() => {
                onClose();
                router.push("/wallet");
              }}
            />
          </>
        ) : (
          <Button label={busy ? "Paying…" : picked ? `Pay ${usdText(picked.totalCents)}` : "Subscribe"} onPress={pay} disabled={!picked || busy} loading={busy} />
        )}
      </View>
    </Sheet>
  );
}
