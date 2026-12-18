/**
 * Ad campaigns — advertise on Frenz from the app, paid from the Frenz Coin wallet. Opened from the Wallet.
 *
 * The website's own advertiser routes do the work: the draft re-checks every choice against the live catalog, the
 * server reads the picture's real bytes, the submission checks the link and LOCKS the price with the database's own
 * quote, and the payment takes the coins for that quote only (region "world" = the wallet rail). The app never sends
 * an amount. An ad runs on Frenz for the member's business outside the app (like Meta Ads Manager), so it is paid
 * from the wallet, not Apple in-app purchase.
 *
 * The app sells fixed-length campaigns with one picture. Views-based buying, videos, slideshows, several placements,
 * location targeting and stats stay on the website.
 */
import { fcText, type AdPaymentView, type AdQuote, type CoinWallet } from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, Pressable, View } from "react-native";

import { Field, SwitchRow } from "@/components/forms";
import { GlassSurface } from "@/components/Glass";
import { AppText, Button, Card, EmptyState, Icon, Notice, Screen, ScreenHeader, Segmented } from "@/components/ui";
import type { PickedMedia } from "@/features/create/upload";
import {
  appFormats,
  campaignStatusText,
  detailsProblems,
  durationsFor,
  EMPTY_FORM,
  fromPrice,
  isStripFormat,
  listPrice,
  menuState,
  moneyText,
  normalizeLink,
  pauseAction,
  PAYMENT_POLL_LIMIT,
  PAYMENT_POLL_MS,
  PAYMENT_TEXT,
  placementsFor,
  recommendedSize,
  ADVERTISING_RULES_VERSION,
  RULES_CHECKBOX_TEXT,
  TEXT_LIMITS,
  type AdForm,
  type AdMenu,
} from "@/features/ads/ad-spec";
import { adError, loadAdMenu, loadMyCampaigns, pickAdPicture, uploadAdPicture, type MyCampaign } from "@/features/ads/ads-data";
import { getApi } from "@/lib/api";
import { confirmWalletPayment } from "@/lib/device-lock";
import { env } from "@/lib/env";
import { useTheme } from "@/theme/ThemeProvider";
import { openExternal } from "@/features/links/leave";

type Tab = "new" | "mine";
const TABS: { value: Tab; label: string }[] = [
  { value: "new", label: "New ad" },
  { value: "mine", label: "My campaigns" },
];
type Step = "choose" | "details" | "pay";

/** A choice row: glass, with a tick when chosen. */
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

/** The payment as it stands, polled until it settles. */
function PaymentStatus({ reference, onDone }: { reference: string; onDone(): void }) {
  const { theme } = useTheme();
  const [view, setView] = useState<AdPaymentView | null>(null);
  const [gaveUp, setGaveUp] = useState(false);

  useEffect(() => {
    let stop = false;
    let n = 0;
    let t: ReturnType<typeof setTimeout> | undefined;
    const tick = () => {
      getApi()
        .adPayment(reference)
        .then(
          (v) => {
            if (stop) return;
            setView(v);
            if (PAYMENT_TEXT[v.state]?.done) return;
            if (++n >= PAYMENT_POLL_LIMIT) return setGaveUp(true);
            t = setTimeout(tick, PAYMENT_POLL_MS);
          },
          () => {
            if (stop) return;
            if (++n >= PAYMENT_POLL_LIMIT) return setGaveUp(true);
            t = setTimeout(tick, PAYMENT_POLL_MS);
          },
        );
    };
    tick();
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [reference]);

  const text = view ? (PAYMENT_TEXT[view.state] ?? { label: view.state, done: true }) : { label: "Confirming your payment…", done: false };
  return (
    <View style={{ gap: theme.spacing.md }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
        {text.done ? <Icon name={view?.state === "live" || view?.state === "review" ? "checkmark-circle" : "information-circle"} size={22} color={theme.colors.accentInk} /> : <ActivityIndicator color={theme.colors.textSecondary} />}
        <AppText variant="bodyStrong" style={{ flex: 1 }}>
          {text.label}
        </AppText>
      </View>
      {view?.campaigns.map((c) => (
        <AppText key={c.id} tone="secondary">
          {[c.name, c.placement, campaignStatusText({ status: c.status, status_reason: null, start_at: c.startAt })].filter(Boolean).join(" · ")}
        </AppText>
      ))}
      {gaveUp && !text.done ? <Notice>This is taking longer than usual. Your campaign list shows where it is.</Notice> : null}
      <Button label="See my campaigns" variant="outline" icon="megaphone-outline" onPress={onDone} />
    </View>
  );
}

function NewAd({ menu, coin, onFinished, onCoinChange }: { menu: AdMenu; coin: CoinWallet | null; onFinished(): void; onCoinChange(): void }) {
  const { theme } = useTheme();
  const router = useRouter();
  const [step, setStep] = useState<Step>("choose");
  const [form, setForm] = useState<AdForm>(EMPTY_FORM);
  const [campaignId, setCampaignId] = useState<string | null>(null);
  // the choices the server last saved, so an unchanged draft isn't saved again
  const saved = useRef<string | null>(null);
  const [picture, setPicture] = useState<{ local: PickedMedia; url: string | null } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [rules, setRules] = useState(false);
  const [quote, setQuote] = useState<AdQuote | null>(null);
  const [busy, setBusy] = useState<null | "save" | "submit" | "pay" | "discard">(null);
  const [error, setError] = useState<{ text: string; short: boolean } | null>(null);
  const [reference, setReference] = useState<string | null>(null);
  const [free, setFree] = useState(false);

  const formats = useMemo(() => appFormats(menu), [menu]);
  const format = formats.find((f) => f.code === form.formatCode) ?? null;
  const placements = format ? placementsFor(menu, format.code) : [];
  const placement = placements.find((p) => p.code === form.placementCode) ?? null;
  const durations = placement ? durationsFor(menu, placement.code) : [];
  const duration = durations.find((d) => d.id === form.durationId) ?? null;
  const list = placement && duration ? listPrice(menu, placement.code, duration.id) : null;
  const strip = format ? isStripFormat(format) : false;
  const problems = detailsProblems(form, !!picture?.url);
  const update = (p: Partial<AdForm>) => (setForm((f) => ({ ...f, ...p })), setQuote(null), setError(null));

  const choiceKey = JSON.stringify([form.formatCode, form.placementCode, form.durationId, form.name, form.businessName]);
  /** Create or update the draft — the server re-checks the choices against the live catalog. */
  const saveDraft = async (): Promise<string | null> => {
    if (!format || !placement || !duration) return null;
    if (campaignId && saved.current === choiceKey) return campaignId;
    setBusy("save");
    setError(null);
    try {
      const r = await getApi().saveAdDraft({ campaignId, formatCode: format.code, placementCodes: [placement.code], durationId: duration.id, name: form.name.trim(), businessName: form.businessName.trim() });
      // a different format clears the old picture on the server: mirror it
      if (campaignId && saved.current && JSON.parse(saved.current)[0] !== format.code) setPicture(null);
      setCampaignId(r.campaignId);
      saved.current = choiceKey;
      return r.campaignId;
    } catch (e) {
      const err = adError(e, "Your ad couldn't be saved. Try again.");
      if (err.code === "not_found" || err.code === "not_editable") {
        setCampaignId(null);
        saved.current = null;
        setPicture(null);
      }
      setError({ text: err.text, short: false });
      return null;
    } finally {
      setBusy(null);
    }
  };

  const choosePicture = async () => {
    if (!campaignId) return;
    setError(null);
    let local: PickedMedia | null;
    try {
      local = await pickAdPicture();
    } catch (e) {
      return setError({ text: e instanceof Error ? e.message : "Couldn't open your photos.", short: false });
    }
    if (!local) return;
    setPicture({ local, url: null });
    setProgress(0);
    try {
      const v = await uploadAdPicture(campaignId, local, setProgress);
      setPicture({ local, url: v.mediaUrl ?? local.uri });
      setQuote(null);
    } catch (e) {
      setPicture(null);
      setError({ text: adError(e, "That picture couldn't be sent. Try again.").text, short: false });
    } finally {
      setProgress(null);
    }
  };

  /** Lock the price: the server checks the rules, the link and the picture, then the database quotes. */
  const getPrice = async () => {
    const id = await saveDraft();
    if (!id) return;
    setBusy("submit");
    setError(null);
    try {
      setQuote(
        await getApi().submitAdCampaign({
          campaignId: id,
          name: form.name.trim(),
          businessName: form.businessName.trim(),
          headline: form.headline.trim(),
          description: strip ? "" : form.description.trim(),
          destinationUrl: normalizeLink(form.link),
          rulesAccepted: rules,
          rulesVersion: ADVERTISING_RULES_VERSION,
          referralCode: null,
          deviceId: null,
          fingerprint: null,
        }),
      );
    } catch (e) {
      const err = adError(e, "Your ad couldn't be checked. Try again.");
      if (err.code === "rules_outdated") setRules(false);
      setError({ text: err.text, short: false });
    } finally {
      setBusy(null);
    }
  };

  const pay = async () => {
    if (!campaignId || !quote || busy) return;
    if (Date.parse(quote.expiresAt) <= Date.now() + 30_000) {
      setQuote(null);
      return setError({ text: "Your price hold ran out. Get the price again — it may have changed.", short: false });
    }
    if (!(await confirmWalletPayment("Pay for your ad from your wallet"))) return;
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
      quote.total > 0 ? "Pay for your ad?" : "Start your ad?",
      quote.total > 0 ? `${amount} will be taken from your wallet. Your ad goes live once it passes our checks.` : "Your free ad credit covers this campaign. Nothing is taken from your wallet.",
      [
        { text: "Cancel", style: "cancel" },
        { text: quote.total > 0 ? "Pay" : "Start", onPress: () => void pay() },
      ],
    );
  };

  const discard = () =>
    Alert.alert("Discard this ad?", "Nothing has been paid. Your choices and picture will be removed.", [
      { text: "Keep", style: "cancel" },
      {
        text: "Discard",
        style: "destructive",
        onPress: () => {
          const id = campaignId;
          setBusy("discard");
          void (id ? getApi().discardAdDraft(id) : Promise.resolve())
            .catch(() => undefined)
            .finally(() => {
              setBusy(null);
              setForm(EMPTY_FORM);
              setCampaignId(null);
              saved.current = null;
              setPicture(null);
              setRules(false);
              setQuote(null);
              setError(null);
              setStep("choose");
            });
        },
      },
    ]);

  if (reference) return <PaymentStatus reference={reference} onDone={onFinished} />;
  if (free) {
    return (
      <View style={{ gap: theme.spacing.md }}>
        <Notice tone="success">Your free ad credit covered it. Your ad is waiting for a quick review.</Notice>
        <Button label="See my campaigns" variant="outline" icon="megaphone-outline" onPress={onFinished} />
      </View>
    );
  }

  const errorView = error ? (
    <View style={{ gap: theme.spacing.sm }}>
      <Notice tone="error">{error.text}</Notice>
      {error.short ? <Button label="Add Frenz Coins" variant="outline" icon="add-circle-outline" onPress={() => router.push("/wallet")} /> : null}
    </View>
  ) : null;

  if (step === "choose") {
    return (
      <View style={{ gap: theme.spacing.md }}>
        <AppText variant="heading">What kind of ad?</AppText>
        {formats.map((f) => {
          const from = fromPrice(menu, f.code);
          return <Choice key={f.code} title={f.name} detail={f.description} right={from !== null ? `from ${moneyText(from, menu.currency)}` : null} on={f.code === form.formatCode} onPress={() => update({ formatCode: f.code, placementCode: null, durationId: null })} />;
        })}
        {format ? (
          <>
            <AppText variant="heading">Where it shows</AppText>
            {placements.map((p) => (
              <Choice key={p.code} title={p.name} detail={p.description} on={p.code === form.placementCode} onPress={() => update({ placementCode: p.code, durationId: null })} />
            ))}
          </>
        ) : null}
        {placement ? (
          <>
            <AppText variant="heading">How long</AppText>
            {durations.map((d) => {
              const price = listPrice(menu, placement.code, d.id);
              return <Choice key={d.id} title={d.name} detail={`${d.days} days`} right={price !== null ? moneyText(price, menu.currency) : null} on={d.id === form.durationId} onPress={() => update({ durationId: d.id })} />;
            })}
            <AppText variant="caption" tone="secondary">
              List prices. You see the exact price, with any offer or free credit, before you pay.
            </AppText>
          </>
        ) : null}
        {errorView}
        <Button label={busy === "save" ? "Saving…" : "Continue"} icon="arrow-forward" disabled={!duration || !!busy} onPress={() => void saveDraft().then((id) => id && setStep("details"))} />
      </View>
    );
  }

  if (step === "details") {
    const size = format ? recommendedSize(format) : null;
    return (
      <View style={{ gap: theme.spacing.md }}>
        <Field label="Business or brand name" value={form.businessName} onChange={(v) => update({ businessName: v })} max={TEXT_LIMITS.businessName} />
        <Field label="Campaign name (only you see it)" value={form.name} onChange={(v) => update({ name: v })} max={TEXT_LIMITS.name} />
        <View style={{ gap: theme.spacing.sm }}>
          <AppText variant="caption" tone="secondary">
            Ad picture{size ? ` — ${size}` : ""}
          </AppText>
          {picture ? (
            <View style={{ gap: theme.spacing.sm }}>
              <Image source={{ uri: picture.url ?? picture.local.uri }} style={{ height: 180, borderRadius: theme.radius.lg, backgroundColor: theme.colors.fill }} resizeMode="contain" accessibilityLabel="Your ad picture" />
              {progress !== null ? (
                <AppText variant="caption" tone="secondary">
                  {progress < 1 ? `Sending… ${Math.round(progress * 100)}%` : "Checking your picture…"}
                </AppText>
              ) : null}
            </View>
          ) : null}
          <Button label={picture ? "Change picture" : "Choose a picture"} variant="outline" icon="image-outline" disabled={progress !== null || !!busy} onPress={() => void choosePicture()} />
          {strip ? (
            <AppText variant="caption" tone="secondary">
              This banner shows only your picture, so put your message in the image itself.
            </AppText>
          ) : null}
        </View>
        <Field label="Headline (optional)" value={form.headline} onChange={(v) => update({ headline: v })} max={TEXT_LIMITS.headline} />
        {strip ? null : <Field label="Description (optional)" value={form.description} onChange={(v) => update({ description: v })} max={TEXT_LIMITS.description} multiline />}
        <Field label="Link people go to" value={form.link} onChange={(v) => update({ link: v })} max={2048} keyboardType="url" placeholder="yourbusiness.com" />
        {errorView}
        <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
          <Button label="Back" variant="outline" icon="arrow-back" flex onPress={() => setStep("choose")} />
          <Button label={busy === "save" ? "Saving…" : "Continue"} icon="arrow-forward" flex disabled={problems.length > 0 || progress !== null || !!busy} onPress={() => void saveDraft().then((id) => id && setStep("pay"))} />
        </View>
        {problems.length ? (
          <AppText variant="caption" tone="secondary">
            {problems.join(" ")}
          </AppText>
        ) : null}
      </View>
    );
  }

  return (
    <View style={{ gap: theme.spacing.md }}>
      <GlassSurface style={{ padding: theme.spacing.md, borderRadius: theme.radius.lg, gap: 6 }}>
        <AppText variant="bodyStrong">{form.name.trim() || "Your ad"}</AppText>
        <AppText tone="secondary">{[format?.name, placement?.name, duration?.name].filter(Boolean).join(" · ")}</AppText>
        {list !== null && !quote ? <AppText tone="secondary">List price {moneyText(list, menu.currency)}</AppText> : null}
      </GlassSurface>
      <SwitchRow title="I agree to the Advertising Rules" detail={RULES_CHECKBOX_TEXT} value={rules} onChange={(v) => (setRules(v), setQuote(null))} last />
      <Pressable accessibilityRole="link" onPress={() => void openExternal(`${env.apiBaseUrl}/advertise/rules`)}>
        <AppText variant="bodyStrong" style={{ color: theme.colors.accentInk }}>
          Read the Advertising Rules
        </AppText>
      </Pressable>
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
      {errorView}
      {quote ? (
        <Button label={busy === "pay" ? "Paying…" : quote.total > 0 ? "Pay from wallet" : "Start my ad"} icon="wallet-outline" disabled={!!busy} onPress={confirmPay} />
      ) : (
        <Button label={busy === "submit" || busy === "save" ? "Checking your ad…" : "Get my price"} icon="pricetag-outline" disabled={!rules || !!busy} onPress={() => void getPrice()} />
      )}
      <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
        <Button label="Back" variant="outline" icon="arrow-back" flex disabled={!!busy} onPress={() => (setQuote(null), setStep("details"))} />
        <Button label={busy === "discard" ? "Discarding…" : "Discard"} variant="outline" icon="trash-outline" flex disabled={!!busy} onPress={discard} />
      </View>
    </View>
  );
}

function CampaignRow({ c, onChanged }: { c: MyCampaign; onChanged(): void }) {
  const { theme } = useTheme();
  const [busy, setBusy] = useState(false);
  const creative = c.ad_creatives?.find((x) => x.status === "active") ?? null;
  const action = pauseAction(c);
  const toggle = async () => {
    if (!action) return;
    setBusy(true);
    try {
      await getApi().setAdCampaignPaused({ campaignId: c.id, pause: action === "pause", version: c.version });
    } catch (e) {
      Alert.alert("Couldn't change it", adError(e, "Try again.").text);
    } finally {
      setBusy(false);
      onChanged();
    }
  };
  const ends = c.end_at ? new Date(c.end_at).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : null;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingVertical: 10 }}>
      <View style={{ width: 52, height: 52, borderRadius: 12, overflow: "hidden", backgroundColor: theme.colors.fill, alignItems: "center", justifyContent: "center" }}>
        {creative?.thumbnail_url || creative?.media_url ? <Image source={{ uri: creative.thumbnail_url ?? creative.media_url ?? undefined }} style={{ width: 52, height: 52 }} resizeMode="cover" accessibilityIgnoresInvertColors /> : <Icon name="megaphone-outline" size={22} />}
      </View>
      <View style={{ flex: 1 }}>
        <AppText variant="bodyStrong" numberOfLines={1}>
          {c.name || "Untitled ad"}
        </AppText>
        <AppText variant="caption" tone="secondary" numberOfLines={1}>
          {[campaignStatusText(c), c.ad_placements?.name, ends ? `ends ${ends}` : null].filter(Boolean).join(" · ")}
        </AppText>
      </View>
      {action ? (
        <Pressable accessibilityRole="button" accessibilityLabel={action === "pause" ? `Pause ${c.name}` : `Resume ${c.name}`} disabled={busy} onPress={() => void toggle()}>
          <GlassSurface interactive style={{ paddingHorizontal: 14, height: 36, borderRadius: theme.radius.pill, justifyContent: "center" }}>
            {busy ? <ActivityIndicator color={theme.colors.textSecondary} /> : <AppText variant="bodyStrong">{action === "pause" ? "Pause" : "Resume"}</AppText>}
          </GlassSurface>
        </Pressable>
      ) : null}
    </View>
  );
}

export default function AdsScreen() {
  const { theme } = useTheme();
  const [tab, setTab] = useState<Tab>("new");
  const [menu, setMenu] = useState<AdMenu | null | undefined>(undefined);
  const [coin, setCoin] = useState<CoinWallet | null>(null);
  const [campaigns, setCampaigns] = useState<MyCampaign[] | null | undefined>(undefined);
  const [round, setRound] = useState(0);
  // a new ad form after each finished one (not on every refresh: a payment in progress must keep its place)
  const [adRound, setAdRound] = useState(0);

  useEffect(() => {
    let live = true;
    void loadAdMenu().then((m) => live && setMenu(m));
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    const ctl = new AbortController();
    getApi()
      .coinWallet(ctl.signal)
      .then(setCoin, () => undefined);
    return () => ctl.abort();
  }, [round]);
  useEffect(() => {
    let live = true;
    void loadMyCampaigns().then((c) => live && setCampaigns(c));
    return () => {
      live = false;
    };
  }, [round]);

  const reload = useCallback(() => setRound((n) => n + 1), []);
  const state = menu === undefined ? null : menuState(menu);

  return (
    <Screen edges={[]}>
      <ScreenHeader title="Ad campaigns" />
      {coin ? (
        <GlassSurface style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm, padding: theme.spacing.md, borderRadius: theme.radius.lg }}>
          <Icon name="wallet-outline" size={18} color={theme.colors.accentInk} />
          <AppText variant="bodyStrong" style={{ flex: 1 }}>
            {fcText(coin.availableCents, coin.centsPerCoin)} to spend
          </AppText>
          <AppText variant="caption" tone="secondary">
            Paid from your wallet
          </AppText>
        </GlassSurface>
      ) : null}
      <Segmented<Tab> label="Ad campaigns" options={TABS} value={tab} onChange={setTab} />

      {tab === "new" ? (
        state === null ? (
          <ActivityIndicator color={theme.colors.textSecondary} />
        ) : state === "open" && menu ? (
          <NewAd key={adRound} menu={menu} coin={coin} onCoinChange={reload} onFinished={() => (setTab("mine"), setAdRound((n) => n + 1), reload())} />
        ) : (
          <Card>
            <EmptyState
              icon="megaphone-outline"
              title={state === "closed" ? "Ads are paused" : state === "website_only" ? "Create this ad on the website" : "Ads aren't available right now"}
              body={
                state === "closed"
                  ? "New campaigns aren't being taken right now. Check back soon."
                  : state === "website_only"
                    ? "The ads on sale right now are set up on frenzsave.com."
                    : "The ad menu couldn't be loaded. Try again later."
              }
              tag={null}
            />
          </Card>
        )
      ) : campaigns === undefined ? (
        <ActivityIndicator color={theme.colors.textSecondary} />
      ) : !campaigns?.length ? (
        <Card>
          <EmptyState icon="megaphone-outline" title={campaigns === null ? "Couldn't load your campaigns" : "No campaigns yet"} body={campaigns === null ? "Try again in a moment." : "Ads you create show up here, with where each one is."} tag={null} />
        </Card>
      ) : (
        <View>
          {campaigns.map((c) => (
            <CampaignRow key={c.id} c={c} onChanged={reload} />
          ))}
        </View>
      )}
    </Screen>
  );
}
