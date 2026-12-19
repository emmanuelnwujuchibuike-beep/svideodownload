import { textCover } from "@frenzsave/sdk";
import { LinearGradient } from "expo-linear-gradient";
import {
  Image,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from "react-native";

import { Icon } from "@/components/ui";
import { prefetchPost } from "@/features/feed/post-prefetch";
import { MatureCover } from "@/features/mature/MatureCover";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

/** What a grid tile needs — a profile tile or an Explore/search post. */
export interface GridTile {
  id: string;
  mediaKind: "video" | "audio" | "image" | "text";
  /** A write-up's words (profile tiles) — or the post title, which is the same words, from search and Explore. */
  text?: string;
  title?: string;
  thumbnailUrl: string | null;
  mediaUrl: string | null;
  albumCount?: number;
  /** The viewer hasn't turned mature posts on: nothing of it was sent — the eye cover, which leads to Settings. */
  covered?: true;
}

/** The post grid: 3 columns on Profile and Search, 2 on Explore (4:5 tiles, a play mark on videos, a stack mark on albums). */
export function PostGrid({
  tiles,
  onOpen,
  columns = 3,
}: {
  tiles: GridTile[];
  onOpen?(id: string): void;
  columns?: 2 | 3;
}) {
  const { theme } = useTheme();
  const { width } = useWindowDimensions();
  const size = Math.floor((width - 2 * (columns - 1)) / columns);
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 2 }}>
      {tiles.map((t) => {
        const uri =
          t.thumbnailUrl ?? (t.mediaKind === "image" ? t.mediaUrl : null);
        // a write-up has no picture: its words are the cover, like TikTok's text posts (owner 2026-12-19)
        const words = !uri && !t.covered && t.mediaKind === "text" ? textCover(t.text ?? t.title) : null;
        return (
          <Pressable
            key={t.id}
            accessibilityRole="button"
            accessibilityLabel={
              t.mediaKind === "video" ? "Open video" : words ? `Open post: ${words.text}` : "Open post"
            }
            disabled={!onOpen}
            // the post starts loading on finger-down, so a video opens playing (features/feed/post-prefetch.ts)
            onPressIn={onOpen ? () => prefetchPost(t.id, (id) => getApi().postItem(id)) : undefined}
            onPress={() => onOpen?.(t.id)}
            style={({ pressed }) => ({
              width: size,
              height: size * 1.25,
              backgroundColor: theme.colors.fill,
              opacity: pressed ? 0.85 : 1,
            })}
          >
            {uri ? (
              <Image
                source={{ uri }}
                style={StyleSheet.absoluteFill}
                resizeMode="cover"
                accessibilityIgnoresInvertColors
              />
            ) : words ? (
              <LinearGradient
                colors={theme.colors.gradientTileA}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center", padding: size * 0.09 }]}
              >
                <Text
                  numberOfLines={words.lines}
                  style={{
                    color: theme.colors.onGradient,
                    fontFamily: theme.typography.bodyStrong.fontFamily,
                    fontWeight: "700",
                    textAlign: "center",
                    fontSize: Math.round(size * (words.size === "lg" ? 0.13 : words.size === "md" ? 0.1 : 0.082)),
                    lineHeight: Math.round(size * (words.size === "lg" ? 0.16 : words.size === "md" ? 0.13 : 0.108)),
                  }}
                >
                  {words.text}
                </Text>
              </LinearGradient>
            ) : null}
            {t.covered ? (
              <MatureCover size="tile" />
            ) : t.mediaKind === "video" ? (
              <View style={{ position: "absolute", top: 6, right: 6 }}>
                <Icon name="play" size={16} color={theme.colors.onGradient} />
              </View>
            ) : (t.albumCount ?? 1) > 1 ? (
              <View style={{ position: "absolute", top: 6, right: 6 }}>
                <Icon name="copy" size={15} color={theme.colors.onGradient} />
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}
