/**
 * The app loader (owner 2026-12-18: "set up app loader", then "more premium and more professional"). It picks up
 * exactly where the native splash leaves off (same F, same size, same ground — app.json's expo-splash-screen), so
 * the hand-over never jumps. While it waits, a soft light sweeps across the F (clipped to the F itself, never the
 * page); on a slow start a slim violet line appears under it, and the FRENZ wordmark sits at the foot like a
 * signature. It holds while the saved sign-in is read and the feed's first video gets its first frame
 * (lib/boot-signal.ts), so the feed opens already playing; then the F lifts and the whole thing dissolves into the
 * app. Rules and timings: lib/app-loader-rules.ts.
 */
import { useEffect, useState } from "react";
import { Animated, Easing, StyleSheet, useColorScheme, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  LOADER_BAR_DELAY_MS,
  LOADER_BG,
  LOADER_FADE_MS,
  LOADER_FEED_WAIT_MS,
  LOADER_MARK,
  LOADER_MAX_MS,
  LOADER_MIN_MS,
  LOADER_SHEEN_MS,
  LOADER_SHEEN_REST_MS,
  loaderLeaves,
} from "@/lib/app-loader-rules";
import { useFeedReady } from "@/lib/boot-signal";
import { useTheme } from "@/theme/ThemeProvider";

const MARK = require("../../assets/splash-icon.png");

/** The sheen: three nested bands of light, so its edges are soft, not a hard stripe. */
const BANDS = [
  { width: 84, opacity: 0.1 },
  { width: 52, opacity: 0.14 },
  { width: 22, opacity: 0.2 },
] as const;
const BAR_WIDTH = 64;
const BAR_RUNNER = 22;

export function AppLoader({ ready }: { ready: boolean }) {
  const scheme = useColorScheme();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const feedReady = useFeedReady();
  const [shownAt] = useState(() => Date.now());
  const [fade] = useState(() => new Animated.Value(1));
  const [sheen] = useState(() => new Animated.Value(0));
  const [bar] = useState(() => new Animated.Value(0));
  const [barIn] = useState(() => new Animated.Value(0));
  const [footIn] = useState(() => new Animated.Value(0));
  const [gone, setGone] = useState(false);
  const [failsafe, setFailsafe] = useState(false);
  const [feedWaitOver, setFeedWaitOver] = useState(false);

  useEffect(() => {
    const sweep = Animated.loop(
      Animated.sequence([
        Animated.timing(sheen, { toValue: 1, duration: LOADER_SHEEN_MS, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
        Animated.delay(LOADER_SHEEN_REST_MS),
        Animated.timing(sheen, { toValue: 0, duration: 0, useNativeDriver: true }),
      ]),
    );
    const run = Animated.loop(Animated.timing(bar, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.quad), useNativeDriver: true }));
    sweep.start();
    run.start();
    Animated.timing(footIn, { toValue: 1, duration: 500, delay: 150, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
    Animated.timing(barIn, { toValue: 1, duration: 300, delay: LOADER_BAR_DELAY_MS, useNativeDriver: true }).start();
    const t = setTimeout(() => setFailsafe(true), LOADER_MAX_MS);
    return () => {
      sweep.stop();
      run.stop();
      clearTimeout(t);
    };
  }, [sheen, bar, barIn, footIn]);

  // once the app is ready, give the feed its moment to get the first video on screen
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => setFeedWaitOver(true), LOADER_FEED_WAIT_MS);
    return () => clearTimeout(t);
  }, [ready]);

  const leave = loaderLeaves({ appReady: ready, feedReady, feedWaitOver, failsafe });
  useEffect(() => {
    if (!leave) return;
    const wait = Math.max(0, LOADER_MIN_MS - (Date.now() - shownAt));
    const t = setTimeout(() => {
      Animated.timing(fade, { toValue: 0, duration: LOADER_FADE_MS, easing: Easing.bezier(0.4, 0, 0.2, 1), useNativeDriver: true }).start(() => setGone(true));
    }, wait);
    return () => clearTimeout(t);
  }, [leave, fade, shownAt]);

  if (gone) return null;
  const sweepX = sheen.interpolate({ inputRange: [0, 1], outputRange: [-LOADER_MARK * 0.85, LOADER_MARK * 0.85] });
  const counterX = Animated.multiply(sweepX, -1);
  // leaving: the F lifts towards you while the page dissolves (its opacity runs ahead of the page's)
  const markScale = fade.interpolate({ inputRange: [0, 1], outputRange: [1.22, 1] });
  const markOpacity = fade.interpolate({ inputRange: [0, 0.45, 1], outputRange: [0, 0, 1] });
  const runnerX = bar.interpolate({ inputRange: [0, 1], outputRange: [-BAR_RUNNER, BAR_WIDTH] });

  return (
    <Animated.View
      pointerEvents={leave ? "none" : "auto"}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Frenz is opening"
      style={[StyleSheet.absoluteFill, { zIndex: 1000, alignItems: "center", justifyContent: "center", backgroundColor: scheme === "dark" ? LOADER_BG.dark : LOADER_BG.light, opacity: fade }]}
    >
      <Animated.View style={{ width: LOADER_MARK, height: LOADER_MARK, overflow: "hidden", opacity: markOpacity, transform: [{ scale: markScale }] }}>
        {/* an explicit size: with only absoluteFill, iOS drew the 768-px file at 768 pt (owner's screenshot 2026-12-18) */}
        <Animated.Image source={MARK} resizeMode="contain" style={{ position: "absolute", top: 0, left: 0, width: LOADER_MARK, height: LOADER_MARK }} />
        {/* The sheen: a moving window that only shows a white copy of the F, so the light stays on the letter. */}
        {BANDS.map((b) => (
          <Animated.View
            key={b.width}
            pointerEvents="none"
            style={{ position: "absolute", top: 0, bottom: 0, left: LOADER_MARK / 2 - b.width / 2, width: b.width, overflow: "hidden", opacity: b.opacity, transform: [{ translateX: sweepX }] }}
          >
            <Animated.Image
              source={MARK}
              resizeMode="contain"
              style={{ tintColor: theme.colors.onGradient, position: "absolute", top: 0, width: LOADER_MARK, height: LOADER_MARK, left: -(LOADER_MARK / 2 - b.width / 2), transform: [{ translateX: counterX }] }}
            />
          </Animated.View>
        ))}
      </Animated.View>

      {/* the slim line, only on a slow start */}
      <Animated.View style={{ position: "absolute", top: "50%", marginTop: LOADER_MARK / 2 + 36, width: BAR_WIDTH, height: 3, borderRadius: 2, overflow: "hidden", backgroundColor: theme.colors.accentSoft, opacity: Animated.multiply(barIn, fade) }}>
        <Animated.View style={{ width: BAR_RUNNER, height: 3, borderRadius: 2, backgroundColor: theme.colors.accent, transform: [{ translateX: runnerX }] }} />
      </Animated.View>

      {/* the signature at the foot */}
      <Animated.View style={{ position: "absolute", bottom: insets.bottom + 28, alignItems: "center", opacity: footIn }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ width: 14, height: 1, backgroundColor: theme.colors.border }} />
          <Animated.Text style={{ fontSize: 12, fontWeight: "700", letterSpacing: 5, color: theme.colors.textSecondary }}>FRENZ</Animated.Text>
          <View style={{ width: 14, height: 1, backgroundColor: theme.colors.border }} />
        </View>
      </Animated.View>
    </Animated.View>
  );
}
