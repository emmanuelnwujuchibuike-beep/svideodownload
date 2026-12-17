import { LinearGradient } from "expo-linear-gradient";
import { View } from "react-native";

import { AppText, Badge, Card, EmptyState, Screen } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

export default function WallpapersScreen() {
  const { theme } = useTheme();
  return (
    <Screen edges={[]} band>
      <LinearGradient
        colors={theme.colors.gradient}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ borderRadius: theme.radius.xl, padding: theme.spacing.xl, gap: theme.spacing.md, overflow: "hidden", marginTop: theme.spacing.sm }}
      >
        <View style={{ position: "absolute", width: 220, height: 220, borderRadius: 110, right: -60, top: -70, backgroundColor: theme.colors.onGradientSoft }} />
        <View style={{ position: "absolute", width: 120, height: 120, borderRadius: 60, left: -30, bottom: -60, backgroundColor: theme.colors.onGradientFaint }} />
        <Badge label="Coming soon" tone="onGradient" />
        <AppText variant="display" tone="onGradient">
          Wallpapers
        </AppText>
        <AppText variant="callout" tone="onGradientMuted">
          Designs from the Frenz community, sized for your screen and free to download.
        </AppText>
      </LinearGradient>

      <Card>
        <EmptyState icon="images-outline" title="Fresh walls, soon" body="Browse by mood and colour, preview on your lock screen, and save in full HD." tag={null} />
      </Card>
    </Screen>
  );
}
