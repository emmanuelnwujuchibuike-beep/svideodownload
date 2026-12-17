/**
 * Tools — a small sheet opened from the Profile page's Tools button: one compact row
 * per tool. More tools can be added to TOOLS without touching any screen.
 */
import { useRouter, type Href } from "expo-router";
import { Pressable, View } from "react-native";

import { AppText, Icon, IconChip, type IconName } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

export const TOOLS: {
  title: string;
  detail: string;
  icon: IconName;
  href: Href;
}[] = [
  {
    title: "Wallpapers",
    detail: "HD for your screen",
    icon: "images",
    href: "/wallpapers",
  },
  {
    title: "Scan & Rewatch",
    detail: "Your moments, kept close",
    icon: "scan",
    href: "/scan-rewatch",
  },
  {
    title: "History",
    detail: "Everything you've saved",
    icon: "time",
    href: "/history",
  },
];

export default function ToolsSheet() {
  const router = useRouter();
  const { theme } = useTheme();
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: theme.colors.background,
        paddingHorizontal: theme.spacing.lg,
        paddingTop: theme.spacing.xl,
        gap: theme.spacing.sm,
      }}
    >
      <AppText variant="title" style={{ marginBottom: theme.spacing.xs }}>
        Tools
      </AppText>
      {TOOLS.map((t) => (
        <Pressable
          key={t.title}
          accessibilityRole="button"
          accessibilityLabel={t.title}
          onPress={() => {
            router.back();
            router.push(t.href);
          }}
          style={({ pressed }) => ({
            flexDirection: "row",
            alignItems: "center",
            gap: theme.spacing.md,
            paddingVertical: 10,
            opacity: pressed ? 0.6 : 1,
          })}
        >
          <IconChip name={t.icon} size={40} />
          <View style={{ flex: 1 }}>
            <AppText variant="bodyStrong">{t.title}</AppText>
            <AppText variant="caption" tone="secondary">
              {t.detail}
            </AppText>
          </View>
          <Icon
            name="chevron-forward"
            size={18}
            color={theme.colors.textSecondary}
          />
        </Pressable>
      ))}
    </View>
  );
}
