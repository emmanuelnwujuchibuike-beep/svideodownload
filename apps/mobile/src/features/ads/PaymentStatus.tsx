/** The payment for an ad (a campaign or a promoted post), polled until it settles. Shared by the Ads and Promote screens. */
import type { AdPaymentView } from "@frenzsave/sdk";
import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { AppText, Button, Icon, Notice } from "@/components/ui";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

import { campaignStatusText, PAYMENT_POLL_LIMIT, PAYMENT_POLL_MS, PAYMENT_TEXT } from "./ad-spec";

export function PaymentStatus({ reference, onDone, doneLabel = "See my campaigns" }: { reference: string; onDone(): void; doneLabel?: string }) {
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
      <Button label={doneLabel} variant="outline" icon="megaphone-outline" onPress={onDone} />
    </View>
  );
}
