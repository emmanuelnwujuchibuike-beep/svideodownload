/** The "Mature" label on a post (as X labels sensitive media): suggestive, violent or strong language — never explicit. */
import { View } from "react-native";

import { AppText, Icon } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

export function MatureChip() {
  const { theme } = useTheme();
  return (
    <View accessibilityLabel="Mature" style={{ flexDirection: "row", alignItems: "center", gap: 4, borderRadius: theme.radius.pill, backgroundColor: theme.colors.mediaScrim, paddingHorizontal: 8, paddingVertical: 3 }}>
      <Icon name="warning-outline" size={12} color={theme.colors.onMedia} />
      <AppText variant="label" style={{ color: theme.colors.onMedia }}>
        MATURE
      </AppText>
    </View>
  );
}
