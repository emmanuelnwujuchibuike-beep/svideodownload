/**
 * Wallet — opened from your Profile (the app keeps it there, not as its own page). Your Frenz Coins and Gift Coins,
 * adding Frenz Coins through the Bachs checkout (no Apple in-app purchase), converting between them, your coin activity
 * and your Gift Box. There is no Send here: coins go to people as gifts, from their profile or in a chat. Every amount is the server's (/api/coin/*, /api/gift/*); nothing is sample data.
 */
import {
  coinText,
  fcText,
  FrenzsaveError,
  giftKey,
  previewConversion,
  signedFcText,
  type CoinEntry,
  type CoinWallet,
  type ConversionDirection,
  type ConversionRules,
  type GiftBox,
  type GiftCoinWallet,
  type GiftHistoryItem,
} from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Platform, Pressable, TextInput, View } from "react-native";

import { GlassSurface } from "@/components/Glass";
import { Sheet } from "@/components/Sheet";
import { AppText, Button, Card, EmptyState, Icon, Notice, Screen, ScreenHeader, Segmented } from "@/components/ui";
import { useAuth } from "@/auth/AuthProvider";
import { AddCoinsSheet } from "@/features/wallet/AddCoinsSheet";
import { GetCoinsSheet } from "@/features/wallet/GetCoinsSheet";
import { recoverPurchases } from "@/features/wallet/storekit";
import { parseCoinAmount } from "@/features/wallet/amount";
import { Sticker } from "@/features/gift/Sticker";
import { isNigeriaUser } from "@/features/topups/topup-spec";
import { getApi } from "@/lib/api";
import { closeBalance, confirmWalletPayment, openBalance, useLocks } from "@/lib/device-lock";
import { chatTime } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

type Tab = "activity" | "received" | "sent";
const TABS: { value: Tab; label: string }[] = [
  { value: "activity", label: "Activity" },
  { value: "received", label: "Received" },
  { value: "sent", label: "Sent" },
];

/** Airtime, data & bills are for members in Nigeria: the phone's region or time zone says so. */
const NIGERIA = isNigeriaUser(Intl.DateTimeFormat().resolvedOptions().locale, Intl.DateTimeFormat().resolvedOptions().timeZone);
function errText(e: unknown, fallback: string) {
  return e instanceof FrenzsaveError && e.message ? e.message : fallback;
}

/** The plain-words note at the top of the wallet: what it is and what it isn't. */
function WhatThisIs() {
  const { theme } = useTheme();
  return (
    <View accessibilityRole="text" style={{ flexDirection: "row", gap: 10, padding: theme.spacing.md, borderRadius: theme.radius.md, backgroundColor: theme.colors.fill }}>
      <Icon name="information-circle-outline" size={20} color={theme.colors.textSecondary} />
      <AppText variant="caption" tone="secondary" style={{ flex: 1 }}>
        Frenz Wallet isn&apos;t a bank account. Frenz Coins and Gift Coins are for gifts and purchases on Frenz — they don&apos;t earn interest and aren&apos;t protected like money held at a bank.
      </AppText>
    </View>
  );
}

function Balance({ title, value, sub, icon }: { title: string; value: string; sub?: string | null; icon: "wallet-outline" | "gift-outline" }) {
  const { theme } = useTheme();
  return (
    <GlassSurface style={{ flex: 1, padding: theme.spacing.md, borderRadius: theme.radius.lg, gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon name={icon} size={16} color={theme.colors.accentInk} />
        <AppText variant="caption" tone="secondary">
          {title}
        </AppText>
      </View>
      <AppText variant="title" numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </AppText>
      {sub ? (
        <AppText variant="caption" tone="secondary" numberOfLines={2}>
          {sub}
        </AppText>
      ) : null}
    </GlassSurface>
  );
}

const DIRECTIONS: { value: ConversionDirection; label: string }[] = [
  { value: "fc_to_fgc", label: "To Gift Coins" },
  { value: "fgc_to_fc", label: "To Frenz Coins" },
];

function ConvertSheet({ visible, rules, coin, gift, onClose, onDone }: { visible: boolean; rules: ConversionRules | null; coin: CoinWallet; gift: GiftCoinWallet | null; onClose(): void; onDone(): void }) {
  const { theme } = useTheme();
  const [direction, setDirection] = useState<ConversionDirection>("fc_to_fgc");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = useRef<{ sig: string; key: string } | null>(null);

  const amount = parseCoinAmount(text);
  const preview = rules && amount ? previewConversion(rules, direction, amount) : null;
  const available = direction === "fc_to_fgc" ? coin.availableCents : (gift?.available ?? 0);
  const short = amount !== null && amount > available;
  const from = direction === "fc_to_fgc" ? "Frenz Coins" : "Gift Coins";
  const to = direction === "fc_to_fgc" ? "Gift Coins" : "Frenz Coins";

  const convert = async () => {
    if (!rules || !amount || !preview?.ok || short || busy) return;
    const sig = `${direction}:${amount}:${rules.version}`;
    if (key.current?.sig !== sig) key.current = { sig, key: giftKey().replace("gift_", "conv_") };
    if (!(await confirmWalletPayment(`Convert ${from} to ${to}`))) return;
    setBusy(true);
    setError(null);
    try {
      await getApi().convertCoins({ direction, amount, idempotencyKey: key.current.key, expectedVersion: rules.version });
      key.current = null;
      setText("");
      onDone();
    } catch (e) {
      setError(errText(e, "Nothing was converted. Try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Convert">
      <View style={{ paddingHorizontal: theme.spacing.lg, gap: theme.spacing.md }}>
        {!rules ? (
          <Notice tone="info">Converting isn&apos;t set up yet.</Notice>
        ) : (
          <>
            <Segmented
              label="Convert direction"
              options={DIRECTIONS}
              value={direction}
              onChange={(d) => (setDirection(d), setError(null))}
            />
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, height: 52, borderRadius: theme.radius.md, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface }}>
              <TextInput
                accessibilityLabel={`Amount of ${from}`}
                value={text}
                onChangeText={setText}
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor={theme.colors.textSecondary}
                style={{ flex: 1, color: theme.colors.text, fontSize: 22, fontFamily: theme.typography.title.fontFamily }}
              />
              <AppText tone="secondary">{from}</AppText>
            </View>
            <AppText variant="caption" tone="secondary">
              You have {coinText(available)} {from}.
            </AppText>
            {amount && preview ? (
              preview.ok ? (
                <AppText variant="bodyStrong">
                  You get {coinText(preview.net)} {to}
                  {preview.fee > 0 ? ` (fee ${coinText(preview.fee)})` : ""}
                </AppText>
              ) : (
                <Notice tone="error">{preview.reason === "below_fee" ? "That's too little to cover the fee." : `Convert from ${coinText(preview.min)} to ${coinText(preview.max)} ${from} at a time.`}</Notice>
              )
            ) : null}
            {short ? <Notice tone="error">That&apos;s more than you have.</Notice> : null}
            {error ? <Notice tone="error">{error}</Notice> : null}
            <Button label={busy ? "Converting…" : "Convert"} disabled={!preview?.ok || short || busy} onPress={() => void convert()} />
            <AppText variant="caption" tone="secondary" style={{ textAlign: "center" }}>
              The server prices it again when you confirm; a changed rate is refused, never applied silently.
            </AppText>
          </>
        )}
      </View>
    </Sheet>
  );
}

function ActivityRow({ e, perCoin }: { e: CoinEntry; perCoin: number }) {
  const { theme } = useTheme();
  const who = e.counterparty ? (e.counterparty.name ?? (e.counterparty.handle ? `@${e.counterparty.handle}` : null)) : null;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingVertical: 10 }}>
      <View style={{ flex: 1 }}>
        <AppText variant="bodyStrong" numberOfLines={1}>
          {e.title}
        </AppText>
        <AppText variant="caption" tone="secondary" numberOfLines={1}>
          {[who, chatTime(e.at), e.status !== "completed" ? e.status : null].filter(Boolean).join(" · ")}
        </AppText>
      </View>
      <AppText variant="bodyStrong" tone={e.amountCents > 0 ? "accent" : "primary"}>
        {signedFcText(e.amountCents, perCoin)}
      </AppText>
    </View>
  );
}

function GiftRow({ g, box }: { g: GiftHistoryItem; box: GiftBox }) {
  const { theme } = useTheme();
  const who = g.other ? (g.other.handle ? `@${g.other.handle}` : g.other.name) : null;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingVertical: 10 }}>
      <View style={{ width: 44, height: 44, borderRadius: 12, overflow: "hidden", backgroundColor: theme.colors.fill, alignItems: "center", justifyContent: "center" }}>
        <Sticker url={g.sticker.imageUrl} size={44} />
      </View>
      <View style={{ flex: 1 }}>
        <AppText variant="bodyStrong" numberOfLines={1}>
          {g.sticker.name}
          {g.batch.size > 1 ? ` · ${g.batch.index} of ${g.batch.size}` : ""}
        </AppText>
        <AppText variant="caption" tone="secondary" numberOfLines={1}>
          {[box === "received" ? (who ? `From ${who}` : null) : who ? `To ${who}` : null, chatTime(g.at), g.status === "pending" ? "on hold" : g.status === "reversed" ? "reversed" : null].filter(Boolean).join(" · ")}
        </AppText>
        {g.note ? (
          <AppText variant="caption" numberOfLines={2}>
            “{g.note}”
          </AppText>
        ) : null}
      </View>
      <AppText variant="bodyStrong" tone={box === "received" ? "accent" : "primary"}>
        {box === "received" ? "+" : "−"}
        {coinText(g.amountFgc)}
      </AppText>
    </View>
  );
}

export default function WalletScreen() {
  const { theme } = useTheme();
  const router = useRouter();
  const [coin, setCoin] = useState<CoinWallet | null>(null);
  const [gift, setGift] = useState<GiftCoinWallet | null>(null);
  const [rules, setRules] = useState<ConversionRules | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  // The person's own "hide balance" choice (saved on the server). The balance lock (Security) hides it as well,
  // until Face ID or the passcode opens it for this visit.
  const [shown, setShown] = useState(true);
  const { locks, balanceOpen } = useLocks();
  const [tab, setTab] = useState<Tab>("activity");
  const [list, setList] = useState<{ tab: Tab; items: (CoinEntry | GiftHistoryItem)[]; next: string | null; nonce: number } | null>(null);
  const [more, setMore] = useState(false);
  const [converting, setConverting] = useState(false);
  const [adding, setAdding] = useState(false);
  // iPhone: coins from Apple only (features/wallet/GetCoinsSheet); a purchase left unfinished last time is sent again
  const ios = Platform.OS === "ios";
  const userId = useAuth().session?.user.id ?? null;
  const [getting, setGetting] = useState(false);
  useEffect(() => {
    if (ios && userId) void recoverPurchases().then(() => setNonce((n) => n + 1));
  }, [ios, userId]);

  useEffect(() => {
    const ctl = new AbortController();
    const api = getApi();
    Promise.allSettled([api.coinWallet(ctl.signal), api.giftGallery(ctl.signal), api.conversionRules(ctl.signal)]).then(([c, g, r]) => {
      if (ctl.signal.aborted) return;
      if (c.status === "fulfilled") {
        setCoin(c.value);
        setShown((s) => (nonce === 0 ? !c.value.hideBalance : s));
        setError(null);
      } else setError(errText(c.reason, "Couldn't load your wallet."));
      setGift(g.status === "fulfilled" ? g.value.wallet : null);
      setRules(r.status === "fulfilled" ? r.value : null);
    });
    return () => ctl.abort();
  }, [nonce]);

  const load = useCallback(
    async (t: Tab, cursor: string | null, signal?: AbortSignal) => {
      const api = getApi();
      const page = t === "activity" ? await api.coinHistory(cursor, signal) : await api.giftHistory(t, cursor, signal);
      return { items: page.items as (CoinEntry | GiftHistoryItem)[], next: page.nextCursor };
    },
    [],
  );

  useEffect(() => {
    const ctl = new AbortController();
    load(tab, null, ctl.signal).then(
      (p) => !ctl.signal.aborted && setList({ tab, ...p, nonce }),
      () => !ctl.signal.aborted && setList({ tab, items: [], next: null, nonce }),
    );
    return () => ctl.abort();
  }, [tab, nonce, load]);

  const loadMore = async () => {
    if (!list?.next || more) return;
    setMore(true);
    try {
      const p = await load(list.tab, list.next);
      setList((l) => (l && l.tab === list.tab ? { ...l, items: [...l.items, ...p.items], next: p.next } : l));
    } catch {
      /* keep what's shown */
    } finally {
      setMore(false);
    }
  };

  if (!coin) {
    return (
      <Screen edges={[]}>
        <ScreenHeader title="Wallet" />
        {error ? (
          <View style={{ gap: theme.spacing.sm }}>
            <Notice tone="error">{error}</Notice>
            <Button label="Try again" variant="outline" icon="refresh" onPress={() => setNonce((n) => n + 1)} />
          </View>
        ) : (
          <ActivityIndicator color={theme.colors.textSecondary} />
        )}
      </Screen>
    );
  }

  if (!coin.enabled) {
    return (
      <Screen edges={[]}>
        <ScreenHeader title="Wallet" />
        <Card>
          <EmptyState icon="wallet-outline" title="Not available right now" body="Frenz Coin is switched off at the moment." tag={null} />
        </Card>
      </Screen>
    );
  }

  const hold = gift && gift.pending > 0 ? `${coinText(gift.pending)} on hold${gift.nextReleaseAt ? ` until ${chatTime(gift.nextReleaseAt)}` : ""}` : null;
  const coinHold = coin.pendingCents > 0 ? `${fcText(coin.pendingCents, coin.centsPerCoin)} on hold` : null;
  const current = list && list.tab === tab && list.nonce === nonce ? list : null;
  const visible = shown && (!locks.walletBalance || balanceOpen);
  const toggle = async () => {
    if (visible) {
      setShown(false);
      closeBalance();
      return;
    }
    if (await openBalance()) setShown(true);
  };

  return (
    <Screen edges={[]}>
      <ScreenHeader
        title="Wallet"
        right={
          <Pressable accessibilityRole="button" accessibilityLabel={visible ? "Hide balances" : "Show balances"} hitSlop={10} onPress={() => void toggle()}>
            <Icon name={visible ? "eye-outline" : "eye-off-outline"} size={22} />
          </Pressable>
        }
      />
      <WhatThisIs />

      <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
        <Balance title="Frenz Coins" icon="wallet-outline" value={visible ? fcText(coin.availableCents, coin.centsPerCoin) : "••••"} sub={visible ? coinHold : null} />
        <Balance title="Gift Coins" icon="gift-outline" value={visible ? (gift ? coinText(gift.available) : "—") : "••••"} sub={visible ? hold : null} />
      </View>
      {coin.walletNumber ? (
        <AppText variant="caption" tone="secondary">
          Wallet number {coin.walletNumber}
        </AppText>
      ) : null}

      {/* App Store 3.1.1: on iPhone coins come only from Apple (features/wallet/GetCoinsSheet), never a web checkout */}
      {coin.deposits.enabled && !ios ? <Button label="Add Frenz Coins" icon="add-circle-outline" onPress={() => setAdding(true)} /> : null}
      {ios && userId ? <Button label="Get Frenz Coins" icon="add-circle-outline" onPress={() => setGetting(true)} /> : null}
      <Button label="Convert" variant="outline" icon="swap-horizontal" onPress={() => setConverting(true)} />
      <AppText variant="caption" tone="secondary">
        To send coins, open someone&apos;s profile or a chat and tap Gift.
      </AppText>

      <AppText variant="heading">Spend your wallet</AppText>
      <Pressable accessibilityRole="button" onPress={() => router.push("/store")}>
        <GlassSurface interactive style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, padding: theme.spacing.md, borderRadius: theme.radius.lg }}>
          <Icon name="card-outline" size={22} color={theme.colors.accentInk} />
          <View style={{ flex: 1 }}>
            <AppText variant="bodyStrong">Gift cards &amp; codes</AppText>
            <AppText variant="caption" tone="secondary">
              Codes for other services, paid from your Frenz Coins
            </AppText>
          </View>
          <Icon name="chevron-forward" size={18} color={theme.colors.textSecondary} />
        </GlassSurface>
      </Pressable>
      {/* Nigeria only (owner 2026-12-18; the server refuses anything else) */}
      {NIGERIA ? (
        <Pressable accessibilityRole="button" onPress={() => router.push("/topups")}>
          <GlassSurface interactive style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, padding: theme.spacing.md, borderRadius: theme.radius.lg }}>
            <Icon name="phone-portrait-outline" size={22} color={theme.colors.accentInk} />
            <View style={{ flex: 1 }}>
              <AppText variant="bodyStrong">Airtime, data &amp; bills</AppText>
              <AppText variant="caption" tone="secondary">
                Top up a Nigerian line or pay a bill, priced in naira
              </AppText>
            </View>
            <Icon name="chevron-forward" size={18} color={theme.colors.textSecondary} />
          </GlassSurface>
        </Pressable>
      ) : null}
      <Pressable accessibilityRole="button" onPress={() => router.push("/ads")}>
        <GlassSurface interactive style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, padding: theme.spacing.md, borderRadius: theme.radius.lg }}>
          <Icon name="megaphone-outline" size={22} color={theme.colors.accentInk} />
          <View style={{ flex: 1 }}>
            <AppText variant="bodyStrong">Ad campaigns</AppText>
            <AppText variant="caption" tone="secondary">
              Advertise on Frenz, paid from your Frenz Coins
            </AppText>
          </View>
          <Icon name="chevron-forward" size={18} color={theme.colors.textSecondary} />
        </GlassSurface>
      </Pressable>

      <Segmented<Tab>
        label="Wallet history"
        options={TABS}
        value={tab}
        onChange={setTab}
      />

      {!current ? (
        <ActivityIndicator color={theme.colors.textSecondary} />
      ) : current.items.length ? (
        <View>
          {current.items.map((it) =>
            tab === "activity" ? <ActivityRow key={it.id} e={it as CoinEntry} perCoin={coin.centsPerCoin} /> : <GiftRow key={it.id} g={it as GiftHistoryItem} box={tab} />,
          )}
          {current.next ? <Button label={more ? "Loading…" : "Load more"} variant="outline" onPress={() => void loadMore()} /> : null}
        </View>
      ) : (
        <EmptyState
          icon={tab === "activity" ? "receipt-outline" : "gift-outline"}
          title={tab === "activity" ? "No activity yet" : tab === "received" ? "No gifts received yet" : "No gifts sent yet"}
          body={tab === "activity" ? "Conversions and purchases show up here." : tab === "received" ? "Gifts people send you show up here." : "Gifts you send show up here."}
          tag={null}
        />
      )}

      <ConvertSheet
        visible={converting}
        rules={rules}
        coin={coin}
        gift={gift}
        onClose={() => setConverting(false)}
        onDone={() => {
          setConverting(false);
          setNonce((n) => n + 1);
          Alert.alert("Converted", "Your balances are updated.");
        }}
      />
      {ios && userId ? <GetCoinsSheet visible={getting} userId={userId} centsPerCoin={coin.centsPerCoin} onClose={() => setGetting(false)} onDone={() => setNonce((n) => n + 1)} /> : null}
      <AddCoinsSheet visible={adding && !ios} coin={coin} onClose={() => setAdding(false)} onDone={() => setNonce((n) => n + 1)} />
    </Screen>
  );
}
