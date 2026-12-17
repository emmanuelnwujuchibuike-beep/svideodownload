import { useRouter } from "expo-router";
import { View } from "react-native";

import { ListRow, PlaceholderState, Screen, ScreenHeader } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

export default function HomeScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  return (
    <Screen>
      <ScreenHeader title="Frenz" />
      <View>
        <ListRow icon="scan-outline" title="Scan & Rewatch" detail="Your saved moments in one place" onPress={() => router.push("/scan-rewatch")} />
        <ListRow icon="image-outline" title="Wallpapers" onPress={() => router.push("/wallpapers")} last />
      </View>
      <View style={{ height: theme.spacing.sm }} />
      <PlaceholderState
        icon="newspaper-outline"
        title="Your feed"
        body="Posts from the people you follow will appear here. The feed connects to the existing /api/v1/app/feed route in the next phase."
      />
    </Screen>
  );
}
