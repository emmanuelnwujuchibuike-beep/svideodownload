/**
 * Gift cards & codes — the website's store (0351), paid from the Frenz Coin wallet. Opened from the Wallet. A code is
 * used outside the app (on Netflix, Steam, a phone network…), so it is paid from the wallet, not Apple in-app purchase.
 *
 * The server prices every purchase again (the price the member saw must equal its own), takes the coins with the order
 * in one transaction and asks the supplier. Nothing is credited or charged here. A code is shown only to its buyer, and
 * every opening is logged.
 */
import { FrenzsaveError, fcText, giftKey, type CoinWallet, type StoreCode, type StoreOrder, type StoreProduct } from "@frenzsave/sdk";
import * as Clipboard from "expo-clipboard";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, TextInput, View } from "react-native";

import { GlassSurface } from "@/components/Glass";
import { Sheet } from "@/components/Sheet";
import { AppText, Button, Card, EmptyState, Icon, Notice, Screen, ScreenHeader, Segmented } from "@/components/ui";
import { categoriesOf, faceValueText, filterProducts, ORDER_POLL_LIMIT, ORDER_POLL_MS, STAGE_TEXT } from "@/features/store/store-spec";
import { getApi } from "@/lib/api";
import { confirmWalletPayment } from "@/lib/device-lock";
import { chatTime } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

type Tab = "shop" | "codes";
const TABS: { value: Tab; label: string }[] = [
  { value: "shop", label: "Shop" },
  { value: "codes", label: "My codes" },
];

function errText(e: unknown, fallback: string) {
  return e instanceof FrenzsaveError && e.message ? e.message : fallback;
}

function ProductRow({ p, perCoin, onPress }: { p: StoreProduct; perCoin: number; onPress(): void }) {
  const { theme } = useTheme();
  const face = faceValueText(p.faceValueMinor, p.faceCurrency);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${p.name}, ${fcText(p.priceCents, perCoin)}`} onPress={onPress} style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingVertical: 10 }}>
      <View style={{ width: 52, height: 52, borderRadius: 12, overflow: "hidden", backgroundColor: theme.colors.fill, alignItems: "center", justifyContent: "center" }}>
        {p.imageUrl ? <Image source={{ uri: p.imageUrl }} style={{ width: 52, height: 52 }} resizeMode="cover" accessibilityIgnoresInvertColors /> : <Icon name="card-outline" size={22} />}
      </View>
      <View style={{ flex: 1 }}>
        <AppText variant="bodyStrong" numberOfLines={1}>
          {p.name}
        </AppText>
        <AppText variant="caption" tone="secondary" numberOfLines={1}>
          {[face, p.redemptionCountry ? `Redeems in ${p.redemptionCountry}` : null].filter(Boolean).join(" · ")}
        </AppText>
      </View>
      <AppText variant="bodyStrong">{fcText(p.priceCents, perCoin)}</AppText>
    </Pressable>
  );
}

/** An order as it stands, kept fresh while the supplier works, with the code once it's ready. */
function OrderView({ order, onChange }: { order: StoreOrder; onChange(o: StoreOrder): void }) {
  const { theme } = useTheme();
  const [code, setCode] = useState<StoreCode | null>(null);
  const [revealing, setRevealing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const stage = STAGE_TEXT[order.stage] ?? STAGE_TEXT.needs_attention;

  // poll while it's being worked on; stop when it's settled or after the limit
  useEffect(() => {
    if (stage.done) return;
    let n = 0;
    let stop = false;
    const tick = () => {
      if (stop || n++ >= ORDER_POLL_LIMIT) return;
      getApi()
        .storeOrder(order.id)
        .then(
          (o) => !stop && onChange(o),
          () => undefined,
        )
        .finally(() => !stop && setTimeout(tick, ORDER_POLL_MS));
    };
    const t = setTimeout(tick, ORDER_POLL_MS);
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [order.id, stage.done, onChange]);

  const reveal = async () => {
    setRevealing(true);
    setError(null);
    try {
      setCode(await getApi().revealStoreCode(order.id));
    } catch (e) {
      setError(errText(e, "Your code can't be opened right now. Try again."));
    } finally {
      setRevealing(false);
    }
  };

  return (
    <View style={{ gap: theme.spacing.md }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
        {stage.done ? <Icon name={order.stage === "delivered" ? "checkmark-circle" : "information-circle"} size={22} color={theme.colors.accentInk} /> : <ActivityIndicator color={theme.colors.textSecondary} />}
        <AppText variant="bodyStrong">{stage.label}</AppText>
      </View>
      <AppText tone="secondary">{order.failureReason && order.stage === "returned" ? `${stage.body} (${order.failureReason})` : stage.body}</AppText>
      {order.stage === "delivered" ? (
        code ? (
          <GlassSurface style={{ padding: theme.spacing.md, borderRadius: theme.radius.lg, gap: theme.spacing.sm }}>
            {(
              [
                ["Code", code.code],
                ["PIN", code.pin],
                ["Serial", code.serial],
              ] as const
            )
              .filter(([, v]) => !!v)
              .map(([label, v]) => (
                <View key={label} style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
                  <AppText variant="caption" tone="secondary" style={{ width: 56 }}>
                    {label}
                  </AppText>
                  <AppText variant="bodyStrong" selectable style={{ flex: 1, fontVariant: ["tabular-nums"] }}>
                    {v}
                  </AppText>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Copy ${label}`} hitSlop={8} onPress={() => void Clipboard.setStringAsync(v ?? "")}>
                    <Icon name="copy-outline" size={18} />
                  </Pressable>
                </View>
              ))}
          </GlassSurface>
        ) : (
          <Button label={revealing ? "Opening…" : "Show my code"} icon="eye-outline" disabled={revealing} onPress={() => void reveal()} />
        )
      ) : null}
      {order.instructions && order.stage === "delivered" ? (
        <AppText variant="caption" tone="secondary">
          {order.instructions}
        </AppText>
      ) : null}
      {error ? <Notice tone="error">{error}</Notice> : null}
    </View>
  );
}

function BuySheet({ product, coin, onClose, onBought }: { product: StoreProduct | null; coin: CoinWallet; onClose(): void; onBought(): void }) {
  const { theme } = useTheme();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; short: boolean } | null>(null);
  const [order, setOrder] = useState<StoreOrder | null>(null);
  // one key per product the member decides to buy: a retry after a dropped connection finds the same order
  const key = useRef<{ id: string; cents: number; key: string } | null>(null);

  if (!product) return null;
  const short = coin.availableCents < product.priceCents;
  const face = faceValueText(product.faceValueMinor, product.faceCurrency);

  const buy = async () => {
    if (busy) return;
    if (key.current?.id !== product.id || key.current.cents !== product.priceCents) key.current = { id: product.id, cents: product.priceCents, key: giftKey().replace("gift_", "store_") };
    if (!(await confirmWalletPayment(`Pay ${fcText(product.priceCents, coin.centsPerCoin)} from your wallet`))) return;
    setBusy(true);
    setError(null);
    try {
      const o = await getApi().buyStoreProduct({ productId: product.id, expectedCents: product.priceCents, country: product.redemptionCountry, idempotencyKey: key.current.key });
      key.current = null;
      setOrder(o);
      onBought();
    } catch (e) {
      const reason = e instanceof FrenzsaveError ? (e.details as { reason?: string } | undefined)?.reason : undefined;
      setError({ text: errText(e, "Nothing was taken. Try again."), short: reason === "insufficient" });
    } finally {
      setBusy(false);
    }
  };

  const confirm = () =>
    Alert.alert(
      `Buy ${product.name}?`,
      `${fcText(product.priceCents, coin.centsPerCoin)} will be taken from your wallet.${product.redemptionCountry ? ` This code only works in ${product.redemptionCountry}.` : ""} Codes can't be returned once delivered.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Buy", onPress: () => void buy() },
      ],
    );

  return (
    <Sheet visible onClose={onClose} title={product.name}>
      <View style={{ paddingHorizontal: theme.spacing.lg, gap: theme.spacing.md }}>
        {order ? (
          <OrderView order={order} onChange={setOrder} />
        ) : (
          <>
            {product.imageUrl ? <Image source={{ uri: product.imageUrl }} style={{ height: 120, borderRadius: theme.radius.lg }} resizeMode="contain" accessibilityIgnoresInvertColors /> : null}
            <View style={{ gap: 4 }}>
              {face ? <AppText variant="bodyStrong">Worth {face}</AppText> : null}
              {product.redemptionCountry ? <AppText tone="secondary">Redeems in {product.redemptionCountry} only</AppText> : null}
              {product.instructions ? (
                <AppText variant="caption" tone="secondary">
                  {product.instructions}
                </AppText>
              ) : null}
            </View>
            <AppText variant="title">{fcText(product.priceCents, coin.centsPerCoin)}</AppText>
            <AppText variant="caption" tone="secondary">
              You have {fcText(coin.availableCents, coin.centsPerCoin)} to spend.
            </AppText>
            {error ? <Notice tone="error">{error.text}</Notice> : null}
            {short || error?.short ? (
              <Button label="Add Frenz Coins" variant="outline" icon="add-circle-outline" onPress={() => (onClose(), router.push("/wallet"))} />
            ) : null}
            <Button label={busy ? "Buying…" : "Pay from wallet"} icon="wallet-outline" disabled={busy || short} onPress={confirm} />
          </>
        )}
      </View>
    </Sheet>
  );
}

export default function StoreScreen() {
  const { theme } = useTheme();
  const [tab, setTab] = useState<Tab>("shop");
  const [products, setProducts] = useState<StoreProduct[] | null>(null);
  const [orders, setOrders] = useState<StoreOrder[] | null>(null);
  const [coin, setCoin] = useState<CoinWallet | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [buying, setBuying] = useState<StoreProduct | null>(null);
  const [openOrder, setOpenOrder] = useState<StoreOrder | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    const ctl = new AbortController();
    const api = getApi();
    Promise.allSettled([api.storeProducts(ctl.signal), api.coinWallet(ctl.signal), api.storeOrders(ctl.signal)]).then(([p, c, o]) => {
      if (ctl.signal.aborted) return;
      if (p.status === "fulfilled") setProducts(p.value);
      else setError(errText(p.reason, "Couldn't load the store."));
      if (c.status === "fulfilled") setCoin(c.value);
      // airtime, data and bills (0358) live on their own screen: only codes here
      setOrders(o.status === "fulfilled" ? o.value.filter((x) => x.kind !== "topup") : []);
    });
    return () => ctl.abort();
  }, [nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const cats = useMemo(() => categoriesOf(products ?? []), [products]);
  const shown = useMemo(() => filterProducts(products ?? [], category, q), [products, category, q]);
  const perCoin = coin?.centsPerCoin ?? 100;

  return (
    <Screen edges={[]}>
      <ScreenHeader title="Gift cards & codes" />
      {coin ? (
        <GlassSurface style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm, padding: theme.spacing.md, borderRadius: theme.radius.lg }}>
          <Icon name="wallet-outline" size={18} color={theme.colors.accentInk} />
          <AppText variant="bodyStrong" style={{ flex: 1 }}>
            {fcText(coin.availableCents, perCoin)} to spend
          </AppText>
          <AppText variant="caption" tone="secondary">
            Paid from your wallet
          </AppText>
        </GlassSurface>
      ) : null}
      <Segmented<Tab> label="Store" options={TABS} value={tab} onChange={setTab} />

      {error ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Notice tone="error">{error}</Notice>
          <Button label="Try again" variant="outline" icon="refresh" onPress={() => (setError(null), reload())} />
        </View>
      ) : tab === "shop" ? (
        !products ? (
          <ActivityIndicator color={theme.colors.textSecondary} />
        ) : !products.length ? (
          <Card>
            <EmptyState icon="card-outline" title="Nothing in the store yet" body="Gift cards and codes show up here when they're available." tag={null} />
          </Card>
        ) : (
          <>
            <GlassSurface style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, height: 44, borderRadius: theme.radius.pill }}>
              <Icon name="search" size={18} color={theme.colors.textSecondary} />
              <TextInput accessibilityLabel="Search gift cards" value={q} onChangeText={setQ} placeholder="Search" placeholderTextColor={theme.colors.textSecondary} style={{ flex: 1, color: theme.colors.text, fontSize: 16 }} />
            </GlassSurface>
            {cats.length > 1 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: theme.spacing.sm }}>
                {[null, ...cats].map((c) => {
                  const on = category === c;
                  return (
                    <Pressable key={c ?? "all"} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => setCategory(c)} style={{ paddingHorizontal: 14, height: 36, justifyContent: "center", borderRadius: theme.radius.pill, backgroundColor: on ? theme.colors.text : theme.colors.surface, borderWidth: 1, borderColor: on ? theme.colors.text : theme.colors.border }}>
                      <AppText variant="bodyStrong" style={{ fontSize: 14, color: on ? theme.colors.background : theme.colors.text }}>
                        {c ?? "All"}
                      </AppText>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}
            <View>
              {shown.map((p) => (
                <ProductRow key={p.id} p={p} perCoin={perCoin} onPress={() => setBuying(p)} />
              ))}
              {!shown.length ? (
                <AppText tone="secondary" style={{ textAlign: "center", paddingVertical: theme.spacing.lg }}>
                  Nothing matches.
                </AppText>
              ) : null}
            </View>
          </>
        )
      ) : !orders ? (
        <ActivityIndicator color={theme.colors.textSecondary} />
      ) : !orders.length ? (
        <Card>
          <EmptyState icon="receipt-outline" title="No codes yet" body="Codes you buy show up here, ready to open any time." tag={null} />
        </Card>
      ) : (
        <View>
          {orders.map((o) => (
            <Pressable key={o.id} accessibilityRole="button" onPress={() => setOpenOrder(o)} style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingVertical: 10 }}>
              <View style={{ flex: 1 }}>
                <AppText variant="bodyStrong" numberOfLines={1}>
                  {o.productName}
                </AppText>
                <AppText variant="caption" tone="secondary">
                  {[STAGE_TEXT[o.stage]?.label, chatTime(o.createdAt)].filter(Boolean).join(" · ")}
                </AppText>
              </View>
              <AppText variant="bodyStrong">−{fcText(o.priceCents, perCoin)}</AppText>
              <Icon name="chevron-forward" size={16} color={theme.colors.textSecondary} />
            </Pressable>
          ))}
        </View>
      )}

      {coin ? <BuySheet key={buying?.id ?? "none"} product={buying} coin={coin} onClose={() => (setBuying(null), reload())} onBought={() => undefined} /> : null}
      <Sheet visible={!!openOrder} onClose={() => (setOpenOrder(null), reload())} title={openOrder?.productName ?? ""}>
        <View style={{ paddingHorizontal: theme.spacing.lg }}>{openOrder ? <OrderView order={openOrder} onChange={setOpenOrder} /> : null}</View>
      </Sheet>
    </Screen>
  );
}
