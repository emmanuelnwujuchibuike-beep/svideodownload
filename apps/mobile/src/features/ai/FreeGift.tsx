/**
 * The animated gift on a Frenz AI tool when — and only when — the server says this member has a free creation now
 * (free-gift.ts). Tap it for what's free; tap again to hide. The gift wiggles every few seconds (still for Reduce Motion).
 */
import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Pressable, View } from "react-native";

import { AppText, Icon } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

import { freeGiftText, type FreeGiftKind } from "./free-gift";

export function FreeGift({ kind, remaining }: { kind: FreeGiftKind; remaining?: number | null }) {
  const { theme } = useTheme();
  const [open, setOpen] = useState(false);
  const [wiggle] = useState(() => new Animated.Value(0));
  const text = freeGiftText(kind, { remaining });

  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    let live = true;
    const start = (reduce: boolean) => {
      if (!live || reduce) return;
      const step = (to: number, ms: number) => Animated.timing(wiggle, { toValue: to, duration: ms, easing: Easing.inOut(Easing.quad), useNativeDriver: true });
      loop = Animated.loop(Animated.sequence([step(1, 120), step(-1, 160), step(1, 160), step(-1, 160), step(0, 120), Animated.delay(2400)]));
      loop.start();
    };
    AccessibilityInfo.isReduceMotionEnabled().then(start, () => start(false));
    return () => {
      live = false;
      loop?.stop();
    };
  }, [wiggle]);

  const rotate = wiggle.interpolate({ inputRange: [-1, 1], outputRange: ["-14deg", "14deg"] });
  const scale = wiggle.interpolate({ inputRange: [-1, 0, 1], outputRange: [1.08, 1, 1.08] });

  return (
    <View style={{ gap: theme.spacing.sm }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${text.title}. ${open ? "Hide" : "Show"} details`}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((o) => !o)}
        style={({ pressed }) => ({
          alignSelf: "flex-start",
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: 14,
          paddingVertical: 8,
          borderRadius: theme.radius.pill,
          backgroundColor: theme.colors.accentSoft,
          transform: [{ scale: pressed ? 0.96 : 1 }],
        })}
      >
        <Animated.View style={{ transform: [{ rotate }, { scale }] }}>
          <Icon name="gift" size={20} color={theme.colors.accentInk} />
        </Animated.View>
        <AppText variant="bodyStrong" style={{ color: theme.colors.accentInk }}>
          Free
        </AppText>
      </Pressable>
      {open ? (
        <View style={{ gap: 4, padding: theme.spacing.md, borderRadius: theme.radius.md, backgroundColor: theme.colors.accentSoft }}>
          <AppText variant="bodyStrong">{text.title}</AppText>
          <AppText variant="caption" tone="secondary">
            {text.body}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}
