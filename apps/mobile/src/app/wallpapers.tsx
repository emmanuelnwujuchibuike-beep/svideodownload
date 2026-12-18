import { View } from "react-native";

import { AppText, Badge, Card, EmptyState, Screen } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

export default function WallpapersScreen() {
  const { theme } = useTheme();
  return (
    <Screen edges={[]}>
      <Card>
        <View style={{ gap: theme.spacing.md }}>
          <Badge label="Coming soon" />
          <AppText variant="display">Wallpapers</AppText>
          <AppText variant="callout" tone="secondary">
            Designs from the Frenz community, sized for your screen and free to download.
          </AppText>
        </View>
      </Card>

      <Card>
        <EmptyState icon="images-outline" title="Fresh walls, soon" body="Browse by mood and colour, preview on your lock screen, and save in full HD." tag={null} />
      </Card>
    </Screen>
  );
}
