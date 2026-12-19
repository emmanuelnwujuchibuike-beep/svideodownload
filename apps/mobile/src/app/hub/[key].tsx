/**
 * One section of your profile hub (features/hub): reputation with every rank and how to rank up, achievements,
 * profile health, analytics, life journey, top friends, recent activity, time capsules and your private journal.
 * The last answer is kept for the visit, so reopening a section shows it at once while it refreshes.
 */
import { FrenzsaveError, type HubSection, type ProfileHubKey } from "@frenzsave/sdk";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { Button, Notice, Screen, ScreenHeader } from "@/components/ui";
import { hubItem } from "@/features/hub/hub-meta";
import { AchievementsView, ActivityView, AnalyticsView, CapsulesView, FriendsView, HealthView, JournalView, JourneyView, ReputationView } from "@/features/hub/HubSections";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

const cache = new Map<string, HubSection>();

export default function HubScreen() {
  const { key: raw } = useLocalSearchParams<{ key: string }>();
  const item = hubItem(String(raw ?? ""));
  const { theme } = useTheme();
  const auth = useAuth();
  const me = auth.session?.user.id ?? "anon";
  const id = `${me}:${item?.key ?? ""}`;
  const [data, setData] = useState<HubSection | null>(() => cache.get(id) ?? null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    if (!item || auth.status !== "signed-in") return;
    const ctl = new AbortController();
    getApi()
      .profileHub(item.key as ProfileHubKey, ctl.signal)
      .then(
        (s) => {
          if (ctl.signal.aborted) return;
          cache.set(id, s);
          setData(s);
          setError(null);
        },
        (e: unknown) => !ctl.signal.aborted && setError(e instanceof FrenzsaveError && e.message ? e.message : "Couldn't load this. Try again."),
      );
    return () => ctl.abort();
  }, [id, item, auth.status, nonce]);

  if (!item) return <Screen edges={[]}><Notice tone="error">This section doesn&apos;t exist.</Notice></Screen>;
  if (auth.status !== "signed-in") return <Screen edges={[]}><ScreenHeader title={item.title} /><Notice>Sign in to see your {item.title.toLowerCase()}.</Notice></Screen>;

  let body: React.ReactNode = null;
  if (data)
    switch (data.key) {
      case "reputation": body = <ReputationView data={data} />; break;
      case "achievements": body = <AchievementsView items={data.achievements} />; break;
      case "health": body = <HealthView health={data.health} />; break;
      case "analytics": body = <AnalyticsView data={data} />; break;
      case "journey": body = <JourneyView entries={data.entries} />; break;
      case "friends": body = <FriendsView friends={data.friends} />; break;
      case "activity": body = <ActivityView rows={data.rows} />; break;
      case "capsules": body = <CapsulesView capsules={data.capsules} onChanged={reload} />; break;
      case "journal": body = <JournalView entries={data.entries} onChanged={reload} />; break;
    }

  return (
    <Screen edges={[]}>
      <ScreenHeader title={item.title} subtitle={item.blurb} />
      {body ??
        (error ? (
          <View style={{ gap: theme.spacing.md }}>
            <Notice tone="error">{error}</Notice>
            <Button label="Try again" variant="outline" icon="refresh" onPress={reload} />
          </View>
        ) : (
          <ActivityIndicator color={theme.colors.textSecondary} style={{ marginTop: theme.spacing.xl }} />
        ))}
    </Screen>
  );
}
