/**
 * Your Exclusive dashboard (website app/(app)/exclusive/dashboard + /exclusive/earnings): balances, the last 7 / 30 / 90
 * days, your price or Inquiry with its auto message, live or paused, and recent activity. Every number is the server's
 * (GET /api/sub/earnings, /api/sub/earnings/overview); nothing is estimated. Withdrawing (bank account, name check) is on
 * frenzsave.com for now.
 */
import type { AppExclusive, SubEarningsOverview, SubEarningsView } from "@frenzsave/sdk";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";

import { Field, FormGroup, SwitchRow } from "@/components/forms";
import { AppText, Button, Card, Notice, Segmented } from "@/components/ui";
import { usdText } from "@/features/exclusive/exclusive-rules";
import { centsFromDollars, dollarsField, priceProblem, withFee } from "@/features/exclusive/profile-exclusive";
import { openExternal } from "@/features/links/leave";
import { getApi } from "@/lib/api";
import { env } from "@/lib/env";
import { useTheme } from "@/theme/ThemeProvider";

type Owner = NonNullable<AppExclusive["owner"]>;
type Days = "7" | "30" | "90";

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <View style={{ flexBasis: "47%", flexGrow: 1, gap: 2, padding: 12, borderRadius: 14 }}>
      <AppText variant="heading">{value}</AppText>
      <AppText variant="caption" tone="secondary">
        {label}
      </AppText>
    </View>
  );
}

export default function ExclusiveDashboard() {
  const { theme } = useTheme();
  const [owner, setOwner] = useState<Owner | null>(null);
  const [earn, setEarn] = useState<SubEarningsView | null>(null);
  const [days, setDays] = useState<Days>("30");
  const [overview, setOverview] = useState<SubEarningsOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [price, setPrice] = useState("");
  const [mode, setMode] = useState<"price" | "inquiry">("price");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const ctl = new AbortController();
    const api = getApi();
    api.profile(ctl.signal).then(
      (p) => {
        if (ctl.signal.aborted) return;
        const o = p.exclusive?.owner ?? null;
        setOwner(o);
        if (o) {
          setPrice(dollarsField(o.settings.priceCents));
          setMode(o.settings.pricingMode ?? "price");
          setMessage(o.settings.inquiryMessage ?? "");
        }
      },
      (e: unknown) => !ctl.signal.aborted && setError(e instanceof Error ? e.message : "Couldn't load."),
    );
    api.subEarnings(ctl.signal).then((e) => !ctl.signal.aborted && setEarn(e), () => undefined);
    return () => ctl.abort();
  }, []);

  useEffect(() => {
    const ctl = new AbortController();
    getApi()
      .subEarningsOverview(Number(days) as 7 | 30 | 90, ctl.signal)
      .then((o) => !ctl.signal.aborted && setOverview(o), () => !ctl.signal.aborted && setOverview(null));
    return () => ctl.abort();
  }, [days]);

  if (!owner) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.background, padding: theme.spacing.lg }}>
        {error ? <Notice tone="error">{error}</Notice> : <ActivityIndicator color={theme.colors.textSecondary} />}
      </View>
    );
  }

  const cents = centsFromDollars(price);
  const problem = priceProblem(cents, owner.bounds);
  const s = owner.settings;

  const save = async (patch: Parameters<ReturnType<typeof getApi>["saveExclusiveSettings"]>[0], next: Owner["settings"]) => {
    setSaving(true);
    setNote(null);
    try {
      await getApi().saveExclusiveSettings(patch);
      setOwner({ ...owner, settings: next });
      setNote({ ok: true, text: "Saved." });
    } catch (e) {
      setNote({ ok: false, text: e instanceof Error && e.message ? e.message : "That didn't save." });
    } finally {
      setSaving(false);
    }
  };

  const savePrice = () => {
    if (cents === null || problem) return;
    const text = message.trim() || null;
    void save({ priceCents: cents, pricingMode: mode, inquiryMessage: text }, { ...s, priceCents: cents, pricingMode: mode, inquiryMessage: text });
  };

  const p = overview?.period ?? null;
  return (
    <ScrollView style={{ flex: 1, backgroundColor: theme.colors.background }} contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.lg, paddingBottom: theme.spacing.xxxl }}>
      <AppText variant="title">Exclusive dashboard</AppText>

      <Card>
        <View style={{ gap: theme.spacing.sm }}>
          <AppText variant="bodyStrong">Balance</AppText>
          {earn ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              <Stat value={usdText(earn.earnings.availableCents)} label="Available to withdraw" />
              <Stat value={usdText(earn.earnings.pendingCents)} label="Clearing" />
              <Stat value={usdText(earn.earnings.lifetimeCents)} label="Lifetime" />
              <Stat value={earn.earnings.activeSubscribers.toLocaleString("en-US")} label="Active subscribers" />
            </View>
          ) : (
            <ActivityIndicator color={theme.colors.textSecondary} />
          )}
          <Button label="Withdraw" icon="arrow-down-circle-outline" variant="outline" onPress={() => void openExternal(`${env.apiBaseUrl}/exclusive/earnings`, { why: "Withdrawals to your bank are on frenzsave.com." })} />
        </View>
      </Card>

      <Card>
        <View style={{ gap: theme.spacing.sm }}>
          <Segmented<Days> label="Period" value={days} onChange={setDays} options={[{ value: "7", label: "7 days" }, { value: "30", label: "30 days" }, { value: "90", label: "90 days" }]} />
          {p ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              <Stat value={usdText(p.netCents)} label="Earned" />
              <Stat value={p.newSubs.toLocaleString("en-US")} label="New subscribers" />
              <Stat value={p.renewals.toLocaleString("en-US")} label="Renewals" />
              <Stat value={overview?.profileVisits === null || overview?.profileVisits === undefined ? "—" : overview.profileVisits.toLocaleString("en-US")} label="Profile visits" />
            </View>
          ) : (
            <AppText tone="secondary">{overview && !overview.analyticsReady ? "Analytics arrive with the next update." : "No activity in this period yet."}</AppText>
          )}
        </View>
      </Card>

      <FormGroup title="Subscription">
        <SwitchRow
          title="Live"
          detail={s.active ? "New people can subscribe." : "Paused: no new subscribers. Current subscribers keep what they paid for."}
          value={s.active}
          disabled={saving}
          onChange={(v) => void save({ active: v }, { ...s, active: v })}
          last
        />
      </FormGroup>

      <Card>
        <View style={{ gap: theme.spacing.sm }}>
          <Field label="Monthly price (USD)" value={price} onChange={setPrice} max={9} keyboardType="decimal-pad" prefix="$" />
          {cents !== null && !problem ? (
            <AppText variant="caption" tone="secondary">
              Subscribers pay {usdText(withFee(cents, owner.bounds.purchaseFeePercent))} with the {owner.bounds.purchaseFeePercent}% purchase fee. You keep {usdText(cents)}.
            </AppText>
          ) : price ? (
            <AppText variant="caption" tone="danger">
              {problem}
            </AppText>
          ) : null}
          <Segmented<"price" | "inquiry"> label="How visitors see your price" value={mode} onChange={setMode} options={[{ value: "price", label: "Show the price" }, { value: "inquiry", label: "Inquiry" }]} />
          {mode === "inquiry" ? <Field label="Your auto message" value={message} onChange={setMessage} max={1000} multiline placeholder="Price, quality, what they get, how long access lasts" /> : null}
          <Button label={saving ? "Saving…" : "Save"} onPress={savePrice} disabled={saving || cents === null || !!problem} loading={saving} />
          {note ? <Notice tone={note.ok ? "success" : "error"}>{note.text}</Notice> : null}
        </View>
      </Card>

      {earn?.earnings.ledger.length ? (
        <Card>
          <View style={{ gap: theme.spacing.sm }}>
            <AppText variant="bodyStrong">Recent activity</AppText>
            {earn.earnings.ledger.slice(0, 12).map((l, i) => (
              <View key={`${l.at}-${i}`} style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
                <AppText variant="callout" style={{ flex: 1 }} numberOfLines={1}>
                  {l.note ?? l.kind.replace(/_/g, " ")}
                </AppText>
                <AppText variant="callout" tone={l.amountCents < 0 ? "danger" : undefined}>
                  {l.amountCents < 0 ? `−${usdText(-l.amountCents)}` : usdText(l.amountCents)}
                </AppText>
              </View>
            ))}
          </View>
        </Card>
      ) : null}
    </ScrollView>
  );
}
