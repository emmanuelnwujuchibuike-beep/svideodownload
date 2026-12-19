/**
 * Promote a post — the post itself becomes the ad, in every place on Frenz that fits it, with nothing uploaded again
 * (owner, 2026-12-19, "just like TikTok and Snapchat"). Opened from your own post (its Promote button, or the ⋯ menu).
 *
 * The member picks: by days or by views, how long, how many views, and where (everywhere, or chosen countries). Then
 * the website's routes do the work: POST /api/ads/promote makes one campaign per placement from the post, the submit
 * LOCKS the price with the database's own quote (the admin's one Everywhere price, split across the placements), and
 * the payment takes the coins for that quote only (region "world" = the wallet rail). The app never sends an amount.
 * Paid from the wallet on iPhone too (owner, 2026-12-19): an ad is a service for the member's business, like the
 * existing Ads screen.
 */
import { COUNTRIES, countryNameOf, fcText, type AdQuote, type CoinWallet, type PromoteMenu } from "@frenzsave/sdk";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Image, Pressable, TextInput, View } from "react-native";

import { SwitchRow } from "@/components/forms";
import { GlassButton, GlassSurface } from "@/components/Glass";
import { Sheet, SheetRow } from "@/components/Sheet";
import { AppText, Button, Icon, Notice, Screen, ScreenHeader, Segmented } from "@/components/ui";
import { ADVERTISING_RULES_VERSION, moneyText, RULES_CHECKBOX_TEXT } from "@/features/ads/ad-spec";
import { adError } from "@/features/ads/ads-data";
import { PaymentStatus } from "@/features/ads/PaymentStatus";
import { placesLine, playLine, promoteModels, promotePeriods, stepTarget, viewPresets, viewsText, type PromoteModel } from "@/features/ads/promote-spec";
import { openExternal } from "@/features/links/leave";
import { getApi } from "@/lib/api";
import { confirmWalletPayment } from "@/lib/device-lock";
import { env } from "@/lib/env";
import { useTheme } from "@/theme/ThemeProvider";

const MAX_COUNTRIES = 20;
const MODEL_LABEL: Record<PromoteModel, string> = { fixed_period: "By days", views_based: "By views" };

/** A choice row: glass, with a tick when chosen (the Ads screen's). */
function Choice({ title, detail, right, on, onPress }: { title: string; detail?: string | null; right?: string | null; on: boolean; onPress(): void }) {
  const { theme } = useTheme();
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={[title, detail, right].filter(Boolean).join(", ")} onPress={onPress}>
      <GlassSurface interactive style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, padding: theme.spacing.md, borderRadius: theme.radius.lg, borderWidth: on ? 2 : 0, borderColor: theme.colors.accentInk }}>
        <View style={{ flex: 1 }}>
          <AppText variant="bodyStrong">{title}</AppText>
          {detail ? (
            <AppText variant="caption" tone="secondary" numberOfLines={2}>
              {detail}
            </AppText>
          ) : null}
        </View>
        {right ? <AppText variant="bodyStrong">{right}</AppText> : null}
        <Icon name={on ? "checkmark-circle" : "ellipse-outline"} size={22} color={on ? theme.colors.accentInk : theme.colors.textSecondary} />
      </GlassSurface>
    </Pressable>
  );
}

function CountryPicker({ visible, taken, onClose, onPick }: { visible: boolean; taken: readonly string[]; onClose(): void; onPick(code: string): void }) {
  const { theme } = useTheme();
  const [q, setQ] = useState("");
  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    const all = COUNTRIES.filter(([code]) => !taken.includes(code));
    return t ? all.filter(([code, name]) => name.toLowerCase().includes(t) || code.toLowerCase() === t) : all;
  }, [q, taken]);
  return (
    <Sheet visible={visible} onClose={onClose} title="Add a country" tall>
      {visible ? (
        <View style={{ flex: 1 }}>
          <TextInput
            accessibilityLabel="Search countries"
            value={q}
            onChangeText={setQ}
            placeholder="Search"
            placeholderTextColor={theme.colors.textSecondary}
            autoCorrect={false}
            style={{ marginHorizontal: theme.spacing.lg, marginBottom: theme.spacing.sm, height: 44, borderRadius: theme.radius.md, backgroundColor: theme.colors.fill, paddingHorizontal: 12, color: theme.colors.text, fontSize: 16 }}
          />
          <FlatList data={rows} keyExtractor={([code]) => code} keyboardShouldPersistTaps="handled" renderItem={({ item: [code, name] }) => <SheetRow icon={<AppText variant="caption">{code}</AppText>} label={name} onPress={() => onPick(code)} />} />
        </View>
      ) : null}
    </Sheet>
  );
}

/** The post as the ad: its picture, its words, where it shows and what plays. */
function PostPreview({ m }: { m: PromoteMenu }) {
  const { theme } = useTheme();
  const play = playLine(m.post.kind, m.post.durationSec, m.placements);
  return (
    <GlassSurface style={{ flexDirection: "row", gap: theme.spacing.md, padding: theme.spacing.md, borderRadius: theme.radius.lg }}>
      <View style={{ width: 72, height: 96, borderRadius: theme.radius.md, overflow: "hidden", backgroundColor: theme.colors.fill, alignItems: "center", justifyContent: "center" }}>
        {m.post.thumbnailUrl ? <Image source={{ uri: m.post.thumbnailUrl }} style={{ width: 72, height: 96 }} resizeMode="cover" accessibilityIgnoresInvertColors /> : <Icon name={m.post.kind === "video" ? "videocam-outline" : "image-outline"} size={24} />}
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <AppText variant="caption" tone="secondary">
          {m.post.kind === "video" ? "Video ad · from your post" : "Photo ad · from your post"}
        </AppText>
        {m.post.caption ? (
          <AppText variant="bodyStrong" numberOfLines={2}>
            {m.post.caption}
          </AppText>
        ) : null}
        <AppText variant="caption" tone="secondary" numberOfLines={2}>
          Shows in {placesLine(m.placements.map((p) => p.name))}
        </AppText>
        {play ? (
          <AppText variant="caption" tone="secondary">
            {play}
          </AppText>
        ) : null}
      </View>
    </GlassSurface>
  );
}

function PromoteForm({ m, coin, onCoinChange }: { m: PromoteMenu; coin: CoinWallet | null; onCoinChange(): void }) {
  const { theme } = useTheme();
  const router = useRouter();
  const models = promoteModels(m.menu);
  const [model, setModel] = useState<PromoteModel>(models[0] ?? "fixed_period");
  const periods = promotePeriods(m.menu, model);
  const [durationId, setDurationId] = useState<string | null>(periods[0]?.id ?? null);
  const views = m.menu.views;
  const presets = views ? viewPresets(views) : [];
  const [target, setTarget] = useState<number>(presets[1] ?? presets[0] ?? 0);
  const [countries, setCountries] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const [rules, setRules] = useState(false);
  // the promotion the server made for the current choices; a change makes a new one (the old one is discarded)
  const [made, setMade] = useState<{ key: string; campaignId: string } | null>(null);
  const [quote, setQuote] = useState<AdQuote | null>(null);
  const [busy, setBusy] = useState<null | "price" | "pay">(null);
  const [error, setError] = useState<{ text: string; short: boolean } | null>(null);
  const [reference, setReference] = useState<string | null>(null);
  const [free, setFree] = useState(false);

  const key = JSON.stringify([model, durationId, model === "views_based" ? target : null, countries]);
  const choose = (fn: () => void) => {
    fn();
    setQuote(null);
    setError(null);
  };

  const getPrice = async () => {
    if (!durationId || busy) return;
    setBusy("price");
    setError(null);
    try {
      let campaignId = made?.key === key ? made.campaignId : null;
      if (!campaignId) {
        if (made) void getApi().discardAdDraft(made.campaignId).catch(() => undefined);
        const r = await getApi().createPromotion({
          postId: m.post.id,
          pricingModel: model,
          durationId,
          targetViews: model === "views_based" ? target : null,
          targetLocations: countries.map((country) => ({ country })),
        });
        campaignId = r.campaignId;
        setMade({ key, campaignId });
      }
      setQuote(await getApi().submitPromotion({ campaignId, rulesAccepted: rules, rulesVersion: ADVERTISING_RULES_VERSION }));
    } catch (e) {
      const err = adError(e, "Your promotion couldn't be priced. Try again.");
      if (err.code === "rules_outdated") setRules(false);
      setError({ text: err.text, short: false });
    } finally {
      setBusy(null);
    }
  };

  const pay = async () => {
    const campaignId = made?.campaignId;
    if (!campaignId || !quote || busy) return;
    if (Date.parse(quote.expiresAt) <= Date.now() + 30_000) {
      setQuote(null);
      return setError({ text: "Your price hold ran out. Get the price again — it may have changed.", short: false });
    }
    if (!(await confirmWalletPayment("Pay for your promotion from your wallet"))) return;
    setBusy("pay");
    setError(null);
    try {
      const r = await getApi().payAdCampaign({ campaignId, quoteId: quote.quoteId, wallet: true });
      onCoinChange();
      if ("free" in r) setFree(true);
      else setReference(r.reference);
    } catch (e) {
      const err = adError(e, "The payment didn't start. Nothing was taken.");
      if (err.code === "quote_expired" || err.code === "quote_invalid" || err.code === "not_payable") setQuote(null);
      setError({ text: err.text, short: err.code === "wallet_insufficient" });
    } finally {
      setBusy(null);
    }
  };

  const confirmPay = () => {
    if (!quote) return;
    const amount = quote.currency === "USD" && coin ? `${fcText(quote.total, coin.centsPerCoin)} (${moneyText(quote.total, quote.currency)})` : moneyText(quote.total, quote.currency);
    Alert.alert(
      quote.total > 0 ? "Pay for your promotion?" : "Start your promotion?",
      quote.total > 0 ? `${amount} will be taken from your wallet. Your post starts showing once it passes our checks.` : "Your free ad credit covers this. Nothing is taken from your wallet.",
      [
        { text: "Cancel", style: "cancel" },
        { text: quote.total > 0 ? "Pay" : "Start", onPress: () => void pay() },
      ],
    );
  };

  if (reference) return <PaymentStatus reference={reference} onDone={() => router.replace("/ads")} />;
  if (free) {
    return (
      <View style={{ gap: theme.spacing.md }}>
        <Notice tone="success">Your free ad credit covered it. Your post is waiting for a quick review.</Notice>
        <Button label="See my campaigns" variant="outline" icon="megaphone-outline" onPress={() => router.replace("/ads")} />
      </View>
    );
  }

  return (
    <View style={{ gap: theme.spacing.lg }}>
      {models.length > 1 ? (
        <View style={{ gap: theme.spacing.sm }}>
          <AppText variant="heading">How you pay</AppText>
          <Segmented
            label="How you pay"
            options={models.map((v) => ({ value: v, label: MODEL_LABEL[v] }))}
            value={model}
            onChange={(v) =>
              choose(() => {
                setModel(v);
                setDurationId(promotePeriods(m.menu, v)[0]?.id ?? null);
              })
            }
          />
          <AppText variant="caption" tone="secondary">
            {model === "views_based" ? `You pay for the views you choose — ${moneyText(views?.rate_per_1000_minor ?? 0, "USD")} per 1,000.` : "You pay one price for the days you choose."}
          </AppText>
        </View>
      ) : null}

      {model === "views_based" && views ? (
        <View style={{ gap: theme.spacing.sm }}>
          <AppText variant="heading">How many views</AppText>
          <GlassSurface style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: theme.spacing.sm, borderRadius: theme.radius.lg }}>
            <GlassButton icon="remove" accessibilityLabel="Fewer views" onPress={() => choose(() => setTarget(stepTarget(views, target, -1)))} />
            <AppText variant="title">{viewsText(target)}</AppText>
            <GlassButton icon="add" accessibilityLabel="More views" onPress={() => choose(() => setTarget(stepTarget(views, target, 1)))} />
          </GlassSurface>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.xs }}>
            {presets.map((n) => (
              <Pressable key={n} accessibilityRole="button" accessibilityState={{ selected: n === target }} onPress={() => choose(() => setTarget(n))}>
                <GlassSurface interactive style={{ paddingHorizontal: 12, height: 34, borderRadius: theme.radius.pill, justifyContent: "center", borderWidth: n === target ? 2 : 0, borderColor: theme.colors.accentInk }}>
                  <AppText variant="caption">{n.toLocaleString("en-US")}</AppText>
                </GlassSurface>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}

      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="heading">{model === "views_based" ? "Within" : "How long"}</AppText>
        {periods.map((p) => (
          <Choice key={p.id} title={p.name} right={p.priceMinor !== null ? moneyText(p.priceMinor, m.menu.currency) : null} on={p.id === durationId} onPress={() => choose(() => setDurationId(p.id))} />
        ))}
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="heading">Where people see it</AppText>
        <Choice title="Everywhere" detail="Anyone, in any country" on={!countries.length} onPress={() => choose(() => setCountries([]))} />
        <Choice title="Chosen countries" detail={countries.length ? countries.map((c) => countryNameOf(c) || c).join(", ") : "Only people in the countries you pick"} on={!!countries.length} onPress={() => setPicking(true)} />
        {countries.length ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.xs }}>
            {countries.map((c) => (
              <Pressable key={c} accessibilityRole="button" accessibilityLabel={`Remove ${countryNameOf(c) || c}`} onPress={() => choose(() => setCountries((list) => list.filter((x) => x !== c)))}>
                <GlassSurface interactive style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, height: 34, borderRadius: theme.radius.pill }}>
                  <AppText variant="caption">{countryNameOf(c) || c}</AppText>
                  <Icon name="close" size={14} color={theme.colors.textSecondary} />
                </GlassSurface>
              </Pressable>
            ))}
            {countries.length < MAX_COUNTRIES ? <Button label="Add" icon="add" variant="outline" size="sm" onPress={() => setPicking(true)} /> : null}
          </View>
        ) : null}
        {countries.length ? (
          <AppText variant="caption" tone="secondary">
            {"People whose country we can't tell won't see it, so you only pay for the places you chose."}
          </AppText>
        ) : null}
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <SwitchRow title="I agree to the Advertising Rules" detail={RULES_CHECKBOX_TEXT} value={rules} onChange={(v) => choose(() => setRules(v))} last />
        <Pressable accessibilityRole="link" onPress={() => void openExternal(`${env.apiBaseUrl}/advertise/rules`)}>
          <AppText variant="bodyStrong" style={{ color: theme.colors.accentInk }}>
            Read the Advertising Rules
          </AppText>
        </Pressable>
      </View>

      {quote ? (
        <GlassSurface style={{ padding: theme.spacing.md, borderRadius: theme.radius.lg, gap: 6 }}>
          <AppText variant="caption" tone="secondary">
            Your price, held for a few minutes
          </AppText>
          <AppText variant="title">{quote.currency === "USD" && coin ? fcText(quote.total, coin.centsPerCoin) : moneyText(quote.total, quote.currency)}</AppText>
          {quote.currency === "USD" ? <AppText tone="secondary">{moneyText(quote.total, quote.currency)}</AppText> : null}
          {quote.trialCreditMinor ? <AppText tone="secondary">Free ad credit −{moneyText(quote.trialCreditMinor, quote.currency)}</AppText> : null}
          {coin ? (
            <AppText variant="caption" tone="secondary">
              You have {fcText(coin.availableCents, coin.centsPerCoin)} to spend.
            </AppText>
          ) : null}
        </GlassSurface>
      ) : null}
      {error ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Notice tone="error">{error.text}</Notice>
          {error.short ? <Button label="Add Frenz Coins" variant="outline" icon="add-circle-outline" onPress={() => router.push("/wallet")} /> : null}
        </View>
      ) : null}
      {quote ? (
        <Button label={busy === "pay" ? "Paying…" : quote.total > 0 ? "Pay from wallet" : "Start my promotion"} icon="wallet-outline" disabled={!!busy} onPress={confirmPay} />
      ) : (
        <Button label={busy === "price" ? "Getting your price…" : "Get my price"} icon="pricetag-outline" disabled={!rules || !durationId || !!busy} onPress={() => void getPrice()} />
      )}

      <CountryPicker
        visible={picking}
        taken={countries}
        onClose={() => setPicking(false)}
        onPick={(code) => {
          setPicking(false);
          choose(() => setCountries((list) => (list.includes(code) || list.length >= MAX_COUNTRIES ? list : [...list, code])));
        }}
      />
    </View>
  );
}

export default function PromoteScreen() {
  const { theme } = useTheme();
  const { post } = useLocalSearchParams<{ post?: string }>();
  const [nonce, setNonce] = useState(0);
  // the answer for one (post, try): a newer try shows the spinner until its own answer arrives
  const want = `${post ?? ""}|${nonce}`;
  const [got, setGot] = useState<{ key: string; menu: PromoteMenu | null; failed: string | null } | null>(null);
  const [coin, setCoin] = useState<CoinWallet | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!post) return;
    const ctl = new AbortController();
    getApi()
      .promoteMenu(post, ctl.signal)
      .then(
        (menu) => setGot({ key: want, menu, failed: null }),
        (e: unknown) => {
          if (!ctl.signal.aborted) setGot({ key: want, menu: null, failed: adError(e, "This couldn't load. Try again.").text });
        },
      );
    return () => ctl.abort();
  }, [post, want]);
  const m = !post ? null : got?.key === want ? got.menu : undefined;
  const failed = got?.key === want ? got.failed : null;
  useEffect(() => {
    const ctl = new AbortController();
    getApi()
      .coinWallet(ctl.signal)
      .then(setCoin, () => undefined);
    return () => ctl.abort();
  }, [round]);

  return (
    <Screen edges={[]}>
      <ScreenHeader title="Promote" subtitle="Your post becomes the ad — nothing to upload" />
      {m === undefined ? (
        <ActivityIndicator style={{ marginTop: theme.spacing.xl }} color={theme.colors.textSecondary} />
      ) : !m ? (
        <View style={{ gap: theme.spacing.md }}>
          <Notice tone="error">{failed ?? "This post can't be promoted."}</Notice>
          {failed ? <Button label="Try again" variant="outline" icon="refresh" onPress={() => setNonce((n) => n + 1)} /> : null}
        </View>
      ) : (
        <>
          <PostPreview m={m} />
          {m.problem ? (
            <Notice>{m.problem}</Notice>
          ) : !m.menu.enabled || !promoteModels(m.menu).length ? (
            <Notice>Promoting a post isn&apos;t available right now.</Notice>
          ) : !m.placements.length ? (
            <Notice>There&apos;s no ad space that fits this post right now.</Notice>
          ) : (
            <PromoteForm m={m} coin={coin} onCoinChange={() => setRound((n) => n + 1)} />
          )}
          {coin ? (
            <GlassSurface style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm, padding: theme.spacing.md, borderRadius: theme.radius.lg }}>
              <Icon name="wallet-outline" size={18} color={theme.colors.accentInk} />
              <AppText variant="caption" tone="secondary" style={{ flex: 1 }}>
                Paid from your wallet · you have {fcText(coin.availableCents, coin.centsPerCoin)}
              </AppText>
            </GlassSurface>
          ) : null}
        </>
      )}
    </Screen>
  );
}
