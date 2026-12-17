import { LinearGradient } from "expo-linear-gradient";
import { View } from "react-native";

import { AppText, Badge, Card, EmptyState, Icon, Screen, ScreenHeader } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

export default function ExploreScreen() {
  const { theme } = useTheme();
  return (
    <Screen band>
      <ScreenHeader title="Explore" subtitle="What everyone's watching right now." />

      <LinearGradient
        colors={theme.colors.gradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ borderRadius: theme.radius.xl, padding: theme.spacing.xl, gap: theme.spacing.md, overflow: "hidden" }}
      >
        <View style={{ position: "absolute", width: 200, height: 200, borderRadius: 100, right: -70, top: -80, backgroundColor: theme.colors.onGradientSoft }} />
        <Badge label="Coming soon" tone="onGradient" />
        <AppText variant="display" tone="onGradient" style={{ fontSize: 30, lineHeight: 34 }}>
          Trending on Frenz
        </AppText>
        <AppText variant="callout" tone="onGradientMuted">
          {"Reels, creators and sounds people can't stop sharing — all in one swipe."}
        </AppText>
        <View style={{ flexDirection: "row", gap: theme.spacing.sm, marginTop: theme.spacing.xs }}>
          {(["flame", "musical-notes", "people"] as const).map((name) => (
            <View key={name} style={{ width: 40, height: 40, borderRadius: 13, backgroundColor: theme.colors.onGradientSoft, alignItems: "center", justifyContent: "center" }}>
              <Icon name={name} size={20} color={theme.colors.onGradient} />
            </View>
          ))}
        </View>
      </LinearGradient>

      <Card>
        <EmptyState icon="search-outline" title="Search people and posts" body="Find friends by name or @handle, and discover posts by topic." />
      </Card>
    </Screen>
  );
}
