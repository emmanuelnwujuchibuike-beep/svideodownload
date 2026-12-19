/**
 * A Frenz policy, in the app: Community Guidelines, the Frenz AI Use Policy, Frenz on iPhone. The same text as the
 * website (lib/sdk/policies.ts), drawn natively so it reads without leaving the app.
 */
import { policyById } from "@frenzsave/sdk";
import { useLocalSearchParams } from "expo-router";
import { View } from "react-native";

import { AppText, Notice, Screen, ScreenHeader } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

export default function PolicyScreen() {
  const { theme } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const policy = policyById(id ?? "");
  if (!policy) {
    return (
      <Screen>
        <ScreenHeader title="Policy" />
        <Notice>{"This page isn't available."}</Notice>
      </Screen>
    );
  }
  return (
    <Screen>
      <ScreenHeader title={policy.title} subtitle={policy.summary} />
      <AppText variant="caption" tone="secondary">
        Updated {new Date(`${policy.updated}T12:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })}
      </AppText>
      {policy.sections.map((s) => (
        <View key={s.heading} style={{ gap: theme.spacing.sm }}>
          <AppText variant="heading">{s.heading}</AppText>
          {s.body.map((line) =>
            line.startsWith("• ") ? (
              <View key={line} style={{ flexDirection: "row", gap: 8, paddingRight: theme.spacing.md }}>
                <AppText tone="secondary">•</AppText>
                <AppText style={{ flex: 1 }}>{line.slice(2)}</AppText>
              </View>
            ) : (
              <AppText key={line}>{line}</AppText>
            ),
          )}
        </View>
      ))}
    </Screen>
  );
}
