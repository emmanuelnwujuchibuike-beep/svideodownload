/**
 * A gift sticker that moves, like the website's (features/gift/spin-sticker.tsx + sticker-turn.ts; owner 2026-12-18:
 * "Gifts are not showing the animation").
 *
 * Stickers on screen turn ONE AT A TIME, a slow 360° each, the first one first (owner 2026-12-10). A Blender-rendered
 * sticker plays its 48-frame turntable strip (sticker-art.ts), which starts and ends on the still that was showing; any
 * other artwork does a 3D card turn. `loop` is for the one big sticker on a stage (the gift sheet's chosen gift, the
 * reveal): it turns again and again by itself. Nothing moves with Reduce Motion on, or while the app is in the
 * background. Every animation runs on the native driver.
 */
import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, AppState, Easing, View } from "react-native";

import { Icon } from "@/components/ui";
import { env } from "@/lib/env";
import { useTheme } from "@/theme/ThemeProvider";

import { stickerStill, stickerStrip, stockSlug, stripSteps, TURN_FRAMES } from "./sticker-art";

/* The stock stickers, bundled (assets/stickers/LICENSE.md): no download, no turntable strip — a light 3D card turn. */
const STOCK: Record<string, number> = {
  heart: require("../../../assets/stickers/heart.png"),
  rose: require("../../../assets/stickers/rose.png"),
  flame: require("../../../assets/stickers/flame.png"),
  star: require("../../../assets/stickers/star.png"),
  cake: require("../../../assets/stickers/cake.png"),
  coffee: require("../../../assets/stickers/coffee.png"),
  moon: require("../../../assets/stickers/moon.png"),
  planet: require("../../../assets/stickers/planet.png"),
  rocket: require("../../../assets/stickers/rocket.png"),
  diamond: require("../../../assets/stickers/diamond.png"),
  gift: require("../../../assets/stickers/gift.png"),
  crown: require("../../../assets/stickers/crown.png"),
};

const SPIN_MS = 3200; // the website's turn
const GAP_MS = 700;

/* The one-at-a-time turn: every mounted sticker joins in mount order; the turn passes along, then starts again. */
type Turner = { turn(): void };
const queue: Turner[] = [];
let current: Turner | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let reduceMotion = false;
let active = AppState.currentState === "active";

void AccessibilityInfo.isReduceMotionEnabled().then((v) => (reduceMotion = v), () => undefined);
AccessibilityInfo.addEventListener("reduceMotionChanged", (v) => {
  reduceMotion = v;
  if (!v) wake();
});
AppState.addEventListener("change", (s) => {
  active = s === "active";
  if (active) wake();
});

function step() {
  timer = null;
  if (!queue.length || reduceMotion || !active) return;
  const at = current ? queue.indexOf(current) : -1;
  current = queue[(at + 1) % queue.length]!;
  current.turn();
  timer = setTimeout(step, SPIN_MS + GAP_MS);
}
function wake(delay = 350) {
  if (timer === null) timer = setTimeout(step, delay);
}
function join(t: Turner) {
  queue.push(t);
  wake();
  return () => {
    const i = queue.indexOf(t);
    if (i >= 0) queue.splice(i, 1);
    if (current === t) current = i > 0 ? queue[i - 1]! : null;
  };
}

export function Sticker({ url, size, loop = false, label }: { url: string | null | undefined; size: number; loop?: boolean; label?: string }) {
  const { theme } = useTheme();
  const slug = stockSlug(url);
  const bundled = slug ? STOCK[slug] : undefined;
  const still = bundled ? null : stickerStill(url, env.apiBaseUrl);
  const strip = bundled ? null : stickerStrip(url, env.apiBaseUrl);
  const source = bundled ?? (still ? { uri: still } : null);
  const [failed, setFailed] = useState(false);
  const [stripFailed, setStripFailed] = useState(false);
  const [frame] = useState(() => new Animated.Value(0));
  const [spin] = useState(() => new Animated.Value(0));
  const [turning, setTurning] = useState(false);
  // the strip loads (hidden) with the still; until it has, a turn is the 3D card turn
  const [stripReady, setStripReady] = useState(false);
  const useStrip = !!strip && !stripFailed && stripReady;

  useEffect(() => {
    if ((!still && !bundled) || failed) return;
    const run = () => {
      if (useStrip) {
        setTurning(true);
        frame.setValue(0);
        Animated.timing(frame, { toValue: TURN_FRAMES, duration: SPIN_MS, easing: Easing.linear, useNativeDriver: true }).start(() => setTurning(false));
      } else {
        spin.setValue(0);
        Animated.timing(spin, { toValue: 1, duration: SPIN_MS, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }).start();
      }
    };
    if (!loop) return join({ turn: run });
    // the stage's sticker turns by itself, with the same pause between turns
    let stop = false;
    let t: ReturnType<typeof setTimeout> | null = null;
    const again = () => {
      if (stop) return;
      if (!reduceMotion && active) run();
      t = setTimeout(again, SPIN_MS + GAP_MS);
    };
    t = setTimeout(again, 250);
    return () => {
      stop = true;
      if (t) clearTimeout(t);
    };
  }, [still, bundled, failed, useStrip, loop, frame, spin]);

  if (!source || failed)
    return (
      <View accessible={!!label} accessibilityLabel={label} style={{ width: size, height: size, alignItems: "center", justifyContent: "center" }}>
        <Icon name="gift" size={Math.round(size * 0.6)} color={theme.colors.accentInk} />
      </View>
    );

  const rotateY = spin.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
  return (
    <View accessible={!!label} accessibilityLabel={label} style={{ width: size, height: size, overflow: "hidden" }}>
      <Animated.Image
        source={source}
        onError={() => setFailed(true)}
        resizeMode="contain"
        accessibilityIgnoresInvertColors
        style={{ width: size, height: size, opacity: turning ? 0 : 1, transform: useStrip ? [] : [{ perspective: 600 }, { rotateY }] }}
      />
      {strip && !stripFailed ? (
        <Animated.Image
          source={{ uri: strip }}
          onLoad={() => setStripReady(true)}
          onError={() => setStripFailed(true)}
          resizeMode="stretch"
          accessibilityIgnoresInvertColors
          style={{ position: "absolute", top: 0, left: 0, width: size * TURN_FRAMES, height: size, opacity: turning ? 1 : 0, transform: [{ translateX: frame.interpolate(stripSteps(size)) }] }}
        />
      ) : null}
    </View>
  );
}
