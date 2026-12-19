/**
 * The comment bar at the foot of a full-screen video (the website's ViewerCommentBar): your face, "Add a comment…"
 * with the real count, which opens the comments sheet, and the gift button for someone else's post. Reels and the
 * Explore viewer share it, so it looks and works the same everywhere (owner 2026-12-19: "make the comment sheet
 * everywhere to be more premium").
 */
import { Image, Pressable, StyleSheet, View } from "react-native";

import { AppText, Icon } from "@/components/ui";
import { compactCount } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

/** The bar's height, above the home indicator. */
export const COMMENT_BAR = 56;

export function CommentBar({
  count,
  viewerAvatar,
  creatorName,
  onComments,
  onGift,
  bottomInset = 0,
}: {
  count: number | undefined;
  viewerAvatar: string | null;
  creatorName: string;
  onComments?: () => void;
  /** Leave out for your own post: nobody gifts themselves. */
  onGift?: () => void;
  bottomInset?: number;
}) {
  const { theme } = useTheme();
  return (
    <View
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 0,
        height: COMMENT_BAR + bottomInset,
        paddingBottom: bottomInset,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingHorizontal: 12,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: theme.colors.mediaGlassBorder,
        backgroundColor: theme.colors.mediaGlass,
      }}
    >
      {viewerAvatar ? (
        <Image source={{ uri: viewerAvatar }} style={{ width: 32, height: 32, borderRadius: 16 }} accessibilityIgnoresInvertColors />
      ) : (
        <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.onGradientSoft }}>
          <Icon name="person" size={16} color={theme.colors.onGradient} />
        </View>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={count !== undefined ? `Add a comment. ${count} comments` : "Add a comment"}
        disabled={!onComments}
        onPress={onComments}
        style={({ pressed }) => ({
          flex: 1,
          height: 38,
          borderRadius: 19,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: theme.colors.mediaGlassBorder,
          backgroundColor: theme.colors.onGradientFaint,
          flexDirection: "row",
          alignItems: "center",
          paddingHorizontal: 14,
          gap: 6,
          opacity: pressed ? 0.8 : 1,
        })}
      >
        <AppText numberOfLines={1} style={{ flex: 1, color: theme.colors.onMediaMuted }}>
          Add a comment…
        </AppText>
        {count ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Icon name="chatbubble-ellipses-outline" size={14} color={theme.colors.onMediaMuted} />
            <AppText variant="caption" style={{ color: theme.colors.onMediaMuted }}>
              {compactCount(count)}
            </AppText>
          </View>
        ) : null}
      </Pressable>
      {onGift ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Send ${creatorName} a gift`}
          onPress={onGift}
          style={({ pressed }) => ({
            width: 38,
            height: 38,
            borderRadius: 19,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: theme.colors.accent,
            transform: [{ scale: pressed ? 0.92 : 1 }],
          })}
        >
          <Icon name="gift-outline" size={18} color={theme.colors.onGradient} />
        </Pressable>
      ) : null}
    </View>
  );
}
