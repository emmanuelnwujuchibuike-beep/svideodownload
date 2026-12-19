/**
 * Get Frenz Coins on iPhone: the coin packs the server offers, each with Apple's own price from StoreKit, bought with
 * in-app purchase. No other way to pay is shown or linked here (App Store 3.1.1).
 */
import { fcText, type AppleTxResult } from "@frenzsave/sdk";
import type { Product } from "expo-iap";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { Sheet } from "@/components/Sheet";
import { AppText, Icon, Notice } from "@/components/ui";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

import { APPLE_COINS_NOTE, coinPacks, resultLine, type CoinPack } from "./apple-coins";
import { buyPack, storeProducts } from "./storekit";

type Row = CoinPack & { product: Product };

export function GetCoinsSheet({ visible, userId, centsPerCoin, onClose, onDone }: { visible: boolean; userId: string; centsPerCoin: number; onClose(): void; onDone(): void }) {
  const { theme } = useTheme();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ tone: "success" | "info" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (!visible) return;
    let live = true;
    void getApi()
      .appleProducts()
      .then(async (view) => {
        const packs = coinPacks(view);
        const products = await storeProducts(packs.map((p) => p.productId));
        return packs.flatMap((p) => {
          const product = products.find((x) => x.id === p.productId);
          return product ? [{ ...p, product }] : [];
        });
      })
      .then(
        (r) => live && setRows(r),
        () => live && setRows([]),
      );
    return () => {
      live = false;
    };
  }, [visible]);

  const buy = async (row: Row) => {
    if (busy) return;
    setBusy(row.productId);
    setResult(null);
    try {
      const r: AppleTxResult | null = await buyPack(row.productId, userId);
      if (r) {
        setResult(resultLine(r));
        if (r.ok) onDone();
      }
    } catch (e) {
      setResult({ tone: "error", text: e instanceof Error ? e.message : "The purchase didn't go through." });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Get Frenz Coins">
      <View style={{ paddingHorizontal: theme.spacing.lg, gap: theme.spacing.md, paddingBottom: theme.spacing.lg }}>
        {rows === null ? <ActivityIndicator color={theme.colors.textSecondary} /> : null}
        {rows?.length === 0 ? <Notice>Coin packs aren&apos;t available on iPhone right now.</Notice> : null}
        {rows?.map((row) => (
          <Pressable
            key={row.productId}
            accessibilityRole="button"
            accessibilityLabel={`${fcText(row.coinCents, centsPerCoin)} for ${row.product.displayPrice}`}
            disabled={!!busy}
            onPress={() => void buy(row)}
            style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, padding: theme.spacing.md, borderRadius: theme.radius.lg, backgroundColor: theme.colors.fill, opacity: pressed || (busy && busy !== row.productId) ? 0.6 : 1 })}
          >
            <Icon name="wallet-outline" size={22} color={theme.colors.accentInk} />
            <AppText variant="bodyStrong" style={{ flex: 1 }}>
              {fcText(row.coinCents, centsPerCoin)}
            </AppText>
            {busy === row.productId ? <ActivityIndicator color={theme.colors.textSecondary} /> : <AppText variant="bodyStrong">{row.product.displayPrice}</AppText>}
          </Pressable>
        ))}
        {result ? <Notice tone={result.tone}>{result.text}</Notice> : null}
        <AppText variant="caption" tone="secondary">
          {APPLE_COINS_NOTE}
        </AppText>
      </View>
    </Sheet>
  );
}
