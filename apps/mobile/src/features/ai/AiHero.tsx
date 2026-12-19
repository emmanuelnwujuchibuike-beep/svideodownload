/**
 * The Frenz AI hero on Create (owner 2026-12-19: "no design description showing the AI like on the website AI hero"):
 * the website's words (features/ai/frenz-ai-welcome.tsx) — "Create. Transform. Perfect.", its line, and the three trust
 * chips. Drawn, not a video, so Create opens as fast as before.
 */
import { View } from "react-native";

import { AppText, Icon, type IconName } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

export const AI_HERO = {
  headline: ["Create. Transform.", "Perfect."] as const,
  line: "Professional AI tools for video, voice and audio creation.",
  chips: [
    { icon: "flash-outline", label: "Fast" },
    { icon: "shield-checkmark-outline", label: "Secure" },
    { icon: "checkmark-done-outline", label: "Natural results" },
  ] as const satisfies readonly { icon: IconName; label: string }[],
};

export function AiHero() {
  const { theme } = useTheme();
  const c = theme.colors;
  return (
    <View accessibilityRole="header" style={{ marginTop: 26, paddingHorizontal: 4, gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "flex-start", paddingVertical: 5, paddingLeft: 6, paddingRight: 12, borderRadius: theme.radius.pill, backgroundColor: c.aiPanel }}>
        <View style={{ width: 24, height: 24, borderRadius: 8, alignItems: "center", justifyContent: "center", backgroundColor: c.onGradient }}>
          <Icon name="sparkles" size={14} color={c.aiInk} />
        </View>
        <AppText variant="bodyStrong" style={{ color: c.onGradient, fontSize: 14 }}>
          Frenz AI
        </AppText>
      </View>
      <AppText style={{ fontFamily: theme.typography.largeTitle.fontFamily, fontSize: 28, lineHeight: 31, letterSpacing: -0.8 }}>
        {AI_HERO.headline[0]} <AppText style={{ fontFamily: theme.typography.largeTitle.fontFamily, fontSize: 28, lineHeight: 31, letterSpacing: -0.8, color: c.accentInk }}>{AI_HERO.headline[1]}</AppText>
      </AppText>
      <AppText tone="secondary">{AI_HERO.line}</AppText>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {AI_HERO.chips.map((chip) => (
          <View key={chip.label} style={{ flexDirection: "row", alignItems: "center", gap: 5, height: 32, paddingHorizontal: 12, borderRadius: theme.radius.pill, backgroundColor: c.fill }}>
            <Icon name={chip.icon} size={15} color={c.accentInk} />
            <AppText variant="caption" style={{ fontFamily: theme.typography.bodyStrong.fontFamily, fontSize: 13 }}>
              {chip.label}
            </AppText>
          </View>
        ))}
      </View>
    </View>
  );
}
