/**
 * "Welcome to Pro" — the app's plan tour (owner 2026-12-19: "the app doesn't have the pro plan tour and welcome after a
 * user subscribe to pro", and "make a more premium and more luxurious and entertaining and more understandable tour than
 * the website version").
 *
 * Opened once per paid plan by the tab layout when the member's plan (from /api/v1/app/me — the server's word, never a
 * URL) is Pro or Business and this phone hasn't welcomed them to it (tour-seen.ts); replayable from Settings.
 *
 * A night-violet stage with drifting gold light: a grand welcome, one slide per real plan feature (pro-tour.ts pins each
 * to plan-features.ts) that animates what changes and says it in one plain sentence, a "Try it" that opens the very
 * screen, and a finale with the website's optional two-tap survey. Reduce Motion: everything rests drawn, nothing moves.
 * App Store 3.1.1: nothing here sells — the member already has the plan.
 */
import { useLocalSearchParams, useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState, type ReactNode } from "react";
import { AccessibilityInfo, Animated, Easing, Pressable, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/auth/AuthProvider";
import { GlassButton } from "@/components/Glass";
import { AppText } from "@/components/ui";
import { isPaidPlan, planName, surveyAnswer, SURVEY_FEATURES, SURVEY_GOALS, tourFor, type PaidPlan, type TourSlide } from "@/features/plan/pro-tour";
import { markTourShown } from "@/features/plan/tour-seen";
import { TourArt } from "@/features/plan/TourArt";
import { getApi } from "@/lib/api";
import { fonts } from "@/theme/fonts";
import { useTheme } from "@/theme/ThemeProvider";

function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => alive && setReduce(v), () => undefined);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return reduce;
}

/** Slow gold light drifting behind everything — the "luxury" of the stage. Fixed positions, so it never jumps. */
const MOTES = Array.from({ length: 22 }, (_, i) => ({ x: (i * 37) % 100, y: (i * 53) % 100, size: 2 + (i % 4), delay: (i * 410) % 3000, dur: 3200 + ((i * 290) % 2600) }));

function Motes({ still }: { still: boolean }) {
  const c = useTheme().theme.colors;
  const [vals] = useState(() => MOTES.map(() => new Animated.Value(0)));
  useEffect(() => {
    if (still) {
      vals.forEach((v) => v.setValue(0.5));
      return;
    }
    const loops = vals.map((v, i) => {
      const m = MOTES[i]!;
      return Animated.loop(Animated.sequence([Animated.delay(m.delay), Animated.timing(v, { toValue: 1, duration: m.dur, easing: Easing.inOut(Easing.sin), useNativeDriver: true }), Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: true })]));
    });
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [still, vals]);
  return (
    <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}>
      {MOTES.map((m, i) => (
        <Animated.View
          key={i}
          style={{
            position: "absolute",
            left: `${m.x}%`,
            top: `${m.y}%`,
            width: m.size,
            height: m.size,
            borderRadius: m.size,
            backgroundColor: c.gold,
            opacity: vals[i]!.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, 0.8, 0] }),
            transform: [{ translateY: vals[i]!.interpolate({ inputRange: [0, 1], outputRange: [12, -28] }) }],
          }}
        />
      ))}
    </View>
  );
}

function Chip({ label, on, onPress }: { label: string; on: boolean; onPress(): void }) {
  const c = useTheme().theme.colors;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: on }}
      style={{ borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, borderWidth: 1, borderColor: on ? c.gold : c.mediaGlassBorder, backgroundColor: on ? c.gold : c.mediaGlass }}
    >
      <AppText variant="caption" style={{ color: on ? c.mediaInk : c.onMedia }}>{label}</AppText>
    </Pressable>
  );
}

function Slide({ slide, plan, index, width, scrollX, active, still, onTry, finale }: { slide: TourSlide; plan: PaidPlan; index: number; width: number; scrollX: Animated.Value; active: boolean; still: boolean; onTry(href: string): void; finale?: ReactNode }) {
  const c = useTheme().theme.colors;
  const range = [(index - 1) * width, index * width, (index + 1) * width];
  // parallax: the art drifts slower than the page, the words fade and rise in
  const artX = scrollX.interpolate({ inputRange: range, outputRange: [width * 0.35, 0, -width * 0.35], extrapolate: "clamp" });
  const textY = scrollX.interpolate({ inputRange: range, outputRange: [30, 0, 30], extrapolate: "clamp" });
  const fade = scrollX.interpolate({ inputRange: range, outputRange: [0, 1, 0], extrapolate: "clamp" });
  return (
    <View style={{ width, flex: 1, paddingHorizontal: 28, justifyContent: "center", gap: 26 }}>
      <Animated.View style={{ alignItems: "center", minHeight: slide.art === "finale" ? 170 : 250, justifyContent: "center", transform: [{ translateX: artX }], opacity: fade }}>
        <TourArt slide={slide} plan={plan} active={active} still={still} />
      </Animated.View>
      <Animated.View style={{ gap: 10, opacity: fade, transform: [{ translateY: textY }] }}>
        <AppText variant="label" style={{ color: c.gold, textAlign: "center", letterSpacing: 2 }}>{slide.kicker.toUpperCase()}</AppText>
        <AppText accessibilityRole="header" style={{ color: c.onMedia, fontFamily: fonts.display, fontSize: 34, lineHeight: 38, letterSpacing: -1, textAlign: "center" }}>
          {slide.title}
        </AppText>
        <AppText variant="body" style={{ color: c.onMediaMuted, textAlign: "center" }}>{slide.plain}</AppText>
        {slide.tryIt ? (
          <Pressable onPress={() => onTry(slide.tryIt!.href)} accessibilityRole="link" style={{ alignSelf: "center", marginTop: 4, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: c.gold }}>
            <AppText variant="bodyStrong" style={{ color: c.gold }}>{slide.tryIt.label} →</AppText>
          </Pressable>
        ) : null}
        {finale}
      </Animated.View>
    </View>
  );
}

export default function ProWelcome() {
  const router = useRouter();
  const { theme } = useTheme();
  const c = theme.colors;
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const auth = useAuth();
  const still = useReduceMotion();
  const params = useLocalSearchParams<{ plan?: string }>();
  const plan: PaidPlan = isPaidPlan(params.plan) ? params.plan : "pro";
  const [slides] = useState(() => tourFor(plan));
  const [scrollX] = useState(() => new Animated.Value(0));
  const [scroller, setScroller] = useState<{ scrollTo(o: { x: number; animated: boolean }): void } | null>(null);
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [goal, setGoal] = useState<string | null>(null);
  const member = auth.session?.user.id ?? null;
  const last = slides.length - 1;

  // once opened, this plan's welcome is done on this phone (even if they skip)
  useEffect(() => {
    if (member) void markTourShown(member, plan);
  }, [member, plan]);

  const close = () => {
    const answer = surveyAnswer(picked, goal);
    // optional and best effort: the server keeps the first answer per plan; a failure costs the member nothing
    if (answer) void getApi().planSurvey(answer).catch(() => undefined);
    if (router.canGoBack()) router.back();
    else router.replace("/");
  };
  const tryIt = (href: string) => {
    router.back();
    setTimeout(() => router.push(href as never), 250);
  };
  const go = (i: number) => {
    scroller?.scrollTo({ x: i * width, animated: !still });
    setPage(i);
  };
  const onEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => setPage(Math.round(e.nativeEvent.contentOffset.x / width));

  const survey = (
    <View style={{ marginTop: 14, gap: 10 }}>
      <AppText variant="bodyStrong" style={{ color: c.onMedia, textAlign: "center" }}>What will you use most? (optional)</AppText>
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8 }}>
        {SURVEY_FEATURES.map((f) => (
          <Chip key={f.id} label={f.label} on={picked.includes(f.id)} onPress={() => setPicked((p) => (p.includes(f.id) ? p.filter((x) => x !== f.id) : [...p, f.id]))} />
        ))}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8 }}>
        {SURVEY_GOALS.map((g) => (
          <Chip key={g.id} label={g.label} on={goal === g.id} onPress={() => setGoal((x) => (x === g.id ? null : g.id))} />
        ))}
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.mediaInk }}>
      <StatusBar style="light" />
      <LinearGradient colors={[c.aiWell, c.mediaInk, c.mediaInk]} locations={[0, 0.55, 1]} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }} />
      <Motes still={still} />

      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 18, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.gold }} />
          <AppText variant="label" style={{ color: c.gold, letterSpacing: 2 }}>FRENZ {planName(plan).toUpperCase()}</AppText>
        </View>
        {page < last ? <GlassButton dark label="Skip" icon="close" onPress={close} accessibilityLabel="Skip the tour" size={38} /> : <View style={{ height: 38 }} />}
      </View>

      <Animated.ScrollView
        ref={(r: unknown) => setScroller((r as typeof scroller) ?? null)}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onEnd}
        scrollEventThrottle={16}
        onScroll={Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], { useNativeDriver: true })}
        style={{ flex: 1 }}
      >
        {slides.map((s, i) => (
          <Slide key={s.id} slide={s} plan={plan} index={i} width={width} scrollX={scrollX} active={page === i} still={still} onTry={tryIt} finale={i === last ? survey : undefined} />
        ))}
      </Animated.ScrollView>

      <View style={{ paddingHorizontal: 24, paddingBottom: insets.bottom + 16, gap: 18 }}>
        <View style={{ flexDirection: "row", justifyContent: "center", gap: 6 }} accessibilityLabel={`Page ${page + 1} of ${slides.length}`}>
          {slides.map((s, i) => (
            <Animated.View
              key={s.id}
              style={{
                width: 8,
                height: 8,
                borderRadius: 4,
                backgroundColor: c.gold,
                opacity: scrollX.interpolate({ inputRange: [(i - 1) * width, i * width, (i + 1) * width], outputRange: [0.3, 1, 0.3], extrapolate: "clamp" }),
                transform: [{ scaleX: scrollX.interpolate({ inputRange: [(i - 1) * width, i * width, (i + 1) * width], outputRange: [1, 2.6, 1], extrapolate: "clamp" }) }],
              }}
            />
          ))}
        </View>
        <Pressable onPress={() => (page >= last ? close() : go(page + 1))} accessibilityRole="button" style={{ borderRadius: 999, overflow: "hidden" }}>
          <View style={{ backgroundColor: c.gold, paddingVertical: 16, alignItems: "center" }}>
            <AppText variant="button" style={{ color: c.mediaInk }}>
              {page === 0 ? "Show me" : page >= last ? (surveyAnswer(picked, goal) ? "Send & start exploring" : "Start exploring") : "Next"}
            </AppText>
          </View>
        </Pressable>
      </View>
    </View>
  );
}
