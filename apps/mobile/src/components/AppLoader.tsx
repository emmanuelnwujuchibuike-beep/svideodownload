/**
 * The app loader: picks up exactly where the native splash leaves off (same F, same place, same ground — app.json's
 * expo-splash-screen), stays while the app reads the saved sign-in (so a signed-in member never sees a signed-out
 * flash), then the F gives a small pop and everything fades into the app. Rules in lib/app-loader-rules.ts.
 */
import { useEffect, useState } from "react";
import { Animated, Easing, StyleSheet, useColorScheme } from "react-native";

import { LOADER_BG, LOADER_FADE_MS, LOADER_MARK, LOADER_MAX_MS, LOADER_MIN_MS } from "@/lib/app-loader-rules";

const MARK = require("../../assets/splash-icon.png");

export function AppLoader({ ready }: { ready: boolean }) {
  const scheme = useColorScheme();
  const [shownAt] = useState(() => Date.now());
  const [fade] = useState(() => new Animated.Value(1));
  const [breathe] = useState(() => new Animated.Value(0));
  const [gone, setGone] = useState(false);
  const [timedOut, setTimedOut] = useState(false);

  // a gentle breath while it waits, so a slow start never looks frozen
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(breathe, { toValue: 1, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
        Animated.timing(breathe, { toValue: 0, duration: 900, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    const t = setTimeout(() => setTimedOut(true), LOADER_MAX_MS);
    return () => {
      loop.stop();
      clearTimeout(t);
    };
  }, [breathe]);

  const leave = ready || timedOut;
  useEffect(() => {
    if (!leave) return;
    const wait = Math.max(0, LOADER_MIN_MS - (Date.now() - shownAt));
    const t = setTimeout(() => {
      Animated.timing(fade, { toValue: 0, duration: LOADER_FADE_MS, easing: Easing.out(Easing.quad), useNativeDriver: true }).start(() => setGone(true));
    }, wait);
    return () => clearTimeout(t);
  }, [leave, fade, shownAt]);

  if (gone) return null;
  const scale = Animated.add(
    breathe.interpolate({ inputRange: [0, 1], outputRange: [1, 1.04] }),
    fade.interpolate({ inputRange: [0, 1], outputRange: [0.15, 0] }), // the pop as it leaves
  );
  return (
    <Animated.View
      pointerEvents={leave ? "none" : "auto"}
      accessible
      accessibilityLabel="Frenz is opening"
      style={[StyleSheet.absoluteFill, { zIndex: 1000, alignItems: "center", justifyContent: "center", backgroundColor: scheme === "dark" ? LOADER_BG.dark : LOADER_BG.light, opacity: fade }]}
    >
      <Animated.Image source={MARK} resizeMode="contain" style={{ width: LOADER_MARK, height: LOADER_MARK, transform: [{ scale }] }} />
    </Animated.View>
  );
}
