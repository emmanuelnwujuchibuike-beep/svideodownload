/**
 * The little animations of the Pro tour (pro-tour.ts names which one each slide plays). Each one plays when its slide
 * becomes the one on screen (`active`) and rests drawn in its final state when Reduce Motion is on — so the slide still
 * explains itself without movement. Built on React Native's Animated with the native driver; no animation library.
 */
import MaterialCommunityIcons from "@expo/vector-icons/MaterialCommunityIcons";
import { LinearGradient } from "expo-linear-gradient";
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { Animated, Easing, View, type ViewStyle } from "react-native";

import { AppText, Icon, type IconName } from "@/components/ui";
import { fonts } from "@/theme/fonts";
import { useTheme } from "@/theme/ThemeProvider";

import { PlanSeals } from "./PlanSeals";
import { countText, type PaidPlan, type TourSlide } from "./pro-tour";

type ArtProps = { slide: TourSlide; plan: PaidPlan; active: boolean; still: boolean };

const ease = Easing.bezier(0.22, 1, 0.36, 1);

/** One value that runs 0 → 1 each time the slide becomes active (instantly 1 when still). */
function usePlay(active: boolean, still: boolean, ms = 1400, delay = 250) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!active) {
      v.setValue(still ? 1 : 0);
      return;
    }
    if (still) {
      v.setValue(1);
      return;
    }
    v.setValue(0);
    const a = Animated.timing(v, { toValue: 1, duration: ms, delay, easing: ease, useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [active, still, v, ms, delay]);
  return v;
}

/** A value that loops 0 → 1 forever while active (rests at 0.5 when still). */
function useLoop(active: boolean, still: boolean, ms = 2400) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!active || still) {
      v.setValue(0.5);
      return;
    }
    v.setValue(0);
    const a = Animated.loop(Animated.timing(v, { toValue: 1, duration: ms, easing: Easing.inOut(Easing.quad), useNativeDriver: true }));
    a.start();
    return () => a.stop();
  }, [active, still, v, ms]);
  return v;
}

/** A frosted dark card — the tour's glass. */
function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  const c = useTheme().theme.colors;
  return (
    <View style={[{ backgroundColor: c.mediaGlass, borderColor: c.mediaGlassBorder, borderWidth: 1, borderRadius: 22, padding: 16 }, style]}>{children}</View>
  );
}

/** A gold ring medallion with an icon — the tour's recurring jewel. */
export function Medallion({ icon, size = 76, mci }: { icon?: IconName; mci?: ComponentProps<typeof MaterialCommunityIcons>["name"]; size?: number }) {
  const c = useTheme().theme.colors;
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, borderWidth: 2, borderColor: c.gold, alignItems: "center", justifyContent: "center", backgroundColor: c.mediaGlass }}>
      {mci ? <MaterialCommunityIcons name={mci} size={size * 0.46} color={c.gold} /> : icon ? <Icon name={icon} size={size * 0.44} color={c.gold} /> : null}
    </View>
  );
}

function Crown({ plan, active, still }: ArtProps) {
  const c = useTheme().theme.colors;
  const pop = usePlay(active, still, 900, 120);
  const pulse = useLoop(active, still, 2600);
  const shine = useLoop(active, still, 3200);
  const rings = [0, 1, 2];
  return (
    <View style={{ width: 220, height: 220, alignItems: "center", justifyContent: "center" }}>
      {rings.map((i) => (
        <Animated.View
          key={i}
          style={{
            position: "absolute",
            width: 150,
            height: 150,
            borderRadius: 75,
            borderWidth: 1.5,
            borderColor: c.gold,
            opacity: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.55 - i * 0.12, 0] }),
            transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1 + i * 0.18, 1.6 + i * 0.18] }) }],
          }}
        />
      ))}
      <Animated.View
        style={{
          width: 150,
          height: 150,
          borderRadius: 75,
          overflow: "hidden",
          alignItems: "center",
          justifyContent: "center",
          borderWidth: 3,
          borderColor: c.gold,
          backgroundColor: c.aiWell,
          opacity: pop,
          transform: [{ scale: pop.interpolate({ inputRange: [0, 1], outputRange: [0.4, 1] }) }, { rotate: pop.interpolate({ inputRange: [0, 1], outputRange: ["-25deg", "0deg"] }) }],
        }}
      >
        <MaterialCommunityIcons name={plan === "business" ? "diamond-stone" : "crown"} size={78} color={c.gold} />
        <Animated.View
          pointerEvents="none"
          style={{ position: "absolute", top: -20, bottom: -20, width: 46, transform: [{ translateX: shine.interpolate({ inputRange: [0, 0.6, 1], outputRange: [-140, 140, 140] }) }, { rotate: "18deg" }] }}
        >
          <LinearGradient colors={[c.transparent, c.onGradientSoft, c.transparent]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ flex: 1 }} />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

function AdSkip({ active, still }: ArtProps) {
  const c = useTheme().theme.colors;
  const p = usePlay(active, still, 1500);
  return (
    <View style={{ width: 260, height: 200, alignItems: "center", justifyContent: "center" }}>
      <Animated.View
        style={{
          position: "absolute",
          opacity: p.interpolate({ inputRange: [0, 0.45, 0.6], outputRange: [1, 1, 0] }),
          transform: [{ translateX: p.interpolate({ inputRange: [0, 0.4, 0.6], outputRange: [0, 0, -180] }) }, { rotate: p.interpolate({ inputRange: [0, 0.4, 0.6], outputRange: ["0deg", "0deg", "-12deg"] }) }],
        }}
      >
        <Card style={{ width: 220, alignItems: "center", gap: 8 }}>
          <Icon name="megaphone-outline" size={30} color={c.onMediaMuted} />
          <AppText variant="heading" style={{ color: c.onMedia }}>Ad · 0:15</AppText>
          <View style={{ height: 4, width: 160, borderRadius: 2, backgroundColor: c.mediaGlassBorder }} />
        </Card>
      </Animated.View>
      <Animated.View
        style={{
          alignItems: "center",
          gap: 10,
          opacity: p.interpolate({ inputRange: [0, 0.55, 0.75], outputRange: [0, 0, 1] }),
          transform: [{ scale: p.interpolate({ inputRange: [0, 0.55, 0.8, 1], outputRange: [0.3, 0.3, 1.12, 1] }) }],
        }}
      >
        <View style={{ width: 92, height: 92, borderRadius: 46, backgroundColor: c.gold, alignItems: "center", justifyContent: "center" }}>
          <Icon name="checkmark" size={54} color={c.mediaInk} />
        </View>
        <AppText variant="heading" style={{ color: c.onMedia }}>Saved — instantly</AppText>
      </Animated.View>
    </View>
  );
}

function Counter({ slide, active, still }: ArtProps) {
  const c = useTheme().theme.colors;
  const from = slide.from ?? 0;
  const to = slide.to ?? 0;
  const p = usePlay(active, still, 1800, 300);
  const [shown, setShown] = useState(still ? to : from);
  useEffect(() => {
    const id = p.addListener(({ value }) => setShown(from + (to - from) * value));
    return () => p.removeListener(id);
  }, [p, from, to]);
  return (
    <Card style={{ width: 270, alignItems: "center", paddingVertical: 26 }}>
      <AppText variant="label" style={{ color: c.onMediaMuted }}>SAVES A DAY</AppText>
      <AppText style={{ color: c.gold, fontFamily: fonts.display, fontSize: 62, lineHeight: 70, letterSpacing: -2 }} accessibilityLabel={`${countText(to)} saves a day`}>
        {countText(shown)}
      </AppText>
      <View style={{ height: 8, width: 220, borderRadius: 4, backgroundColor: c.mediaGlassBorder, overflow: "hidden" }}>
        <Animated.View style={{ height: 8, width: 220, borderRadius: 4, backgroundColor: c.gold, transform: [{ translateX: p.interpolate({ inputRange: [0, 1], outputRange: [-220 * (1 - from / to), 0] }) }] }} />
      </View>
      <AppText variant="caption" style={{ color: c.onMediaMuted, marginTop: 10 }}>was {countText(from)}</AppText>
    </Card>
  );
}

function Batch({ slide, active, still }: ArtProps) {
  const c = useTheme().theme.colors;
  const n = slide.count ?? 6;
  const p = usePlay(active, still, 1700);
  return (
    <View style={{ width: 270, alignItems: "center", gap: 7 }}>
      {Array.from({ length: n }, (_, i) => {
        const start = (i / n) * 0.6;
        return (
          <Animated.View
            key={i}
            style={{
              width: 240 - i * 6,
              opacity: p.interpolate({ inputRange: [start, start + 0.15], outputRange: [0, 1], extrapolate: "clamp" }),
              transform: [{ translateY: p.interpolate({ inputRange: [start, start + 0.2], outputRange: [-24, 0], extrapolate: "clamp" }) }],
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 7, backgroundColor: c.mediaGlass, borderWidth: 1, borderColor: c.mediaGlassBorder }}>
              <Icon name="link" size={16} color={c.gold} />
              <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: c.mediaGlassBorder }} />
              <Icon name="checkmark-circle" size={16} color={c.gold} />
            </View>
          </Animated.View>
        );
      })}
      <Animated.View style={{ marginTop: 6, opacity: p.interpolate({ inputRange: [0.75, 1], outputRange: [0, 1], extrapolate: "clamp" }) }}>
        <AppText variant="heading" style={{ color: c.onMedia }}>{n} links · one tap</AppText>
      </Animated.View>
    </View>
  );
}

function BigFile({ slide, active, still }: ArtProps) {
  const c = useTheme().theme.colors;
  const p = usePlay(active, still, 1900);
  const W = 240;
  const mark = W * 0.4;
  return (
    <Card style={{ width: 280, paddingVertical: 28, gap: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Icon name="film-outline" size={26} color={c.gold} />
        <AppText variant="heading" style={{ color: c.onMedia }}>Long video, full quality</AppText>
      </View>
      <View style={{ width: W, height: 12, borderRadius: 6, backgroundColor: c.mediaGlassBorder, overflow: "hidden" }}>
        <Animated.View style={{ width: W, height: 12, borderRadius: 6, backgroundColor: c.gold, transform: [{ translateX: p.interpolate({ inputRange: [0, 1], outputRange: [-W, 0] }) }] }} />
      </View>
      <Animated.View
        style={{
          position: "absolute",
          left: 16 + mark,
          top: 58,
          alignItems: "center",
          opacity: p.interpolate({ inputRange: [0, 0.35, 0.5], outputRange: [1, 1, 0.25], extrapolate: "clamp" }),
          transform: [{ translateY: p.interpolate({ inputRange: [0.35, 0.6], outputRange: [0, 18], extrapolate: "clamp" }) }],
        }}
      >
        <View style={{ width: 2, height: 26, backgroundColor: c.onMedia }} />
        <AppText variant="caption" style={{ color: c.onMediaMuted, textDecorationLine: "line-through" }}>{slide.from ?? 200} MB</AppText>
      </Animated.View>
      <Animated.View style={{ alignSelf: "flex-end", opacity: p.interpolate({ inputRange: [0.7, 1], outputRange: [0, 1], extrapolate: "clamp" }) }}>
        <AppText variant="bodyStrong" style={{ color: c.gold, marginTop: 18 }}>No size limit</AppText>
      </Animated.View>
    </Card>
  );
}

function Vault({ active, still }: ArtProps) {
  const c = useTheme().theme.colors;
  const p = usePlay(active, still, 1600);
  const glow = useLoop(active, still, 2400);
  const files: IconName[] = ["image", "videocam", "musical-notes", "image", "videocam"];
  return (
    <View style={{ width: 260, height: 220, alignItems: "center", justifyContent: "center" }}>
      {files.map((name, i) => {
        const angle = (i / files.length) * Math.PI * 2;
        const s = i * 0.1;
        return (
          <Animated.View
            key={i}
            style={{
              position: "absolute",
              opacity: p.interpolate({ inputRange: [s, s + 0.2, 0.8, 1], outputRange: [0, 1, 1, 0.35], extrapolate: "clamp" }),
              transform: [
                { translateX: p.interpolate({ inputRange: [0, 1], outputRange: [Math.cos(angle) * 110, Math.cos(angle) * 18] }) },
                { translateY: p.interpolate({ inputRange: [0, 1], outputRange: [Math.sin(angle) * 95, Math.sin(angle) * 18] }) },
              ],
            }}
          >
            <Icon name={name} size={22} color={c.onMediaMuted} />
          </Animated.View>
        );
      })}
      <Animated.View style={{ transform: [{ scale: glow.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.06, 1] }) }] }}>
        <Medallion icon="lock-closed" size={96} />
      </Animated.View>
      <AppText variant="heading" style={{ color: c.gold, position: "absolute", bottom: 0 }}>∞ unlimited</AppText>
    </View>
  );
}

function Wallpaper({ active, still }: ArtProps) {
  const c = useTheme().theme.colors;
  const p = usePlay(active, still, 1300);
  const shine = useLoop(active, still, 2800);
  return (
    <View style={{ width: 150, height: 250, borderRadius: 30, borderWidth: 4, borderColor: c.onMediaMuted, overflow: "hidden" }}>
      <LinearGradient colors={c.gradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ flex: 1, alignItems: "center", paddingTop: 34 }}>
        <AppText style={{ color: c.onMedia, fontFamily: fonts.display, fontSize: 40, lineHeight: 44 }}>9:41</AppText>
      </LinearGradient>
      <Animated.View
        pointerEvents="none"
        style={{ position: "absolute", top: -40, bottom: -40, width: 50, transform: [{ translateX: shine.interpolate({ inputRange: [0, 0.6, 1], outputRange: [-80, 200, 200] }) }, { rotate: "20deg" }] }}
      >
        <LinearGradient colors={[c.transparent, c.onGradientSoft, c.transparent]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ flex: 1 }} />
      </Animated.View>
      <Animated.View
        style={{
          position: "absolute",
          bottom: 18,
          alignSelf: "center",
          paddingHorizontal: 14,
          paddingVertical: 6,
          borderRadius: 999,
          backgroundColor: c.gold,
          opacity: p,
          transform: [{ scale: p.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.2, 1.2, 1] }) }],
        }}
      >
        <AppText variant="bodyStrong" style={{ color: c.mediaInk }}>4K · PRO</AppText>
      </Animated.View>
    </View>
  );
}

function AiLanes({ slide, active, still }: ArtProps) {
  const c = useTheme().theme.colors;
  const n = slide.count ?? 2;
  const p = usePlay(active, still, 2200, 300);
  const labels = ["Your video", "Your voice", "Your lip sync"];
  return (
    <Card style={{ width: 280, gap: 16, paddingVertical: 22 }}>
      {Array.from({ length: n }, (_, i) => (
        <View key={i} style={{ gap: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <MaterialCommunityIcons name="creation" size={18} color={c.gold} />
            <AppText variant="callout" style={{ color: c.onMedia, flex: 1 }}>{labels[i]}</AppText>
            <Animated.View style={{ opacity: p.interpolate({ inputRange: [0.85, 1], outputRange: [0, 1], extrapolate: "clamp" }) }}>
              <Icon name="checkmark-circle" size={18} color={c.gold} />
            </Animated.View>
          </View>
          <View style={{ height: 8, width: 246, borderRadius: 4, backgroundColor: c.mediaGlassBorder, overflow: "hidden" }}>
            <Animated.View
              style={{ height: 8, width: 246, borderRadius: 4, backgroundColor: c.gold, transform: [{ translateX: p.interpolate({ inputRange: [0, 1], outputRange: [-246 + i * 30, 0] }) }] }}
            />
          </View>
        </View>
      ))}
      <AppText variant="caption" style={{ color: c.onMediaMuted, textAlign: "center" }}>all making at the same time</AppText>
    </Card>
  );
}

function Badge({ plan, active, still }: ArtProps) {
  const c = useTheme().theme.colors;
  const p = usePlay(active, still, 1100);
  const cycle = useLoop(active, still, 4000);
  const who = ["Everyone", "Followers", "Friends", "Only me"];
  return (
    <View style={{ alignItems: "center", gap: 18 }}>
      <Animated.View style={{ transform: [{ scale: p.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0.6, 1.08, 1] }) }], opacity: p }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: c.surface, borderRadius: 999, paddingVertical: 10, paddingHorizontal: 18 }}>
          <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.accentSoft, alignItems: "center", justifyContent: "center" }}>
            <Icon name="person" size={20} color={c.accentInk} />
          </View>
          <AppText variant="heading" style={{ color: c.text }}>You</AppText>
          <PlanSeals plan={plan} size={22} />
        </View>
      </Animated.View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 8, width: 280 }}>
        {who.map((w, i) => (
          <View key={w} style={{ borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6, borderWidth: 1, borderColor: c.mediaGlassBorder, overflow: "hidden" }}>
            <Animated.View
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: 0,
                right: 0,
                backgroundColor: c.gold,
                opacity: cycle.interpolate({ inputRange: [i / 4, i / 4 + 0.05, (i + 1) / 4 - 0.05, (i + 1) / 4], outputRange: [0, 1, 1, 0], extrapolate: "clamp" }),
              }}
            />
            <AppText variant="caption" style={{ color: c.onMedia }}>{w}</AppText>
          </View>
        ))}
      </View>
      <AppText variant="caption" style={{ color: c.onMediaMuted }}>Everyone sees it unless you change it</AppText>
    </View>
  );
}

function Analytics({ active, still }: ArtProps) {
  const c = useTheme().theme.colors;
  const p = usePlay(active, still, 1700);
  const bars = [0.35, 0.5, 0.42, 0.68, 0.8, 1];
  return (
    <Card style={{ width: 270, height: 200, flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", paddingBottom: 18 }}>
      {bars.map((h, i) => (
        <View key={i} style={{ width: 28, height: 150, justifyContent: "flex-end", overflow: "hidden" }}>
          <Animated.View
            style={{
              height: 150 * h,
              borderRadius: 8,
              backgroundColor: i === bars.length - 1 ? c.gold : c.onMediaMuted,
              transform: [{ translateY: p.interpolate({ inputRange: [i * 0.1, i * 0.1 + 0.4], outputRange: [150 * h, 0], extrapolate: "clamp" }) }],
            }}
          />
        </View>
      ))}
      <Animated.View style={{ position: "absolute", top: 14, right: 16, opacity: p.interpolate({ inputRange: [0.7, 1], outputRange: [0, 1], extrapolate: "clamp" }) }}>
        <Icon name="trending-up" size={28} color={c.gold} />
      </Animated.View>
    </Card>
  );
}

function Storage({ active, still }: ArtProps) {
  const c = useTheme().theme.colors;
  const float = useLoop(active, still, 3000);
  const p = usePlay(active, still, 1200);
  return (
    <View style={{ alignItems: "center", gap: 16 }}>
      <Animated.View style={{ transform: [{ translateY: float.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0, -10, 0] }) }] }}>
        <Medallion icon="cloud" size={110} />
      </Animated.View>
      <Animated.View style={{ opacity: p, transform: [{ scale: p.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1] }) }] }}>
        <AppText style={{ color: c.gold, fontFamily: fonts.display, fontSize: 54, lineHeight: 60 }}>∞</AppText>
      </Animated.View>
    </View>
  );
}

function Montage({ active, still }: ArtProps) {
  const c = useTheme().theme.colors;
  const p = usePlay(active, still, 1500);
  const items: { icon: IconName; label: string }[] = [
    { icon: "layers", label: "6-link batches" },
    { icon: "film", label: "Big files" },
    { icon: "lock-closed", label: "Private History" },
    { icon: "phone-portrait", label: "4K wallpapers" },
    { icon: "ribbon", label: "Your badge" },
    { icon: "sparkles", label: "Frenz AI" },
  ];
  return (
    <View style={{ width: 290, flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 10 }}>
      {items.map((it, i) => {
        const s = i * 0.1;
        return (
          <Animated.View
            key={it.label}
            style={{ opacity: p.interpolate({ inputRange: [s, s + 0.25], outputRange: [0, 1], extrapolate: "clamp" }), transform: [{ scale: p.interpolate({ inputRange: [s, s + 0.25], outputRange: [0.5, 1], extrapolate: "clamp" }) }] }}
          >
            <Card style={{ width: 88, alignItems: "center", gap: 6, padding: 12 }}>
              <Icon name={it.icon} size={24} color={c.gold} />
              <AppText variant="caption" style={{ color: c.onMedia, textAlign: "center" }} numberOfLines={2}>{it.label}</AppText>
            </Card>
          </Animated.View>
        );
      })}
    </View>
  );
}

/** The finale's burst: gold flecks thrown out from the centre each time the slide arrives. */
function Finale({ active, still }: ArtProps) {
  const c = useTheme().theme.colors;
  const p = usePlay(active, still, 1400, 100);
  const flecks = Array.from({ length: 18 }, (_, i) => i);
  return (
    <View style={{ width: 240, height: 170, alignItems: "center", justifyContent: "center" }}>
      {still
        ? null
        : flecks.map((i) => {
            const a = (i / flecks.length) * Math.PI * 2;
            const r = 90 + (i % 3) * 18;
            return (
              <Animated.View
                key={i}
                style={{
                  position: "absolute",
                  width: i % 2 ? 6 : 9,
                  height: i % 2 ? 6 : 4,
                  borderRadius: 3,
                  backgroundColor: i % 3 === 0 ? c.onMedia : c.gold,
                  opacity: p.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 1, 0] }),
                  transform: [
                    { translateX: p.interpolate({ inputRange: [0, 1], outputRange: [0, Math.cos(a) * r] }) },
                    { translateY: p.interpolate({ inputRange: [0, 1], outputRange: [0, Math.sin(a) * r * 0.8] }) },
                    { rotate: p.interpolate({ inputRange: [0, 1], outputRange: ["0deg", `${(i % 2 ? 1 : -1) * 220}deg`] }) },
                  ],
                }}
              />
            );
          })}
      <Animated.View style={{ transform: [{ scale: p.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.3, 1.15, 1] }) }] }}>
        <View style={{ width: 100, height: 100, borderRadius: 50, backgroundColor: c.gold, alignItems: "center", justifyContent: "center" }}>
          <Icon name="checkmark" size={58} color={c.mediaInk} />
        </View>
      </Animated.View>
    </View>
  );
}

export function TourArt(props: ArtProps) {
  switch (props.slide.art) {
    case "crown":
      return <Crown {...props} />;
    case "ad-skip":
      return <AdSkip {...props} />;
    case "counter":
      return <Counter {...props} />;
    case "batch":
      return <Batch {...props} />;
    case "big-file":
      return <BigFile {...props} />;
    case "vault":
      return <Vault {...props} />;
    case "wallpaper":
      return <Wallpaper {...props} />;
    case "ai-lanes":
      return <AiLanes {...props} />;
    case "badge":
      return <Badge {...props} />;
    case "analytics":
      return <Analytics {...props} />;
    case "storage":
      return <Storage {...props} />;
    case "montage":
      return <Montage {...props} />;
    case "finale":
      return <Finale {...props} />;
  }
}
