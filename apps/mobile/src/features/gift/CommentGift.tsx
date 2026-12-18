/**
 * A sticker gift in a post's comments (owner 2026-12-18: "Gifts in comments should animate too"), after the website's
 * features/gift/comment-gift-card.tsx: the bare sticker at comment-sticker size, turning like every other sticker
 * (Sticker.tsx), with the one badge only a gift has: Gift, the count, the Gift Coins it was worth. Everything comes from
 * the gift's own record (the server resolves `gf:<gift id>`), never from anything typed. A tap gives it a little bounce.
 */
import { coinText, type CommentGiftCard } from "@frenzsave/sdk";
import { useState } from "react";
import { Animated, Pressable, View } from "react-native";

import { AppText, Icon } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

import { Sticker } from "./Sticker";

export function CommentGift({ gift }: { gift: CommentGiftCard }) {
  const { theme } = useTheme();
  const [bounce] = useState(() => new Animated.Value(1));
  const count = Math.max(1, Math.trunc(gift.quantity || 1));
  const worth = coinText(gift.priceFgc * count);
  const pop = () =>
    Animated.sequence([
      Animated.timing(bounce, { toValue: 1.15, duration: 200, useNativeDriver: true }),
      Animated.spring(bounce, { toValue: 1, useNativeDriver: true }),
    ]).start();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Gift to ${gift.recipientName}: ${gift.name}${count > 1 ? `, ${count} times` : ""}, ${worth} Gift Coins`}
      onPress={pop}
      style={{ alignSelf: "flex-start", paddingBottom: 10, marginTop: 4 }}
    >
      <Animated.View style={{ transform: [{ scale: bounce }] }}>
        <Sticker url={gift.imageUrl ?? gift.animationUrl} size={96} />
      </Animated.View>
      {/* the badge only a gift has */}
      <View
        style={{
          position: "absolute",
          bottom: 0,
          alignSelf: "center",
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          paddingVertical: 2,
          paddingLeft: 6,
          paddingRight: 8,
          borderRadius: theme.radius.pill,
          borderWidth: 2,
          borderColor: theme.colors.surface,
          backgroundColor: theme.colors.brand,
        }}
      >
        <Icon name="gift" size={11} color={theme.colors.onGradient} />
        <AppText variant="caption" style={{ color: theme.colors.onGradient, fontSize: 10.5, fontWeight: "800" }}>
          Gift{count > 1 ? ` ×${count}` : ""}
          <AppText variant="caption" style={{ color: theme.colors.onGradient, fontSize: 10.5, fontWeight: "600", opacity: 0.85 }}>
            {` · ${worth}`}
          </AppText>
        </AppText>
      </View>
    </Pressable>
  );
}
