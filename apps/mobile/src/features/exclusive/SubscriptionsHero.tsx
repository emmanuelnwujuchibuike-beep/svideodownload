/**
 * "Your subscriptions" — the Exclusive page's hero (website features/sub/exclusive-feed.tsx SubscriptionsRow): a two-way
 * switch, For You (the exclusive creators the feed suggests) and Following (the creators I subscribe to, with how many),
 * and a sideways row of tall creator cards — the profile's own cover (a brand gradient when they set none), the avatar in
 * the gradient ring, the name and two REAL figures (likes and followers; a figure that couldn't be read is left off,
 * never guessed). The row ends on Discover, which scrolls to the first locked post.
 */
import type { ExclusiveCreator } from "@frenzsave/sdk";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, Image, Pressable, StyleSheet, View } from "react-native";

import { AppText, Avatar, Icon } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

import { compactFigure } from "./exclusive-rules";

const CARD_W = 172;
const CARD_H = 252;

function HeroCard({ c, fresh }: { c: ExclusiveCreator; fresh: number }) {
  const { theme } = useTheme();
  const router = useRouter();
  const figures = [typeof c.likes === "number" ? `${compactFigure(c.likes)} likes` : null, typeof c.followers === "number" ? `${compactFigure(c.followers)} followers` : null].filter(Boolean) as string[];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${c.name}${fresh ? `, ${fresh} new` : ""}${figures.length ? `, ${figures.join(", ")}` : ""}`}
      onPress={() => router.push({ pathname: "/u/[handle]", params: { handle: c.handle } })}
      style={({ pressed }) => ({ width: CARD_W, height: CARD_H, borderRadius: 24, overflow: "hidden", transform: [{ scale: pressed ? 0.98 : 1 }] })}
    >
      {c.coverUrl ? <Image source={{ uri: c.coverUrl }} resizeMode="cover" style={StyleSheet.absoluteFill} /> : <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.mediaInk }]} />}
      <LinearGradient colors={[theme.colors.transparent, theme.colors.mediaScrim]} locations={[0.35, 1]} style={StyleSheet.absoluteFill} />
      {fresh ? (
        <View style={{ position: "absolute", top: 10, left: 10, borderRadius: theme.radius.pill, borderWidth: 1, borderColor: theme.colors.mediaGlassBorder, backgroundColor: theme.colors.mediaScrimSoft, paddingHorizontal: 9, paddingVertical: 3 }}>
          <AppText variant="label" style={{ color: theme.colors.onMedia }}>
            {fresh > 9 ? "9+" : fresh} NEW
          </AppText>
        </View>
      ) : null}
      <View style={{ position: "absolute", left: 14, right: 14, bottom: 14, gap: 6 }}>
        <View style={{ alignSelf: "flex-start", borderRadius: 30, padding: 2, backgroundColor: theme.colors.accent }}>
          <Avatar uri={c.avatarUrl} size={48} label={c.name} />
        </View>
        <AppText variant="heading" numberOfLines={1} style={{ color: theme.colors.onMedia }}>
          {c.name}
        </AppText>
        <AppText variant="caption" numberOfLines={1} style={{ color: theme.colors.onMediaMuted, marginTop: -4 }}>
          @{c.handle}
        </AppText>
        {figures.length ? (
          <AppText variant="caption" numberOfLines={1} style={{ color: theme.colors.onMedia }}>
            {figures.join(" · ")}
          </AppText>
        ) : null}
      </View>
    </Pressable>
  );
}

export function SubscriptionsHero({ following, forYou, fresh, onDiscover }: { following: ExclusiveCreator[]; forYou: ExclusiveCreator[]; fresh: Map<string, number>; onDiscover: (() => void) | null }) {
  const { theme } = useTheme();
  const [tab, setTab] = useState<"for_you" | "following" | null>(null);
  // For You first (owner, 2026-11-01) — Following when there is nothing to suggest
  const shown = tab ?? (forYou.length || !following.length ? "for_you" : "following");
  if (!following.length && !forYou.length) return null;
  const cards = shown === "following" ? following : forYou;
  return (
    <View style={{ gap: theme.spacing.md, paddingTop: theme.spacing.sm }}>
      <AppText variant="largeTitle" style={{ paddingHorizontal: theme.spacing.lg }}>
        Your subscriptions
      </AppText>
      <View accessibilityRole="tablist" style={{ marginHorizontal: theme.spacing.lg, flexDirection: "row", height: 48, padding: 4, gap: 4, borderRadius: 16, backgroundColor: theme.colors.fill }}>
        {(
          [
            ["for_you", "For You", 0],
            ["following", "Following", following.length],
          ] as const
        ).map(([key, label, count]) => {
          const on = shown === key;
          return (
            <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setTab(key)} style={{ flex: 1, borderRadius: 12, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: on ? theme.colors.surface : theme.colors.transparent }}>
              <AppText variant={on ? "bodyStrong" : "callout"} tone={on ? "primary" : "secondary"}>
                {label}
              </AppText>
              {key === "following" && count > 0 ? (
                <View style={{ minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.accentSoft }}>
                  <AppText variant="label" style={{ color: theme.colors.accentInk }}>
                    {count}
                  </AppText>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </View>
      <FlatList
        horizontal
        data={cards}
        keyExtractor={(c) => c.id}
        renderItem={({ item }) => <HeroCard c={item} fresh={shown === "following" ? (fresh.get(item.id) ?? 0) : 0} />}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 10, paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.lg }}
        ListEmptyComponent={
          <View style={{ width: CARD_W, height: CARD_H, borderRadius: 24, borderWidth: 1, borderStyle: "dashed", borderColor: theme.colors.border, alignItems: "center", justifyContent: "center", padding: 20 }}>
            <AppText variant="caption" tone="secondary" style={{ textAlign: "center" }}>
              {shown === "following" ? "Subscribe to a creator to see them here." : "No suggestions right now."}
            </AppText>
          </View>
        }
        ListFooterComponent={
          onDiscover ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Discover more exclusive creators" onPress={onDiscover} style={{ width: 120, height: CARD_H, borderRadius: 24, overflow: "hidden", marginLeft: cards.length ? 0 : 10 }}>
              <View style={{ flex: 1, padding: 16, justifyContent: "space-between", backgroundColor: theme.colors.accent }}>
                <View style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: theme.colors.mediaGlassBorder, backgroundColor: theme.colors.mediaGlass }}>
                  <Icon name="compass-outline" size={22} color={theme.colors.onMedia} />
                </View>
                <View style={{ gap: 3 }}>
                  <AppText variant="heading" style={{ color: theme.colors.onMedia }}>
                    Discover
                  </AppText>
                  <AppText variant="caption" style={{ color: theme.colors.onGradientMuted }}>
                    More exclusive creators
                  </AppText>
                </View>
              </View>
            </Pressable>
          ) : undefined
        }
      />
    </View>
  );
}
