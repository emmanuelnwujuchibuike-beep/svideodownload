/**
 * A creator's Exclusive gallery on their profile (GET /api/sub/posts): three columns of 4:5 tiles. For a viewer
 * without access each tile is the post's own heavily blurred 20 px preview with a lock — the only picture of it they
 * ever receive. Subscribers and the creator get the real thumbnail and open the post (app/exclusive-post.tsx, which
 * checks access again on the server).
 */
import type { SubGalleryCard } from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { Image, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";

import { AppText, Icon } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

import { blurRadiusFor } from "./exclusive-rules";

export function ExclusiveGallery({ posts, access, onLocked, onReport }: { posts: SubGalleryCard[]; access: boolean; onLocked(): void; /** A long press reports the post (someone else's gallery only). */ onReport?(postId: string): void }) {
  const { theme } = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  const size = Math.floor((width - 4) / 3);
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 2 }}>
      {posts.map((p) => {
        const open = access && !p.removed && !p.ageLocked && !p.matureOff;
        const uri = open ? (p.thumbUrl ?? p.coverUrl) : (p.blurUrl ?? null);
        return (
          <Pressable
            key={p.id}
            accessibilityRole="button"
            accessibilityLabel={open ? "Open exclusive post" : "Locked exclusive post"}
            onPress={() => (open ? router.push({ pathname: "/exclusive-post", params: { id: p.id } }) : onLocked())}
            onLongPress={onReport && !p.removed ? () => onReport(p.id) : undefined}
            style={({ pressed }) => ({ width: size, height: size * 1.25, backgroundColor: theme.colors.mediaInk, opacity: pressed ? 0.85 : 1, overflow: "hidden" })}
          >
            {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={open ? 0 : blurRadiusFor(p.blurLevel)} accessibilityIgnoresInvertColors /> : null}
            {open ? null : (
              <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
                <Icon name="lock-closed" size={22} color={theme.colors.onGradient} />
              </View>
            )}
            <View style={{ position: "absolute", top: 6, right: 6, flexDirection: "row", gap: 4, alignItems: "center" }}>
              {p.items > 1 ? <Icon name="copy" size={14} color={theme.colors.onGradient} /> : null}
              {p.hasVideo ? <Icon name="play" size={14} color={theme.colors.onGradient} /> : null}
            </View>
            {p.mature ? (
              <View style={{ position: "absolute", left: 6, bottom: 6, borderRadius: theme.radius.pill, backgroundColor: theme.colors.mediaScrim, paddingHorizontal: 6, paddingVertical: 2 }}>
                <AppText variant="caption" style={{ color: theme.colors.onGradient, fontSize: 11, fontWeight: "700" }}>
                  Mature
                </AppText>
              </View>
            ) : null}
            {p.removed ? (
              <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.mediaScrim }]}>
                <AppText variant="caption" style={{ color: theme.colors.onGradient }}>
                  Taken down
                </AppText>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}
