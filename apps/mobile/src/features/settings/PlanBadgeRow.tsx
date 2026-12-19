/**
 * "Show my plan badge" — a plain on/off switch in Settings → Profile (owner 2026-12-19: "I don't see a way to turn
 * the plan badge on for public in the profile settings; it should be on by default and users can turn it off").
 * It writes the same 0366 audience the Privacy screen's "Who can see my Pro / Business badge" picker does:
 * on = everyone, off = nobody. A narrower choice made there (followers, friends) shows as on and is kept until
 * this switch is changed. Until the setting loads (or if it can't), the switch shows the default: on.
 */
import { FrenzsaveError } from "@frenzsave/sdk";
import { useEffect, useState } from "react";
import { Alert, StyleSheet, Switch, View } from "react-native";

import { AppText, IconChip } from "@/components/ui";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

import { planBadgeOn } from "./plan-badge";

export function PlanBadgeRow({ last }: { last?: boolean }) {
  const { theme } = useTheme();
  const [on, setOn] = useState(true);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const ac = new AbortController();
    getApi()
      .privacySettings(ac.signal)
      .then(
        (s) => {
          if (ac.signal.aborted) return;
          setOn(planBadgeOn(s.plan_badge_visibility));
          setReady(true);
        },
        () => !ac.signal.aborted && setReady(true),
      );
    return () => ac.abort();
  }, []);

  const change = (v: boolean) => {
    setOn(v);
    setSaving(true);
    getApi()
      .savePrivacy({ plan_badge_visibility: v ? "everyone" : "nobody" })
      .then(
        () => setSaving(false),
        (e: unknown) => {
          setSaving(false);
          setOn(!v);
          Alert.alert("Not saved", e instanceof FrenzsaveError && e.message ? e.message : "Check your connection and try again.");
        },
      );
  };

  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingVertical: 13, borderBottomWidth: last ? 0 : StyleSheet.hairlineWidth, borderBottomColor: theme.colors.border }}>
      <IconChip name="diamond-outline" size={36} tone="accent" />
      <View style={{ flex: 1, gap: 1 }}>
        <AppText variant="bodyStrong">Show my plan badge</AppText>
        <AppText variant="caption" tone="secondary">
          {on ? "Everyone sees your Pro / Business badge" : "Only you see your Pro / Business badge"}
        </AppText>
      </View>
      <Switch accessibilityLabel="Show my plan badge to everyone" value={on} onValueChange={change} disabled={!ready || saving} trackColor={{ true: theme.colors.brand, false: theme.colors.fill }} />
    </View>
  );
}
