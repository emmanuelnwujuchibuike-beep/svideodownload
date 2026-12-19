/**
 * Explore 2.0's pieces (owner brief, 2026-12-18): the featured video, the two-column video cards, the creator cards,
 * topic chips, the category bar and the loading skeletons. Thumbnails stay the hero: glass is only on the floating
 * pills over a picture and on the selected controls, never on every card. Every number is the server's own.
 */
import type { ExploreTopic, FriendshipState, PersonCard } from "@frenzsave/sdk";
import { LinearGradient } from "expo-linear-gradient";
import { useIsFocused, useRouter } from "expo-router";
import { useVideoPlayer, VideoView, type VideoPlayer } from "expo-video";
import { memo, useEffect, useState } from "react";
import { ActivityIndicator, Animated, Image, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";

import { GlassSurface } from "@/components/Glass";
import { AppText, Avatar, Icon } from "@/components/ui";
import { buttonFor } from "@/features/explore/friend-state";
import { MatureCover } from "@/features/mature/MatureCover";
import { compactCount } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

import { durationLabel, topicLabel, type DiscoverVideo, type ExploreCategory } from "./discover";
import { setWatchQueue, useWatchList } from "./watch-queue";
import { warmPlayer } from "@/features/video/player-pool";

/**
 * A video card's touch (owner 2026-12-18: Explore videos play instantly on tap): the finger landing warms the
 * video's player, so it is already fetching before the tap even completes; the tap opens the watch page on it.
 * A video the app can't play from its file (a stream-only post) opens its post instead.
 */
function useVideoTap(v: DiscoverVideo) {
  const router = useRouter();
  const list = useWatchList();
  return {
    onPressIn: () => {
      if (v.mediaUrl) warmPlayer(v.mediaUrl);
    },
    onPress: () => {
      if (!v.mediaUrl) return router.push(`/post/${v.id}`);
      setWatchQueue(v.id, list.some((x) => x.id === v.id) ? list : [v]);
      router.push("/watch");
    },
  };
}

export const SIDE = 16;
export const GAP = 10;

/** Subtle press feedback for a card. */
const pressScale = ({ pressed }: { pressed: boolean }) => ({ transform: [{ scale: pressed ? 0.97 : 1 }], opacity: pressed ? 0.92 : 1 });

/** A glass pill over a picture: views, a duration, "Trending". */
function MediaPill({ icon, label, tint }: { icon?: React.ComponentProps<typeof Icon>["name"]; label: string; tint?: string }) {
  const { theme } = useTheme();
  return (
    <GlassSurface dark style={{ flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 8, height: 24, borderRadius: theme.radius.pill }}>
      {icon ? <Icon name={icon} size={12} color={tint ?? theme.colors.onGradient} /> : null}
      <AppText variant="caption" style={{ color: theme.colors.onGradient, fontSize: 12, fontWeight: "600" }}>
        {label}
      </AppText>
    </GlassSurface>
  );
}

function Thumb({ v, style }: { v: DiscoverVideo; style: object }) {
  const { theme } = useTheme();
  if (v.covered) return <MatureCover size="tile" />;
  return v.thumbnailUrl ? (
    <Image source={{ uri: v.thumbnailUrl }} style={style} resizeMode="cover" accessibilityIgnoresInvertColors fadeDuration={180} />
  ) : (
    <View style={[style, { backgroundColor: theme.colors.fill, alignItems: "center", justifyContent: "center" }]}>
      <Icon name="film-outline" size={26} color={theme.colors.textSecondary} />
    </View>
  );
}

function previewOn(player: VideoPlayer, on: boolean) {
  player.muted = true;
  player.loop = true;
  if (on) player.play();
  else player.pause();
}

/**
 * The featured video plays by itself, silent, as soon as Explore is on screen (owner 2026-12-19: "This bold view in
 * explore should auto play after landing, and open instant on click like it already does"). Its own player, so the
 * watch page's pooled one (warmed by Explore) is never shared between two screens; it pauses when Explore isn't
 * on screen. A mature video the viewer hasn't turned on never plays: nothing of it was sent.
 */
function FeaturedPreview({ uri }: { uri: string }) {
  const focused = useIsFocused();
  const player = useVideoPlayer({ uri, useCaching: true }, (p) => previewOn(p, false));
  const [framed, setFramed] = useState(false);
  useEffect(() => previewOn(player, focused), [player, focused]);
  return <VideoView player={player} style={[StyleSheet.absoluteFill, { opacity: framed ? 1 : 0 }]} contentFit="cover" nativeControls={false} allowsPictureInPicture={false} onFirstFrameRender={() => setFramed(true)} />;
}

/** The featured video: the first in the trending order (by the server's hot score), big, with who posted it. */
export const FeaturedVideo = memo(function FeaturedVideo({ v, trending }: { v: DiscoverVideo; trending: boolean }) {
  const { theme } = useTheme();
  const tap = useVideoTap(v);
  const { width } = useWindowDimensions();
  const w = width - SIDE * 2;
  const dur = durationLabel(v.durationSec);
  const playsItself = !!v.mediaUrl && !v.covered;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Featured video${v.title ? `: ${v.title}` : ""}`} onPressIn={tap.onPressIn} onPress={tap.onPress} style={pressScale}>
      <View style={{ width: w, height: Math.round(w * 1.12), borderRadius: theme.radius.lg, overflow: "hidden", backgroundColor: theme.colors.fill }}>
        <Thumb v={v} style={StyleSheet.absoluteFill} />
        {playsItself ? <FeaturedPreview uri={v.mediaUrl!} /> : null}
        <LinearGradient colors={[theme.colors.transparent, theme.colors.mediaScrim]} locations={[0.45, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
        <View style={{ position: "absolute", top: 12, left: 12, right: 12, flexDirection: "row", justifyContent: "space-between" }}>
          {trending ? <MediaPill icon="flame" label="Trending" tint={theme.colors.gradient[2]} /> : <View />}
          {dur ? <MediaPill label={dur} /> : null}
        </View>
        <View style={{ position: "absolute", left: 14, right: 14, bottom: 14, gap: 8 }}>
          {v.publisher ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Avatar uri={v.publisher.avatarUrl} handle={v.publisher.handle} size={32} ring={false} label={`${v.publisher.displayName}'s photo`} />
              <AppText variant="bodyStrong" numberOfLines={1} style={{ color: theme.colors.onGradient, flexShrink: 1 }}>
                @{v.publisher.handle}
              </AppText>
            </View>
          ) : null}
          {v.title ? (
            <AppText variant="heading" numberOfLines={2} style={{ color: theme.colors.onGradient }}>
              {v.title}
            </AppText>
          ) : null}
          {v.viewsCount !== null ? (
            <View style={{ flexDirection: "row" }}>
              <MediaPill icon="eye-outline" label={`${compactCount(v.viewsCount)} views`} />
            </View>
          ) : null}
        </View>
        {playsItself ? null : (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
            <GlassSurface dark style={{ width: 58, height: 58, borderRadius: 29, alignItems: "center", justifyContent: "center" }}>
              <Icon name="play" size={26} color={theme.colors.onGradient} />
            </GlassSurface>
          </View>
        )}
      </View>
    </Pressable>
  );
});

/** One grid card: a 4:5 thumbnail (every card the same shape), views and length on it, who posted it under it. */
export const VideoCard = memo(function VideoCard({ v, width, trending }: { v: DiscoverVideo; width: number; trending?: boolean }) {
  const { theme } = useTheme();
  const tap = useVideoTap(v);
  const dur = durationLabel(v.durationSec);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${v.title || "Video"}${v.publisher ? ` by @${v.publisher.handle}` : ""}`} onPressIn={tap.onPressIn} onPress={tap.onPress} style={[{ width, gap: 6 }]}>
      {({ pressed }) => (
        <>
          <View style={{ width, height: Math.round(width * 1.25), borderRadius: theme.radius.md, overflow: "hidden", backgroundColor: theme.colors.fill, transform: [{ scale: pressed ? 0.97 : 1 }] }}>
            <Thumb v={v} style={StyleSheet.absoluteFill} />
            <LinearGradient colors={[theme.colors.transparent, theme.colors.mediaScrim]} locations={[0.6, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
            <View style={{ position: "absolute", top: 8, left: 8, right: 8, flexDirection: "row", justifyContent: "space-between" }}>
              {trending ? <MediaPill icon="flame" label="Trending" tint={theme.colors.gradient[2]} /> : <View />}
              {dur ? <MediaPill label={dur} /> : null}
            </View>
            {v.viewsCount !== null ? (
              <View style={{ position: "absolute", left: 8, bottom: 8, flexDirection: "row", alignItems: "center", gap: 3 }}>
                <Icon name="play" size={12} color={theme.colors.onGradient} />
                <AppText variant="caption" style={{ color: theme.colors.onGradient, fontWeight: "700" }}>
                  {compactCount(v.viewsCount)}
                </AppText>
              </View>
            ) : null}
          </View>
          {v.publisher ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Avatar uri={v.publisher.avatarUrl} handle={v.publisher.handle} size={22} ring={false} label={`${v.publisher.displayName}'s photo`} />
              <AppText variant="caption" numberOfLines={1} style={{ flex: 1, fontWeight: "600", color: theme.colors.text }}>
                @{v.publisher.handle}
              </AppText>
            </View>
          ) : null}
          {v.title ? (
            <AppText variant="caption" tone="secondary" numberOfLines={2} style={{ marginTop: -2 }}>
              {v.title}
            </AppText>
          ) : null}
        </>
      )}
    </Pressable>
  );
});

/** Two cards side by side — one row of the virtualized grid. */
export function VideoPair({ row, trendingIds }: { row: DiscoverVideo[]; trendingIds?: ReadonlySet<string> }) {
  const { width } = useWindowDimensions();
  const w = Math.floor((width - SIDE * 2 - GAP) / 2);
  return (
    <View style={{ flexDirection: "row", gap: GAP, paddingHorizontal: SIDE, marginBottom: 16 }}>
      {row.map((v) => (
        <VideoCard key={v.id} v={v} width={w} trending={trendingIds?.has(v.id)} />
      ))}
    </View>
  );
}

/** A sideways rail of smaller video cards ("Popular this week"). */
export function VideoRail({ videos }: { videos: DiscoverVideo[] }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: GAP, paddingHorizontal: SIDE }}>
      {videos.map((v) => (
        <VideoCard key={v.id} v={v} width={132} />
      ))}
    </ScrollView>
  );
}

/** A compact creator card: photo, name and tick, why (mutual friends, followers), and the friend button. */
export const CreatorCard = memo(function CreatorCard({ p, state, busy, onAction }: { p: PersonCard; state: FriendshipState; busy: boolean; onAction(a: "request" | "cancel" | "accept"): void }) {
  const { theme } = useTheme();
  const router = useRouter();
  const b = buttonFor(state);
  const why = p.reason ?? (p.followersCount ? `${compactCount(p.followersCount)} followers` : `@${p.handle}`);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${p.displayName}, @${p.handle}`} onPress={() => router.push({ pathname: "/u/[handle]", params: { handle: p.handle } })} style={pressScale}>
      <View style={{ width: 128, padding: 10, gap: 4, alignItems: "center", borderRadius: theme.radius.lg, backgroundColor: theme.colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.colors.border }}>
        <Avatar uri={p.avatarUrl} size={56} ring={false} label={`${p.displayName}'s photo`} />
        <View style={{ flexDirection: "row", alignItems: "center", gap: 3, maxWidth: "100%" }}>
          <AppText variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1, fontSize: 14 }}>
            {p.displayName}
          </AppText>
          {p.isVerified ? <Icon name="checkmark-circle" size={13} color={theme.colors.brand} /> : null}
        </View>
        <AppText variant="caption" tone="secondary" numberOfLines={1}>
          {why}
        </AppText>
        {b.action || state === "friends" ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${b.label}: ${p.displayName}`}
            disabled={!b.action || busy}
            onPress={() => b.action && onAction(b.action)}
            style={({ pressed }) => ({ alignSelf: "stretch", height: 30, marginTop: 4, borderRadius: theme.radius.pill, alignItems: "center", justifyContent: "center", backgroundColor: b.quiet ? theme.colors.fill : theme.colors.accentInk, opacity: busy ? 0.5 : pressed ? 0.8 : 1 })}
          >
            {busy ? <ActivityIndicator size="small" color={b.quiet ? theme.colors.text : theme.colors.onGradient} /> : <AppText variant="caption" style={{ fontWeight: "700", color: b.quiet ? theme.colors.text : theme.colors.onGradient }}>{b.label}</AppText>}
          </Pressable>
        ) : null}
      </View>
    </Pressable>
  );
});

/** A trending topic: its cover, the tag, and its exact post count. */
export function TopicChip({ t, onPress }: { t: ExploreTopic; onPress(): void }) {
  const { theme } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${topicLabel(t)}, ${t.postCount} posts`} onPress={onPress} style={pressScale}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 4, paddingRight: 14, height: 44, borderRadius: theme.radius.pill, backgroundColor: theme.colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.colors.border }}>
        {t.thumbnailUrl ? (
          <Image source={{ uri: t.thumbnailUrl }} style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: theme.colors.fill }} />
        ) : (
          <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: theme.colors.accentSoft, alignItems: "center", justifyContent: "center" }}>
            <Icon name={t.source === "hashtag" ? "pricetag-outline" : "grid-outline"} size={16} color={theme.colors.accentInk} />
          </View>
        )}
        <View>
          <AppText variant="bodyStrong" style={{ fontSize: 14 }}>
            {topicLabel(t)}
          </AppText>
          <AppText variant="caption" tone="secondary" style={{ fontSize: 11 }}>
            {t.postCount === 1 ? "1 post" : `${compactCount(t.postCount)} posts`}
          </AppText>
        </View>
      </View>
    </Pressable>
  );
}

/** For You · Videos · People · Popular · Following. The selected one is Frenz purple glass. */
export function CategoryBar<K extends string = ExploreCategory>({ value, options, onChange }: { value: K; options: { key: K; label: string }[]; onChange(c: K): void }) {
  const { theme } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: SIDE }} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable key={o.key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => onChange(o.key)} style={pressScale}>
            {on ? (
              <View style={{ height: 38, paddingHorizontal: 16, borderRadius: theme.radius.pill, backgroundColor: theme.colors.accentInk, alignItems: "center", justifyContent: "center" }}>
                <AppText variant="bodyStrong" style={{ fontSize: 14, color: theme.colors.onGradient }}>
                  {o.label}
                </AppText>
              </View>
            ) : (
              <GlassSurface interactive style={{ height: 38, paddingHorizontal: 16, borderRadius: theme.radius.pill, alignItems: "center", justifyContent: "center" }}>
                <AppText variant="bodyStrong" style={{ fontSize: 14 }}>
                  {o.label}
                </AppText>
              </GlassSurface>
            )}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** A section's heading, with an optional line under it and an action on the right. */
export function SectionTitle({ title, sub, action }: { title: string; sub?: string | null; action?: { label: string; onPress(): void } }) {
  const { theme } = useTheme();
  return (
    <View style={{ paddingHorizontal: SIDE, flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="title">{title}</AppText>
        {sub ? (
          <AppText variant="caption" tone="secondary">
            {sub}
          </AppText>
        ) : null}
      </View>
      {action ? (
        <Pressable accessibilityRole="button" onPress={action.onPress} hitSlop={8}>
          <AppText variant="bodyStrong" style={{ color: theme.colors.accentInk, fontSize: 14 }}>
            {action.label}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

/** Grey shapes in the layout's own geometry while the first load runs, softly pulsing. */
export function DiscoverSkeleton({ featured = true }: { featured?: boolean }) {
  const { theme } = useTheme();
  const { width } = useWindowDimensions();
  const [pulse] = useState(() => new Animated.Value(0.55));
  useEffect(() => {
    const loop = Animated.loop(Animated.sequence([Animated.timing(pulse, { toValue: 1, duration: 650, useNativeDriver: true }), Animated.timing(pulse, { toValue: 0.55, duration: 650, useNativeDriver: true })]));
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  const w = Math.floor((width - SIDE * 2 - GAP) / 2);
  const box = { backgroundColor: theme.colors.fill, borderRadius: theme.radius.md };
  return (
    <Animated.View accessibilityLabel="Loading" style={{ opacity: pulse, gap: 16, paddingHorizontal: SIDE }}>
      {featured ? <View style={[box, { width: width - SIDE * 2, height: Math.round((width - SIDE * 2) * 1.12), borderRadius: theme.radius.lg }]} /> : null}
      {[0, 1].map((r) => (
        <View key={r} style={{ flexDirection: "row", gap: GAP }}>
          <View style={[box, { width: w, height: Math.round(w * 1.25) }]} />
          <View style={[box, { width: w, height: Math.round(w * 1.25) }]} />
        </View>
      ))}
    </Animated.View>
  );
}
