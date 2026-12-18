/**
 * Swipe a message to the right to reply to it, as in other chat apps: the bubble follows your finger, a reply
 * arrow fades in, and letting go past the mark quotes it in the composer. Vertical scrolling stays with the list.
 */
import { useEffect, useState } from "react";
import { Animated, PanResponder, View } from "react-native";

import { Icon } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

import { SWIPE_FIRE, swipeClaims, swipeOffset } from "./message-actions";

export function SwipeReply({ enabled, onReply, children }: { enabled: boolean; onReply(): void; children: React.ReactNode }) {
  const { theme } = useTheme();
  const [x] = useState(() => new Animated.Value(0));
  // each swipe past the mark counts up; the effect hands it to onReply (the gesture never holds a stale callback)
  const [swipes, setSwipes] = useState(0);
  useEffect(() => {
    if (swipes) onReply();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per swipe, with the latest onReply
  }, [swipes]);
  const [pan] = useState(() => {
    const settle = () => Animated.spring(x, { toValue: 0, useNativeDriver: true, bounciness: 6 }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => swipeClaims(g.dx, g.dy),
      onPanResponderMove: (_, g) => x.setValue(swipeOffset(g.dx)),
      onPanResponderRelease: (_, g) => {
        if (g.dx >= SWIPE_FIRE) setSwipes((n) => n + 1);
        settle();
      },
      onPanResponderTerminate: settle,
      onPanResponderTerminationRequest: () => false,
    });
  });
  if (!enabled) return <>{children}</>;
  const arrow = x.interpolate({ inputRange: [0, SWIPE_FIRE], outputRange: [0, 1], extrapolate: "clamp" });
  return (
    <View>
      <Animated.View pointerEvents="none" style={{ position: "absolute", left: 4, top: 0, bottom: 0, justifyContent: "center", opacity: arrow, transform: [{ scale: arrow }] }}>
        <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: theme.colors.surface, alignItems: "center", justifyContent: "center" }}>
          <Icon name="arrow-undo" size={16} color={theme.colors.accentInk} />
        </View>
      </Animated.View>
      <Animated.View {...pan.panHandlers} style={{ transform: [{ translateX: x }] }}>
        {children}
      </Animated.View>
    </View>
  );
}
