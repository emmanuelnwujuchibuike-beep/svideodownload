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

/** `tile`: a square-ish grid tile (your Profile, beside Exclusive); otherwise a full-width row. */
export function WalletCard({ tile = false }: { tile?: boolean } = {}) {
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
  const line = hidden ? "Balance hidden" : `${fcText(w.coin.availableCents, w.coin.centsPerCoin)}${w.gift ? ` · ${coinText(w.gift.available)} Gift Coins` : ""}`;
  if (tile)
    return (
      <ProfileTile icon="wallet-outline" title="Wallet" line={line} onPress={() => router.push("/wallet")} />
    );
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Wallet" onPress={() => router.push("/wallet")} style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.98 : 1 }] })}>
      <GlassSurface interactive style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingHorizontal: theme.spacing.lg, paddingVertical: 12, borderRadius: theme.radius.lg }}>
        <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.accentSoft }}>
          <Icon name="wallet-outline" size={19} color={theme.colors.accentInk} />
        </View>
        <View style={{ flex: 1 }}>
          <AppText variant="bodyStrong">Wallet</AppText>
          <AppText variant="caption" tone="secondary" numberOfLines={1}>
            {line}
          </AppText>
        </View>
        <Icon name="chevron-forward" size={18} color={theme.colors.textSecondary} />
      </GlassSurface>
    </Pressable>
  );
}

/** One tile of the Profile's two-up grid (Wallet, Exclusive): the icon in its soft circle, the name, one line. */
export function ProfileTile({ icon, title, line, onPress }: { icon: React.ComponentProps<typeof Icon>["name"]; title: string; line: string; onPress(): void }) {
  const { theme } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${title}. ${line}`} onPress={onPress} style={({ pressed }) => ({ flex: 1, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
      <GlassSurface interactive style={{ flex: 1, gap: theme.spacing.sm, padding: theme.spacing.lg, borderRadius: theme.radius.lg, minHeight: 112 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <View style={{ width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.accentSoft }}>
            <Icon name={icon} size={20} color={theme.colors.accentInk} />
          </View>
          <Icon name="chevron-forward" size={16} color={theme.colors.textSecondary} />
        </View>
        <View style={{ gap: 2 }}>
          <AppText variant="bodyStrong">{title}</AppText>
          <AppText variant="caption" tone="secondary" numberOfLines={2}>
            {line}
          </AppText>
        </View>
      </GlassSurface>
    </Pressable>
  );
}
