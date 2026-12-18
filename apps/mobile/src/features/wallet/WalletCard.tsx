/**
 * The wallet's way in, on your own Profile (the app keeps the wallet inside Profile, not as its own page in the
 * menu): a glass card with both balances that opens the wallet. Nothing at all while Frenz Coin is off or the
 * balance can't be read (fail open: the profile never waits on it). With the balance lock on (Security), the amounts
 * stay hidden until the wallet page has been unlocked with Face ID or the passcode.
 */
import { coinText, fcText, type CoinWallet, type GiftCoinWallet } from "@frenzsave/sdk";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, View } from "react-native";

import { GlassSurface } from "@/components/Glass";
import { AppText, Icon } from "@/components/ui";
import { getApi } from "@/lib/api";
import { useLocks } from "@/lib/device-lock";
import { useTheme } from "@/theme/ThemeProvider";

export function WalletCard() {
  const router = useRouter();
  const { theme } = useTheme();
  const { locks, balanceOpen } = useLocks();
  const [w, setW] = useState<{ coin: CoinWallet; gift: GiftCoinWallet | null } | null>(null);

  useFocusEffect(
    useCallback(() => {
      const ctl = new AbortController();
      const api = getApi();
      void Promise.all([api.coinWallet(ctl.signal), api.giftGallery(ctl.signal).then((g) => g.wallet, () => null)]).then(
        ([coin, gift]) => !ctl.signal.aborted && setW(coin.enabled ? { coin, gift } : null),
        () => undefined,
      );
      return () => ctl.abort();
    }, []),
  );

  if (!w) return null;
  // Hidden by the person's own choice, or behind Face ID / passcode until the wallet page unlocks it.
  const hidden = w.coin.hideBalance || (locks.walletBalance && !balanceOpen);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Wallet" onPress={() => router.push("/wallet")} style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.98 : 1 }] })}>
      <GlassSurface interactive style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingHorizontal: theme.spacing.lg, paddingVertical: 12, borderRadius: theme.radius.lg }}>
        <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.accentSoft }}>
          <Icon name="wallet-outline" size={19} color={theme.colors.accentInk} />
        </View>
        <View style={{ flex: 1 }}>
          <AppText variant="bodyStrong">Wallet</AppText>
          <AppText variant="caption" tone="secondary" numberOfLines={1}>
            {hidden ? "Balance hidden" : `${fcText(w.coin.availableCents, w.coin.centsPerCoin)}${w.gift ? ` · ${coinText(w.gift.available)} Gift Coins` : ""}`}
          </AppText>
        </View>
        <Icon name="chevron-forward" size={18} color={theme.colors.textSecondary} />
      </GlassSurface>
    </Pressable>
  );
}
