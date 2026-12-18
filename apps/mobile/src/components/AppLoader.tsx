/**
 * The app loader (owner 2026-12-18: "set up app loader", then "more premium than the PWA's animation").
 *
 * 1. It picks up exactly where the native splash leaves off: the same F, the same 160 pt, the same ground
 *    (app.json's expo-splash-screen), so the hand-over never jumps.
 * 2. The F lifts on a spring and settles into the lockup.
 * 3. Under it the FrenzSave wordmark assembles out of 54 tiles, letter by letter, exactly as the website's PWA
 *    loader does (lib/wordmark-tiles.ts mirrors lib/brand/wordmark-assemble.ts), each tile flying home turned
 *    and shrunk; once built it becomes the one clean picture (no seams between tiles).
 * 4. A glint of light runs across the word, clipped to its letters, while the app gets ready.
 * 5. It holds for the saved sign-in and the feed's first video frame (lib/boot-signal.ts), so the feed opens
 *    already playing; then the lockup swells gently towards you and dissolves into the app.
 *
 * Every animation runs on the native driver. With Reduce Motion on, the lockup simply appears and fades.
 * Rules and timings: lib/app-loader-rules.ts.
 */
import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet, useColorScheme, View } from "react-native";

import { LOADER_BAR_DELAY_MS, LOADER_BG, LOADER_FADE_MS, LOADER_FEED_WAIT_MS, LOADER_LIFT_MS, LOADER_MARK, LOADER_MAX_MS, LOADER_MIN_MS, loaderLeaves } from "@/lib/app-loader-rules";
import { useFeedReady } from "@/lib/boot-signal";
import { ASSEMBLE_MS, TILE_EASE, TILE_MS, WORDMARK_H, WORDMARK_W, wordmarkTiles, type Tile } from "@/lib/wordmark-tiles";
import { useTheme } from "@/theme/ThemeProvider";

const MARK = require("../../assets/splash-icon.png");
const WORDMARK = require("../../assets/wordmark.png");

/** The lockup, once settled: the F, smaller and higher; the word under it. */
const MARK_SETTLED_SCALE = 0.62;
const MARK_SETTLED_Y = -46;
const WORD_Y = 44;
/** The glint: nested bands of light, so its edges are soft. */
const GLINT_BANDS = [
  { width: 70, opacity: 0.16 },
  { width: 40, opacity: 0.22 },
  { width: 16, opacity: 0.3 },
] as const;
const BAR_WIDTH = 56;
/** The same every time (seeded), so built once. */
const tiles = wordmarkTiles();
const BAR_RUNNER = 20;

function TileView({ t, v }: { t: Tile; v: Animated.Value }) {
  return (
    <Animated.View
      style={{
        position: "absolute",
        left: t.x,
        top: t.y,
        width: t.w,
        height: t.h,
        overflow: "hidden",
        opacity: v.interpolate({ inputRange: [0, 0.55, 1], outputRange: [0, 1, 1] }),
        transform: [
          { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [t.dx, 0] }) },
          { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [t.dy, 0] }) },
          { rotate: v.interpolate({ inputRange: [0, 1], outputRange: [`${t.r}deg`, "0deg"] }) },
          { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }) },
        ],
      }}
    >
      <Animated.Image source={WORDMARK} resizeMode="stretch" style={{ position: "absolute", left: -t.x, top: -t.y, width: WORDMARK_W, height: WORDMARK_H }} />
    </Animated.View>
  );
}

export function AppLoader({ ready }: { ready: boolean }) {
  const scheme = useColorScheme();
  const { theme } = useTheme();
  const feedReady = useFeedReady();
  const [shownAt] = useState(() => Date.now());
  const [fade] = useState(() => new Animated.Value(1));
  const [lift] = useState(() => new Animated.Value(0));
  const [flights] = useState(() => tiles.map(() => new Animated.Value(0)));
  const [glint] = useState(() => new Animated.Value(0));
  const [bar] = useState(() => new Animated.Value(0));
  const [barIn] = useState(() => new Animated.Value(0));
  const [built, setBuilt] = useState(false);
  const [gone, setGone] = useState(false);
  const [failsafe, setFailsafe] = useState(false);
  const [feedWaitOver, setFeedWaitOver] = useState(false);

  useEffect(() => {
    let live = true;
    const loops: Animated.CompositeAnimation[] = [];
    const start = (still: boolean) => {
      if (!live) return;
      if (still) {
        lift.setValue(1);
        setBuilt(true);
        return;
      }
      // 2. the F lifts into the lockup
      Animated.spring(lift, { toValue: 1, delay: LOADER_LIFT_MS / 2, damping: 14, stiffness: 120, mass: 0.9, useNativeDriver: true }).start();
      // 3. the word assembles under it, letter by letter
      Animated.parallel(
        tiles.map((t, i) => Animated.timing(flights[i]!, { toValue: 1, duration: TILE_MS, delay: LOADER_LIFT_MS + t.d, easing: Easing.bezier(...TILE_EASE), useNativeDriver: true })),
      ).start(({ finished }) => {
        if (!finished || !live) return;
        setBuilt(true);
        // 4. the glint runs across the finished word while the app gets ready
        const g = Animated.loop(
          Animated.sequence([
            Animated.timing(glint, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
            Animated.delay(450),
            Animated.timing(glint, { toValue: 0, duration: 0, useNativeDriver: true }),
          ]),
        );
        loops.push(g);
        g.start();
      });
      const b = Animated.loop(Animated.timing(bar, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.quad), useNativeDriver: true }));
      loops.push(b);
      b.start();
      Animated.timing(barIn, { toValue: 1, duration: 300, delay: LOADER_LIFT_MS + ASSEMBLE_MS + LOADER_BAR_DELAY_MS, useNativeDriver: true }).start();
    };
    AccessibilityInfo.isReduceMotionEnabled().then(start, () => start(false));
    const t = setTimeout(() => setFailsafe(true), LOADER_MAX_MS);
    return () => {
      live = false;
      loops.forEach((l) => l.stop());
      clearTimeout(t);
    };
  }, [lift, flights, glint, bar, barIn]);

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
      // 5. the lockup swells gently towards you and dissolves into the app
      Animated.timing(fade, { toValue: 0, duration: LOADER_FADE_MS, easing: Easing.bezier(0.4, 0, 0.2, 1), useNativeDriver: true }).start(() => setGone(true));
    }, wait);
    return () => clearTimeout(t);
  }, [leave, fade, shownAt]);

  if (gone) return null;
  const swell = fade.interpolate({ inputRange: [0, 1], outputRange: [1.08, 1] });
  const markY = lift.interpolate({ inputRange: [0, 1], outputRange: [0, MARK_SETTLED_Y] });
  const markScale = lift.interpolate({ inputRange: [0, 1], outputRange: [1, MARK_SETTLED_SCALE] });
  const glintX = glint.interpolate({ inputRange: [0, 1], outputRange: [-WORDMARK_W * 0.75, WORDMARK_W * 0.75] });
  const glintBack = Animated.multiply(glintX, -1);
  const runnerX = bar.interpolate({ inputRange: [0, 1], outputRange: [-BAR_RUNNER, BAR_WIDTH] });

  return (
    <Animated.View
      pointerEvents={leave ? "none" : "auto"}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="FrenzSave is opening"
      style={[StyleSheet.absoluteFill, { zIndex: 1000, alignItems: "center", justifyContent: "center", backgroundColor: scheme === "dark" ? LOADER_BG.dark : LOADER_BG.light, opacity: fade }]}
    >
      <Animated.View style={{ alignItems: "center", justifyContent: "center", transform: [{ scale: swell }] }}>
        {/* the F — at the native splash's exact size and place until it lifts */}
        <Animated.View style={{ width: LOADER_MARK, height: LOADER_MARK, transform: [{ translateY: markY }, { scale: markScale }] }}>
          <Animated.Image source={MARK} resizeMode="contain" style={{ position: "absolute", top: 0, left: 0, width: LOADER_MARK, height: LOADER_MARK }} />
        </Animated.View>

        {/* the word, built from its tiles, then one clean picture with the glint over it */}
        <View pointerEvents="none" style={{ position: "absolute", width: WORDMARK_W, height: WORDMARK_H, transform: [{ translateY: WORD_Y }] }}>
          {built ? (
            <>
              <Animated.Image source={WORDMARK} resizeMode="stretch" style={{ position: "absolute", left: 0, top: 0, width: WORDMARK_W, height: WORDMARK_H }} />
              {GLINT_BANDS.map((b) => (
                <Animated.View
                  key={b.width}
                  style={{ position: "absolute", top: 0, bottom: 0, left: WORDMARK_W / 2 - b.width / 2, width: b.width, overflow: "hidden", opacity: b.opacity, transform: [{ translateX: glintX }] }}
                >
                  <Animated.Image
                    source={WORDMARK}
                    resizeMode="stretch"
                    style={{ position: "absolute", top: 0, left: -(WORDMARK_W / 2 - b.width / 2), width: WORDMARK_W, height: WORDMARK_H, tintColor: theme.colors.onGradient, transform: [{ translateX: glintBack }] }}
                  />
                </Animated.View>
              ))}
            </>
          ) : (
            tiles.map((t, i) => <TileView key={i} t={t} v={flights[i]!} />)
          )}
        </View>

        {/* the slim line, only on a slow start */}
        <Animated.View style={{ position: "absolute", width: BAR_WIDTH, height: 3, borderRadius: 2, overflow: "hidden", backgroundColor: theme.colors.accentSoft, opacity: barIn, transform: [{ translateY: WORD_Y + WORDMARK_H / 2 + 30 }] }}>
          <Animated.View style={{ width: BAR_RUNNER, height: 3, borderRadius: 2, backgroundColor: theme.colors.accent, transform: [{ translateX: runnerX }] }} />
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}
