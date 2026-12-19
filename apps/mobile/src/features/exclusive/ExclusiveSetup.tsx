/**
 * "Get paid for your content" — the creator's Exclusive setup on their own profile (website features/sub/sub-tab.tsx
 * GetPaidSetup): four short steps — your price (or Inquiry with an auto message), how you earn, getting paid, go live.
 * Each step is saved as they go (POST /api/members op "settings"), so leaving and coming back resumes. The server checks
 * the price against the admin's bounds again; nothing here moves money.
 */
import type { AppExclusive } from "@frenzsave/sdk";
import { useState } from "react";
import { View } from "react-native";

import { Field } from "@/components/forms";
import { AppText, Button, Card, Notice, Segmented } from "@/components/ui";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

import { usdText } from "./exclusive-rules";
import { centsFromDollars, dollarsField, howExclusiveWorks, priceProblem, withFee } from "./profile-exclusive";

const STEPS = ["Your price", "How you earn", "Getting paid", "Go live"] as const;
const INQUIRY_PLACEHOLDER = "Thanks for asking! Price: … · Quality: … · You get: … · Access for: 30 days";

type Owner = NonNullable<AppExclusive["owner"]>;

export function ExclusiveSetup({ owner, os, onLive }: { owner: Owner; os: string; onLive(settings: Owner["settings"]): void }) {
  const { theme } = useTheme();
  const { settings, bounds } = owner;
  const [step, setStep] = useState(Math.min(3, Math.max(0, settings.setupStep)));
  const [price, setPrice] = useState(dollarsField(settings.priceCents));
  const [mode, setMode] = useState<"price" | "inquiry">(settings.pricingMode ?? "price");
  const [message, setMessage] = useState(settings.inquiryMessage ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cents = centsFromDollars(price);
  const problem = priceProblem(cents, bounds);
  const how = howExclusiveWorks(os, bounds).creators;

  const save = async (patch: Parameters<ReturnType<typeof getApi>["saveExclusiveSettings"]>[0]) => {
    setBusy(true);
    setError(null);
    try {
      await getApi().saveExclusiveSettings(patch);
      return true;
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "That didn't save. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const go = async (next: number, patch: Parameters<ReturnType<typeof getApi>["saveExclusiveSettings"]>[0] = {}) => {
    if (await save({ step: next, ...patch })) setStep(next);
  };

  const finish = async () => {
    if (cents === null || problem) return setStep(0);
    const text = message.trim() || null;
    if (mode === "inquiry" && !text) return setError("Write the message people get when they inquire.");
    if (await save({ priceCents: cents, pricingMode: mode, inquiryMessage: text, complete: true })) {
      onLive({ ...settings, priceCents: cents, pricingMode: mode, inquiryMessage: text, active: true, setupCompleted: true, setupStep: 4 });
    }
  };

  return (
    <Card>
      <View style={{ gap: theme.spacing.md }}>
        <AppText variant="label" tone="accent">
          FRENZ EXCLUSIVE
        </AppText>
        <AppText variant="title">Get paid for your content</AppText>
        <AppText variant="caption" tone="secondary">
          Step {step + 1} of {STEPS.length} · {STEPS[step]}
        </AppText>
        <View style={{ flexDirection: "row", gap: 4 }}>
          {STEPS.map((s, i) => (
            <View key={s} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i <= step ? theme.colors.accent : theme.colors.fill }} />
          ))}
        </View>

        {step === 0 ? (
          <>
            <AppText variant="heading">What should a subscription cost?</AppText>
            <AppText tone="secondary">Subscribers unlock your private posts for 30 days. Prices are in US dollars.</AppText>
            <Field label="Monthly price (USD)" value={price} onChange={setPrice} max={9} keyboardType="decimal-pad" prefix="$" placeholder={dollarsField(bounds.minPriceCents) || "5"} />
            {cents !== null && !problem ? (
              <AppText variant="caption" tone="secondary">
                You earn {usdText(cents)} · subscribers pay {usdText(withFee(cents, bounds.purchaseFeePercent))} with the {bounds.purchaseFeePercent}% purchase fee
              </AppText>
            ) : price ? (
              <AppText variant="caption" tone="danger">
                {problem}
              </AppText>
            ) : null}
            <AppText variant="bodyStrong">How visitors see your price</AppText>
            <Segmented<"price" | "inquiry">
              label="How visitors see your price"
              value={mode}
              onChange={setMode}
              options={[
                { value: "price", label: "Show the price" },
                { value: "inquiry", label: "Inquiry" },
              ]}
            />
            {mode === "inquiry" ? (
              <>
                <AppText variant="caption" tone="secondary">
                  Visitors see Inquire instead of a price. Tapping it opens your chat and posts this message in your name. Your monthly price still applies to anyone who subscribes.
                </AppText>
                <Field label="Your auto message" value={message} onChange={setMessage} max={1000} multiline placeholder={INQUIRY_PLACEHOLDER} />
              </>
            ) : null}
            <Button label="Continue" onPress={() => void go(1, { priceCents: cents ?? undefined })} disabled={!!problem || busy} loading={busy} />
          </>
        ) : step === 1 || step === 2 ? (
          <>
            <AppText variant="heading">{step === 1 ? "How you earn" : "Getting paid"}</AppText>
            {(step === 1 ? how.slice(0, 3) : how.slice(3)).map((it) => (
              <View key={it.title} style={{ gap: 2 }}>
                <AppText variant="bodyStrong">{it.title}</AppText>
                <AppText variant="callout" tone="secondary">
                  {it.body}
                </AppText>
              </View>
            ))}
            {step === 2 ? <Notice tone="info">You can add your bank account for withdrawals later, from your Exclusive dashboard.</Notice> : null}
            <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
              <Button label="Back" variant="outline" flex onPress={() => void go(step - 1)} disabled={busy} />
              <Button label="Continue" flex onPress={() => void go(step + 1)} disabled={busy} loading={busy} />
            </View>
          </>
        ) : (
          <>
            <AppText variant="heading">Ready to go live</AppText>
            {cents !== null && !problem ? (
              <View style={{ gap: 2 }}>
                <AppText variant="title">{usdText(cents)} / month</AppText>
                <AppText variant="caption" tone="secondary">
                  {mode === "inquiry" ? "Shown as Inquiry on your profile" : `Subscribers pay ${usdText(withFee(cents, bounds.purchaseFeePercent))} with the purchase fee`}
                </AppText>
              </View>
            ) : (
              <AppText tone="danger">Go back and set your price first.</AppText>
            )}
            <AppText tone="secondary">Once live, the Exclusive tab on your profile shows your posts blurred to everyone and unlocked for subscribers. You can pause or change the price any time.</AppText>
            <Button label={busy ? "Going live…" : "Go live"} icon="rocket-outline" onPress={() => void finish()} disabled={busy || cents === null || !!problem} loading={busy} />
            <Button label="Back" variant="outline" onPress={() => void go(2)} disabled={busy} />
          </>
        )}
        {error ? <Notice tone="error">{error}</Notice> : null}
      </View>
    </Card>
  );
}
