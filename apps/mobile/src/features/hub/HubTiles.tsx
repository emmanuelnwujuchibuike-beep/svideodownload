/**
 * Your profile hub on your own profile: the website's Insights, Your story and Only-you lists, folded into ONE dropdown
 * under the Wallet and Exclusive cards (owner 2026-12-19: "All these should be in a drop down menu, I only asked for
 * the wallet and exclusive to be grid"). Closed, it is a single row; open, the three groups list their items, each
 * opening app/hub/[key].tsx. The Reputation row names your rank when the profile already knows it.
 */
import type { ProfileReputation } from "@frenzsave/sdk";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { LayoutAnimation, Pressable, StyleSheet, View } from "react-native";

import { GlassSurface } from "@/components/Glass";
import { AppText, Icon, IconChip } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

import { HUB_GROUPS, hubItem } from "./hub-meta";

export const HUB_MENU = { title: "Your profile hub", line: "Reputation, insights, your story and private notes" } as const;

export function HubTiles({ reputation }: { reputation?: ProfileReputation | null }) {
  const router = useRouter();
  const { theme } = useTheme();
  const [open, setOpen] = useState(false);
  const toggle = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpen((o) => !o);
  };
  return (
    <View style={{ paddingHorizontal: 20 }}>
      <GlassSurface style={{ borderRadius: theme.radius.lg, overflow: "hidden" }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={HUB_MENU.title}
          accessibilityHint={open ? "Hides the list" : "Shows reputation, achievements, profile health and more"}
          accessibilityState={{ expanded: open }}
          onPress={toggle}
          style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, padding: 14, opacity: pressed ? 0.7 : 1 })}
        >
          <IconChip name="sparkles-outline" size={36} />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="bodyStrong">{HUB_MENU.title}</AppText>
            <AppText variant="caption" tone="secondary" numberOfLines={1}>
              {reputation ? `${reputation.rank.name} · ${reputation.score.toLocaleString("en-US")} pts` : HUB_MENU.line}
            </AppText>
          </View>
          <Icon name={open ? "chevron-up" : "chevron-down"} size={18} color={theme.colors.textSecondary} />
        </Pressable>

        {open
          ? HUB_GROUPS.map((g) => (
              <View key={g.title} style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border, paddingVertical: 6 }}>
                <View style={{ paddingHorizontal: 14, paddingTop: 8, paddingBottom: 2 }}>
                  <AppText variant="caption" style={{ fontFamily: theme.typography.bodyStrong.fontFamily, color: theme.colors.accentInk }}>
                    {g.title}
                  </AppText>
                  <AppText variant="caption" tone="secondary">
                    {g.sub}
                  </AppText>
                </View>
                {g.keys.map((k) => {
                  const item = hubItem(k)!;
                  const blurb = k === "reputation" && reputation ? `${reputation.rank.name} · ${reputation.score.toLocaleString("en-US")} pts` : item.blurb;
                  return (
                    <Pressable
                      key={k}
                      accessibilityRole="button"
                      accessibilityLabel={`${item.title}: ${blurb}`}
                      onPress={() => router.push(`/hub/${k}` as Href)}
                      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 10, backgroundColor: pressed ? theme.colors.fill : theme.colors.transparent })}
                    >
                      <IconChip name={item.icon} size={32} />
                      <View style={{ flex: 1 }}>
                        <AppText variant="bodyStrong" numberOfLines={1}>
                          {item.title}
                        </AppText>
                        <AppText variant="caption" tone="secondary" numberOfLines={1}>
                          {blurb}
                        </AppText>
                      </View>
                      <Icon name="chevron-forward" size={16} color={theme.colors.textSecondary} />
                    </Pressable>
                  );
                })}
              </View>
            ))
          : null}
      </GlassSurface>
    </View>
  );
}
