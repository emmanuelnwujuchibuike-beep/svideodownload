/**
 * Airtime, data & bills (0358) — paid from the Frenz Coin wallet. Opened from the Wallet. These are used outside the
 * app (a phone line, a meter, a TV account), so they are paid from the wallet, never by Apple in-app purchase.
 *
 * Every plan is read live from DT One and priced by the server; paying re-reads and re-prices the plan there, and the
 * price shown here must equal the fresh one or nothing is taken. Nothing is priced, credited or charged in the app.
 */
import { FrenzsaveError, fcText, giftKey, type CoinWallet, type StoreOrder, type TopupOperator, type TopupPlan, type TopupService } from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, TextInput, View } from "react-native";

import { GlassSurface } from "@/components/Glass";
import { Sheet } from "@/components/Sheet";
import { AppText, Button, Card, EmptyState, Icon, Notice, Screen, ScreenHeader, Segmented } from "@/components/ui";
import { ORDER_POLL_LIMIT, ORDER_POLL_MS } from "@/features/store/store-spec";
import { accountOk, billersOf, confirmText, countryName, defaultCountryIso3, isTopupOrder, normalizeMobile, planLine, plansFor, searchCountries, TOPUP_STAGE, TOPUP_TABS, type TopupTab } from "@/features/topups/topup-spec";
import { getApi } from "@/lib/api";
import { confirmWalletPayment } from "@/lib/device-lock";
import { chatTime } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

function errText(e: unknown, fallback: string) {
  return e instanceof FrenzsaveError && e.message ? e.message : fallback;
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress(): void }) {
  const { theme } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: on }} onPress={onPress} style={{ paddingHorizontal: 14, height: 36, justifyContent: "center", borderRadius: theme.radius.pill, backgroundColor: on ? theme.colors.text : theme.colors.surface, borderWidth: 1, borderColor: on ? theme.colors.text : theme.colors.border }}>
      <AppText variant="bodyStrong" numberOfLines={1} style={{ fontSize: 14, color: on ? theme.colors.background : theme.colors.text }}>
        {label}
      </AppText>
    </Pressable>
  );
}

function GlassInput(props: { label: string; value: string; onChangeText(v: string): void; placeholder: string; icon: Parameters<typeof Icon>[0]["name"]; keyboardType?: "phone-pad" | "default"; onSubmit?(): void }) {
  const { theme } = useTheme();
  return (
    <GlassSurface style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, height: 48, borderRadius: theme.radius.pill }}>
      <Icon name={props.icon} size={18} color={theme.colors.textSecondary} />
      <TextInput accessibilityLabel={props.label} value={props.value} onChangeText={props.onChangeText} placeholder={props.placeholder} placeholderTextColor={theme.colors.textSecondary} keyboardType={props.keyboardType ?? "default"} autoCorrect={false} autoCapitalize="none" returnKeyType="search" onSubmitEditing={props.onSubmit} style={{ flex: 1, color: theme.colors.text, fontSize: 16 }} />
    </GlassSurface>
  );
}

function PlanRow({ p, perCoin, onPress }: { p: TopupPlan; perCoin: number; onPress(): void }) {
  const { theme } = useTheme();
  const line = planLine(p);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${p.name}, ${fcText(p.priceCents, perCoin)}`} onPress={onPress} style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingVertical: 10 }}>
      <View style={{ flex: 1 }}>
        <AppText variant="bodyStrong" numberOfLines={2}>
          {p.name}
        </AppText>
        {line ? (
          <AppText variant="caption" tone="secondary" numberOfLines={1}>
            {line}
          </AppText>
        ) : null}
      </View>
      <AppText variant="bodyStrong">{fcText(p.priceCents, perCoin)}</AppText>
    </Pressable>
  );
}

/** A top-up as it stands, kept fresh while the operator works. */
function OrderView({ order, onChange }: { order: StoreOrder; onChange(o: StoreOrder): void }) {
  const { theme } = useTheme();
  const stage = TOPUP_STAGE[order.stage] ?? TOPUP_STAGE.needs_attention;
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
  return (
    <View style={{ gap: theme.spacing.md }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
        {stage.done ? <Icon name={order.stage === "delivered" ? "checkmark-circle" : "information-circle"} size={22} color={theme.colors.accentInk} /> : <ActivityIndicator color={theme.colors.textSecondary} />}
        <AppText variant="bodyStrong">{stage.label}</AppText>
      </View>
      <AppText tone="secondary">{order.failureReason && order.stage === "returned" ? `${stage.body} (${order.failureReason})` : stage.body}</AppText>
      <GlassSurface style={{ padding: theme.spacing.md, borderRadius: theme.radius.lg, gap: 6 }}>
        {(
          [
            [order.service === "bill" ? "Account" : "Phone", order.recipient],
            ["Plan", order.productName],
            ["Reference", order.reference],
          ] as const
        )
          .filter(([, v]) => !!v)
          .map(([k, v]) => (
            <View key={k} style={{ flexDirection: "row", gap: theme.spacing.sm }}>
              <AppText variant="caption" tone="secondary" style={{ width: 76 }}>
                {k}
              </AppText>
              <AppText variant="caption" selectable style={{ flex: 1 }}>
                {v}
              </AppText>
            </View>
          ))}
      </GlassSurface>
    </View>
  );
}

function PaySheet({ plan, presetRecipient, coin, onClose }: { plan: TopupPlan | null; presetRecipient: string | null; coin: CoinWallet; onClose(): void }) {
  const { theme } = useTheme();
  const router = useRouter();
  const [recipient, setRecipient] = useState(presetRecipient ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ text: string; short: boolean } | null>(null);
  const [order, setOrder] = useState<StoreOrder | null>(null);
  // one key per plan + recipient + price the member decides to pay: a retry after a dropped connection finds the same order
  const key = useRef<{ sig: string; key: string } | null>(null);
  if (!plan) return null;
  const perCoin = coin.centsPerCoin;
  const price = fcText(plan.priceCents, perCoin);
  const short = coin.availableCents < plan.priceCents;
  const isPhone = plan.recipient === "mobile_number";
  const cleaned = isPhone ? normalizeMobile(recipient) : accountOk(recipient) ? recipient.trim() : null;

  const pay = async () => {
    if (busy || !cleaned) return;
    const sig = `${plan.id}|${cleaned}|${plan.priceCents}`;
    if (key.current?.sig !== sig) key.current = { sig, key: giftKey().replace("gift_", "topup_") };
    if (!(await confirmWalletPayment(`Pay ${price} from your wallet`))) return;
    setBusy(true);
    setError(null);
    try {
      setOrder(await getApi().buyTopup({ planId: plan.id, recipient: cleaned, expectedCents: plan.priceCents, idempotencyKey: key.current.key }));
      key.current = null;
    } catch (e) {
      const reason = e instanceof FrenzsaveError ? (e.details as { reason?: string } | undefined)?.reason : undefined;
      setError({ text: errText(e, "Nothing was taken. Try again."), short: reason === "insufficient" });
    } finally {
      setBusy(false);
    }
  };

  const confirm = () => {
    if (!cleaned) return;
    const c = confirmText(plan, cleaned, price);
    Alert.alert(c.title, c.body, [
      { text: "Cancel", style: "cancel" },
      { text: "Pay", onPress: () => void pay() },
    ]);
  };

  return (
    <Sheet visible onClose={onClose} title={`${plan.operatorName}`}>
      <View style={{ paddingHorizontal: theme.spacing.lg, gap: theme.spacing.md }}>
        {order ? (
          <OrderView order={order} onChange={setOrder} />
        ) : (
          <>
            <View style={{ gap: 4 }}>
              <AppText variant="bodyStrong">{plan.name}</AppText>
              {planLine(plan) ? <AppText tone="secondary">{planLine(plan)}</AppText> : null}
              {plan.description ? (
                <AppText variant="caption" tone="secondary">
                  {plan.description}
                </AppText>
              ) : null}
            </View>
            {presetRecipient ? (
              <AppText>
                To <AppText variant="bodyStrong">{presetRecipient}</AppText>
              </AppText>
            ) : (
              <GlassInput label={isPhone ? "Phone number" : "Account number"} value={recipient} onChangeText={setRecipient} placeholder={isPhone ? "+234 803 123 4567" : "Account, meter or smartcard number"} icon={isPhone ? "call-outline" : "document-text-outline"} keyboardType={isPhone ? "phone-pad" : "default"} />
            )}
            <AppText variant="title">{price}</AppText>
            <AppText variant="caption" tone="secondary">
              You have {fcText(coin.availableCents, perCoin)} to spend.
            </AppText>
            {error ? <Notice tone="error">{error.text}</Notice> : null}
            {short || error?.short ? <Button label="Add Frenz Coins" variant="outline" icon="add-circle-outline" onPress={() => (onClose(), router.push("/wallet"))} /> : null}
            <Button label={busy ? "Paying…" : "Pay from wallet"} icon="wallet-outline" disabled={busy || short || !cleaned} onPress={confirm} />
          </>
        )}
      </View>
    </Sheet>
  );
}

/** Airtime and Data: a number → its operator → that operator's plans. */
function PhoneTab({ service, perCoin, onPick }: { service: Exclude<TopupService, "bill">; perCoin: number; onPick(p: TopupPlan, recipient: string): void }) {
  const { theme } = useTheme();
  const [raw, setRaw] = useState("");
  const [number, setNumber] = useState<string | null>(null);
  const [operators, setOperators] = useState<TopupOperator[] | null>(null);
  const [operatorId, setOperatorId] = useState<string | null>(null);
  const [plans, setPlans] = useState<TopupPlan[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const find = async () => {
    const n = normalizeMobile(raw);
    if (!n) return setError("Enter the number with its country code, like +234 803 123 4567.");
    setBusy(true);
    setError(null);
    setOperators(null);
    setPlans(null);
    // cleared first, so the same operator found again still loads its plans
    setOperatorId(null);
    try {
      const r = await getApi().lookupTopupNumber(n);
      setNumber(r.mobileNumber);
      setOperators(r.operators);
      setOperatorId(r.operators[0]?.id ?? null);
      if (!r.operators.length) setError("No operator was found for this number.");
    } catch (e) {
      setError(errText(e, "We couldn't check that number. Try again."));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!operatorId) return;
    const ctl = new AbortController();
    getApi()
      .topupPlans({ operatorId }, ctl.signal)
      .then(
        (p) => !ctl.signal.aborted && setPlans(p),
        (e) => !ctl.signal.aborted && (setPlans([]), setError(errText(e, "We couldn't load the plans."))),
      );
    return () => ctl.abort();
  }, [operatorId]);

  const shown = useMemo(() => plansFor(plans ?? [], service), [plans, service]);
  return (
    <View style={{ gap: theme.spacing.md }}>
      <GlassInput label="Phone number" value={raw} onChangeText={setRaw} placeholder="+234 803 123 4567" icon="call-outline" keyboardType="phone-pad" onSubmit={() => void find()} />
      <Button label={busy ? "Checking…" : "Find plans"} icon="search" disabled={busy || !raw.trim()} onPress={() => void find()} />
      {error ? <Notice tone="error">{error}</Notice> : null}
      {operators && operators.length > 1 ? (
        <View style={{ gap: 6 }}>
          <AppText variant="caption" tone="secondary">
            Operator — change it if the number moved networks
          </AppText>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: theme.spacing.sm }}>
            {operators.map((o) => (
              <Chip key={o.id} label={o.name} on={operatorId === o.id} onPress={() => o.id !== operatorId && (setPlans(null), setError(null), setOperatorId(o.id))} />
            ))}
          </ScrollView>
        </View>
      ) : operators?.length === 1 ? (
        <AppText variant="caption" tone="secondary">
          {operators[0]!.name}
          {operators[0]!.countryName ? ` · ${operators[0]!.countryName}` : ""}
        </AppText>
      ) : null}
      {operatorId && number ? (
        !plans ? (
          <ActivityIndicator color={theme.colors.textSecondary} />
        ) : shown.length ? (
          <View>
            {shown.map((p) => (
              <PlanRow key={p.id} p={p} perCoin={perCoin} onPress={() => onPick(p, number)} />
            ))}
          </View>
        ) : (
          <Card>
            <EmptyState icon={service === "data" ? "wifi-outline" : "call-outline"} title={`No ${service === "data" ? "data" : "airtime"} plans`} body="This operator has no plans we can sell right now. Try another operator." tag={null} />
          </Card>
        )
      ) : null}
    </View>
  );
}

/** Bills: a country → its billers → a plan → the account number (asked in the pay sheet). */
function BillsTab({ perCoin, onPick }: { perCoin: number; onPick(p: TopupPlan): void }) {
  const { theme } = useTheme();
  const [country, setCountry] = useState(() => defaultCountryIso3(Intl.DateTimeFormat().resolvedOptions().locale));
  const [picking, setPicking] = useState(false);
  const [q, setQ] = useState("");
  const [plans, setPlans] = useState<TopupPlan[] | null>(null);
  const [biller, setBiller] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctl = new AbortController();
    getApi()
      .topupPlans({ country }, ctl.signal)
      .then(
        (p) => !ctl.signal.aborted && setPlans(p),
        (e) => !ctl.signal.aborted && (setPlans([]), setError(errText(e, "We couldn't load the bills."))),
      );
    return () => ctl.abort();
  }, [country]);

  const billers = useMemo(() => billersOf(plans ?? []), [plans]);
  const shown = useMemo(() => plansFor(plans ?? [], "bill").filter((p) => !biller || p.operatorId === biller), [plans, biller]);
  return (
    <View style={{ gap: theme.spacing.md }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Country: ${countryName(country)}. Change`} onPress={() => setPicking(true)}>
        <GlassSurface interactive style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, height: 48, borderRadius: theme.radius.pill }}>
          <Icon name="globe-outline" size={18} color={theme.colors.textSecondary} />
          <AppText variant="bodyStrong" style={{ flex: 1 }}>
            {countryName(country)}
          </AppText>
          <Icon name="chevron-down" size={16} color={theme.colors.textSecondary} />
        </GlassSurface>
      </Pressable>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {!plans ? (
        <ActivityIndicator color={theme.colors.textSecondary} />
      ) : !billers.length ? (
        <Card>
          <EmptyState icon="flash-outline" title="No bills here yet" body={`There are no electricity, TV, internet or water bills we can pay in ${countryName(country)} right now.`} tag={null} />
        </Card>
      ) : (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: theme.spacing.sm }}>
            <Chip label="All" on={!biller} onPress={() => setBiller(null)} />
            {billers.map((b) => (
              <Chip key={b.id} label={b.name} on={biller === b.id} onPress={() => setBiller(b.id)} />
            ))}
          </ScrollView>
          <View>
            {shown.map((p) => (
              <PlanRow key={p.id} p={p} perCoin={perCoin} onPress={() => onPick(p)} />
            ))}
          </View>
        </>
      )}
      <Sheet visible={picking} onClose={() => setPicking(false)} title="Country">
        <View style={{ paddingHorizontal: theme.spacing.lg, gap: theme.spacing.sm }}>
          <GlassInput label="Search countries" value={q} onChangeText={setQ} placeholder="Search" icon="search" />
          <ScrollView style={{ maxHeight: 420 }} keyboardShouldPersistTaps="handled">
            {searchCountries(q).map(([iso3, , name]) => (
              <Pressable key={iso3} accessibilityRole="button" accessibilityState={{ selected: iso3 === country }} onPress={() => (iso3 !== country && (setPlans(null), setBiller(null), setError(null), setCountry(iso3)), setPicking(false), setQ(""))} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 12 }}>
                <AppText style={{ flex: 1 }}>{name}</AppText>
                {iso3 === country ? <Icon name="checkmark" size={18} color={theme.colors.accentInk} /> : null}
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </Sheet>
    </View>
  );
}

export default function TopupsScreen() {
  const { theme } = useTheme();
  const [tab, setTab] = useState<TopupTab>("airtime");
  const [coin, setCoin] = useState<CoinWallet | null>(null);
  const [orders, setOrders] = useState<StoreOrder[] | null>(null);
  const [paying, setPaying] = useState<{ plan: TopupPlan; recipient: string | null } | null>(null);
  const [openOrder, setOpenOrder] = useState<StoreOrder | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    const ctl = new AbortController();
    const api = getApi();
    Promise.allSettled([api.coinWallet(ctl.signal), api.storeOrders(ctl.signal)]).then(([c, o]) => {
      if (ctl.signal.aborted) return;
      if (c.status === "fulfilled") setCoin(c.value);
      setOrders(o.status === "fulfilled" ? o.value.filter(isTopupOrder) : []);
    });
    return () => ctl.abort();
  }, [nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const perCoin = coin?.centsPerCoin ?? 100;

  return (
    <Screen edges={[]}>
      <ScreenHeader title="Airtime, data & bills" />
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
      <Segmented<TopupTab> label="Top-ups" options={TOPUP_TABS} value={tab} onChange={setTab} />

      {tab === "airtime" || tab === "data" ? (
        <PhoneTab key={tab} service={tab} perCoin={perCoin} onPick={(plan, recipient) => setPaying({ plan, recipient })} />
      ) : tab === "bill" ? (
        <BillsTab perCoin={perCoin} onPick={(plan) => setPaying({ plan, recipient: null })} />
      ) : !orders ? (
        <ActivityIndicator color={theme.colors.textSecondary} />
      ) : !orders.length ? (
        <Card>
          <EmptyState icon="receipt-outline" title="No top-ups yet" body="Airtime, data and bills you pay for show up here." tag={null} />
        </Card>
      ) : (
        <View>
          {orders.map((o) => (
            <Pressable key={o.id} accessibilityRole="button" onPress={() => setOpenOrder(o)} style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingVertical: 10 }}>
              <View style={{ flex: 1 }}>
                <AppText variant="bodyStrong" numberOfLines={1}>
                  {o.productName}
                </AppText>
                <AppText variant="caption" tone="secondary" numberOfLines={1}>
                  {[o.recipient, TOPUP_STAGE[o.stage]?.label, chatTime(o.createdAt)].filter(Boolean).join(" · ")}
                </AppText>
              </View>
              <AppText variant="bodyStrong">−{fcText(o.priceCents, perCoin)}</AppText>
              <Icon name="chevron-forward" size={16} color={theme.colors.textSecondary} />
            </Pressable>
          ))}
        </View>
      )}

      {coin && paying ? <PaySheet key={`${paying.plan.id}|${paying.recipient ?? ""}`} plan={paying.plan} presetRecipient={paying.recipient} coin={coin} onClose={() => (setPaying(null), reload())} /> : null}
      <Sheet visible={!!openOrder} onClose={() => (setOpenOrder(null), reload())} title={openOrder?.productName ?? ""}>
        <View style={{ paddingHorizontal: theme.spacing.lg }}>{openOrder ? <OrderView order={openOrder} onChange={setOpenOrder} /> : null}</View>
      </Sheet>
    </Screen>
  );
}
