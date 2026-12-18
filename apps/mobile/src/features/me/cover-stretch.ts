/**
 * Pulled down past the top (iOS bounce), the profile cover grows to fill the gap and stays pinned to the top of the
 * screen, like Twitter's and Instagram's profiles (owner 2026-12-18: "Profile page is dragging down with the cover
 * picture"). Pulled down by d, the page's content moves down by d; scaling the cover by (H + d) / H about its centre
 * and shifting it up by d / 2 puts its top edge back at the screen's top and its bottom edge exactly where the content
 * now starts, so nothing overlaps and no gap shows. Scrolling up is untouched. Runs on the native driver.
 */
import type { Animated } from "react-native";

export function stretchAt(pull: number, height: number): { translateY: number; scale: number } {
  const d = Math.max(0, pull);
  return { translateY: -d / 2, scale: (height + d) / height };
}

export function coverStretch(scrollY: Animated.Value, height: number) {
  return [
    { translateY: scrollY.interpolate({ inputRange: [-height, 0], outputRange: [-height / 2, 0], extrapolateRight: "clamp" }) },
    { scale: scrollY.interpolate({ inputRange: [-height, 0], outputRange: [2, 1], extrapolateRight: "clamp" }) },
  ];
}
