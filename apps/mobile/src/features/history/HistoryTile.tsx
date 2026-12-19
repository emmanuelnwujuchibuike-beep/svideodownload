/**
 * A save as Explore's grid card (owner 2026-12-19: History "should be grid like the explore grid by default"): the
 * same tall shape, gap, fade and glass pills (features/explore/DiscoverParts.tsx), with the title and where it came
 * from over the fade, ⋯ top right, and a heart when it's a favourite.
 */
import { LinearGradient } from "expo-linear-gradient";
import { memo } from "react";
import { Image, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";

import { GlassSurface } from "@/components/Glass";
import { AppText, Icon } from "@/components/ui";
import { MediaPill, TALL_GAP, TALL_RATIO } from "@/features/explore/DiscoverParts";
import { relativeTime } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

import { playable, type HistoryRecord } from "./history-state";

const pressScale = ({ pressed }: { pressed: boolean }) => ({ transform: [{ scale: pressed ? 0.97 : 1 }], opacity: pressed ? 0.92 : 1 });

/** Two columns across the screen's padded width (the Screen's side padding on each side, Explore's gap between). */
export function tileWidth(screenWidth: number, sidePadding: number): number {
  return Math.floor((screenWidth - sidePadding * 2 - TALL_GAP) / 2);
}

export const HistoryTile = memo(function HistoryTile({ r, width, onPress, onMenu }: { r: HistoryRecord; width: number; onPress(r: HistoryRecord): void; onMenu?(r: HistoryRecord): void }) {
  const { theme } = useTheme();
  const canPlay = playable(r);
  const title = r.title || "Untitled";
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={canPlay ? `Play ${title}` : title} onPress={() => onPress(r)} style={pressScale}>
      <View style={{ width, height: Math.round(width * TALL_RATIO), borderRadius: 10, overflow: "hidden", backgroundColor: theme.colors.fill }}>
        {r.thumbnail ? (
          <Image source={{ uri: r.thumbnail }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors fadeDuration={180} />
        ) : (
          <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
            <Icon name={r.kind === "audio" ? "musical-notes" : r.kind === "image" ? "image" : "film"} size={30} color={theme.colors.accentInk} />
          </View>
        )}
        <LinearGradient colors={[theme.colors.transparent, theme.colors.mediaScrim]} locations={[0.5, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
        {canPlay && r.kind !== "image" && r.thumbnail ? (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
            <GlassSurface dark style={{ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" }}>
              <Icon name={r.kind === "audio" ? "musical-notes" : "play"} size={18} color={theme.colors.onMedia} />
            </GlassSurface>
          </View>
        ) : null}
        <View pointerEvents="none" style={{ position: "absolute", top: 8, left: 8, flexDirection: "row", gap: 4 }}>
          {r.status === "failed" ? <MediaPill icon="alert-circle" label="Didn't save" tint={theme.colors.danger} /> : r.platformName ? <MediaPill label={r.platformName} /> : null}
        </View>
        {onMenu ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`${title}, more options`} hitSlop={8} onPress={() => onMenu(r)} style={{ position: "absolute", top: 6, right: 6 }}>
            <GlassSurface dark interactive style={{ width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" }}>
              <Icon name="ellipsis-horizontal" size={16} color={theme.colors.onMedia} />
            </GlassSurface>
          </Pressable>
        ) : null}
        <View pointerEvents="none" style={{ position: "absolute", left: 10, right: 10, bottom: 10, gap: 2 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <AppText numberOfLines={2} style={{ flex: 1, color: theme.colors.onMedia, fontFamily: theme.typography.bodyStrong.fontFamily, fontSize: 14, lineHeight: 18 }}>
              {title}
            </AppText>
            {r.favorite ? <Icon name="heart" size={14} color={theme.colors.gradient[2]} /> : null}
          </View>
          <AppText variant="caption" numberOfLines={1} style={{ color: theme.colors.onMediaMuted }}>
            {[r.label, relativeTime(r.savedAt)].filter(Boolean).join(" · ")}
          </AppText>
        </View>
      </View>
    </Pressable>
  );
});

/** Saves in Explore's two-column grid. */
export function HistoryGrid({ items, onPress, onMenu }: { items: readonly HistoryRecord[]; onPress(r: HistoryRecord): void; onMenu?(r: HistoryRecord): void }) {
  const { theme } = useTheme();
  const { width } = useWindowDimensions();
  const w = tileWidth(width, theme.spacing.lg);
  const rows: HistoryRecord[][] = [];
  for (let i = 0; i < items.length; i += 2) rows.push(items.slice(i, i + 2));
  return (
    <View style={{ gap: TALL_GAP }}>
      {rows.map((row) => (
        <View key={row[0]!.id} style={{ flexDirection: "row", gap: TALL_GAP }}>
          {row.map((r) => (
            <HistoryTile key={r.id} r={r} width={w} onPress={onPress} onMenu={onMenu} />
          ))}
        </View>
      ))}
    </View>
  );
}
