import { useEffect, useRef, useState } from "react";
import { Animated, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";

import { Icon } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

import { DOUBLE_TAP_MS, tapKind } from "./media-tap";

/**
 * The tap layer over a post's media: a double tap calls `onDouble` and bursts a heart where the media is; a
 * single tap calls `onSingle` once it's clear no second tap is coming. Inner buttons (the sound button) still
 * take their own taps, and a swipe through an album is not a tap. With no children and a fill `style` it is a
 * layer over a full-screen video (Reels, Explore's watch page).
 */
export function MediaTap({ onSingle, onDouble, label, style, children }: { onSingle?: () => void; onDouble: () => void; label: string; style?: StyleProp<ViewStyle>; children?: React.ReactNode }) {
  const { theme } = useTheme();
  const last = useRef<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [scale] = useState(() => new Animated.Value(0));
  const [opacity] = useState(() => new Animated.Value(0));
  const [burst, setBurst] = useState(0);

  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  useEffect(() => {
    if (!burst) return;
    scale.setValue(0.3);
    opacity.setValue(1);
    Animated.sequence([
      Animated.spring(scale, { toValue: 1, friction: 4, tension: 160, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0, duration: 260, delay: 220, useNativeDriver: true }),
    ]).start();
  }, [burst, scale, opacity]);

  const onPress = () => {
    const now = Date.now();
    if (tapKind(last.current, now) === "double") {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      last.current = null;
      setBurst((n) => n + 1);
      onDouble();
      return;
    }
    last.current = now;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      last.current = null;
      onSingle?.();
    }, DOUBLE_TAP_MS);
  };

  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityHint="Double-tap quickly to like" onPress={onPress} style={style}>
      {children}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
        <Animated.View style={{ opacity, transform: [{ scale }] }}>
          <Icon name="heart" size={96} color={theme.colors.gradient[2]} />
        </Animated.View>
      </View>
    </Pressable>
  );
}
