import { View } from "react-native";

import { AppText, Badge, Card, IconChip, Screen, ScreenHeader, type IconName } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

const KINDS: { icon: IconName; title: string; body: string }[] = [
  { icon: "image", title: "Post", body: "Photos and videos to your feed" },
  { icon: "film", title: "Reel", body: "Short, full-screen videos" },
  { icon: "aperture", title: "Story", body: "Moments that last 24 hours" },
  { icon: "musical-notes", title: "Sound", body: "Share audio others can use" },
];

export default function CreateScreen() {
  const { theme } = useTheme();
  return (
    <Screen band>
      <ScreenHeader title="Create" subtitle="What do you want to share today?" />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.md }}>
        {KINDS.map((k) => (
          <Card key={k.title} style={{ width: "47.5%", gap: theme.spacing.md, minHeight: 150 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start" }}>
              <IconChip name={k.icon} size={44} />
              <Badge label="Soon" tone="neutral" />
            </View>
            <View style={{ gap: 2 }}>
              <AppText variant="heading">{k.title}</AppText>
              <AppText variant="caption" tone="secondary">
                {k.body}
              </AppText>
            </View>
          </Card>
        ))}
      </View>
      <AppText variant="caption" tone="secondary" style={{ textAlign: "center" }}>
        Posting from the app is coming soon. For now, post on frenzsave.com.
      </AppText>
    </Screen>
  );
}
