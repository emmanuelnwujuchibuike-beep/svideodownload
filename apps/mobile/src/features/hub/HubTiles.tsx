/**
 * Your profile hub on your own profile: the website's Insights, Your story and Only-you lists as scrolling tiles,
 * each opening app/hub/[key].tsx. The Reputation tile names your rank when the profile already knows it.
 */
import type { ProfileReputation } from "@frenzsave/sdk";
import { useRouter, type Href } from "expo-router";
import { Pressable, ScrollView, View } from "react-native";

import { GlassSurface } from "@/components/Glass";
import { AppText, IconChip } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

import { HUB_GROUPS, hubItem } from "./hub-meta";

export function HubTiles({ reputation }: { reputation?: ProfileReputation | null }) {
  const router = useRouter();
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.spacing.lg }}>
      {HUB_GROUPS.map((g) => (
        <View key={g.title} style={{ gap: theme.spacing.sm }}>
          <View style={{ paddingHorizontal: 20 }}>
            <AppText variant="heading">{g.title}</AppText>
            <AppText variant="caption" tone="secondary">
              {g.sub}
            </AppText>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: 20 }}>
            {g.keys.map((k) => {
              const item = hubItem(k)!;
              const blurb = k === "reputation" && reputation ? `${reputation.rank.name} · ${reputation.score.toLocaleString("en-US")} pts` : item.blurb;
              return (
                <Pressable key={k} accessibilityRole="button" accessibilityLabel={`${item.title}: ${blurb}`} onPress={() => router.push(`/hub/${k}` as Href)} style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.96 : 1 }] })}>
                  <GlassSurface interactive style={{ width: 138, minHeight: 116, padding: 14, gap: 8, borderRadius: theme.radius.lg }}>
                    <IconChip name={item.icon} size={36} />
                    <AppText variant="bodyStrong" numberOfLines={1}>
                      {item.title}
                    </AppText>
                    <AppText variant="caption" tone="secondary" numberOfLines={2}>
                      {blurb}
                    </AppText>
                  </GlassSurface>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ))}
    </View>
  );
}
