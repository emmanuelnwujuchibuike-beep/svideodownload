/**
 * The cover over a mature post for anyone who hasn't turned mature posts on (owner, 2026-12-19). The server sends no
 * picture, video or caption for a covered post (lib/social/mature.ts `coverItem`), so there is nothing under this to
 * reveal: it is a solid dark panel with an eye, and tapping it opens Settings → Mature content.
 *
 * `size`: "full" for a feed card, a reel or a post page (the eye, a title, a line and a button); "tile" for grids
 * (just the eye).
 */
import { useRouter } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";

import { AppText, Icon } from "@/components/ui";
import { MATURE_COVER, MATURE_SETTINGS_PATH } from "@/features/exclusive/exclusive-rules";
import { useTheme } from "@/theme/ThemeProvider";

export function MatureCover({ size = "full", style }: { size?: "full" | "tile"; style?: object }) {
  const { theme } = useTheme();
  const router = useRouter();
  const tile = size === "tile";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${MATURE_COVER.title}. ${MATURE_COVER.body}`}
      onPress={() => router.push(MATURE_SETTINGS_PATH)}
      style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.mediaInk, alignItems: "center", justifyContent: "center", padding: theme.spacing.lg }, style]}
    >
      <Icon name="eye-off-outline" size={tile ? 22 : 40} color={theme.colors.onGradient} />
      {tile ? null : (
        <View style={{ alignItems: "center", gap: theme.spacing.xs, marginTop: theme.spacing.md, maxWidth: 280 }}>
          <AppText variant="heading" style={{ color: theme.colors.onGradient, textAlign: "center" }}>
            {MATURE_COVER.title}
          </AppText>
          <AppText variant="caption" style={{ color: theme.colors.onGradientMuted, textAlign: "center" }}>
            {MATURE_COVER.body}
          </AppText>
          <View style={{ marginTop: theme.spacing.md, paddingHorizontal: theme.spacing.lg, height: 36, borderRadius: theme.radius.pill, backgroundColor: theme.colors.accent, alignItems: "center", justifyContent: "center" }}>
            <AppText variant="bodyStrong" style={{ color: theme.colors.onGradient }}>
              Open Settings
            </AppText>
          </View>
        </View>
      )}
    </Pressable>
  );
}
