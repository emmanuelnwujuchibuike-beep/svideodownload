import {
  Image,
  Pressable,
  StyleSheet,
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
  mediaKind: "video" | "audio" | "image";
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
        return (
          <Pressable
            key={t.id}
            accessibilityRole="button"
            accessibilityLabel={
              t.mediaKind === "video" ? "Open video" : "Open post"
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
