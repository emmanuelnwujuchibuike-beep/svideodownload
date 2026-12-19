/**
 * Explore 2.0's pieces (owner brief, 2026-12-18): the featured video, the two-column video cards, the creator cards,
 * topic chips, the category bar and the loading skeletons. Thumbnails stay the hero: glass is only on the floating
 * pills over a picture and on the selected controls, never on every card. Every number is the server's own.
 */
import type { ExploreTopic, FriendshipState, PersonCard, StoryRing } from "@frenzsave/sdk";
import { LinearGradient } from "expo-linear-gradient";
import { useIsFocused, useRouter } from "expo-router";
import { VideoView, type VideoPlayer } from "expo-video";
import { memo, useEffect, useState } from "react";
import { ActivityIndicator, Animated, Image, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from "react-native";

import { GlassSurface } from "@/components/Glass";
import { AppText, Avatar, Icon } from "@/components/ui";
import { buttonFor } from "@/features/explore/friend-state";
import { MatureCover } from "@/features/mature/MatureCover";
import { compactCount } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

import { durationLabel, topicLabel, type DiscoverVideo, type ExploreCategory } from "./discover";
import { useIsPreviewing } from "./autoplay";
import { setWatchQueue, useWatchList } from "./watch-queue";
import { openStories } from "@/features/stories/viewer-queue";
import { ringSeen } from "@/features/stories/story-rules";
import { holders, holdPlayer, letGoPlayer, onPlayer, warmPlayer } from "@/features/video/player-pool";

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
export const GAP = 12;
/** The design's shapes (owner 2026-12-19): the featured card 398 × 282, a grid card 193 × 196. */
export const FEATURED_RATIO = 282 / 398;
export const CARD_RATIO = 196 / 193;

/** Subtle press feedback for a card. */
const pressScale = ({ pressed }: { pressed: boolean }) => ({ transform: [{ scale: pressed ? 0.97 : 1 }], opacity: pressed ? 0.92 : 1 });

/** A glass pill over a picture: views, a duration, "Trending". */
export function MediaPill({ icon, label, tint }: { icon?: React.ComponentProps<typeof Icon>["name"]; label: string; tint?: string }) {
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
  onPlayer(player, (p) => {
    p.muted = true;
    p.loop = true;
    if (on) p.play();
    else p.pause();
  });
}

/**
 * The featured video plays by itself, silent, as soon as Explore is on screen (owner 2026-12-19: "This bold view in
 * explore should auto play after landing, and open instant on click like it already does").
 *
 * It plays on the watch page's POOLED player (features/video/player-pool.ts), not one of its own (owner 2026-12-19:
 * "Tapping on the top #1 on Frenz in explore page delays to play the video"). With its own player, a tap opened the
 * watch page on a second, cold player for the same file, which fetched it again from the start; now the tap hands
 * over the player that is already playing, and the watch page simply turns the sound on. When Explore leaves the
 * screen it pauses the preview only if no other page took the player over. A mature video the viewer hasn't turned
 * on never plays: nothing of it was sent.
 */
function FeaturedPreview({ uri }: { uri: string }) {
  const focused = useIsFocused();
  const [player] = useState(() => warmPlayer(uri));
  const [framed, setFramed] = useState(false);
  useEffect(() => {
    holdPlayer(uri);
    return () => letGoPlayer(uri);
  }, [uri]);
  useEffect(() => {
    if (focused) return previewOn(player, true);
    // the watch page mounts in the same moment Explore blurs: look once it has had time to take the player
    const t = setTimeout(() => {
      if (holders(uri) <= 1) previewOn(player, false);
    }, HANDOVER_MS);
    return () => clearTimeout(t);
  }, [player, focused, uri]);
  return <VideoView player={player} style={[StyleSheet.absoluteFill, { opacity: framed ? 1 : 0 }]} contentFit="cover" nativeControls={false} allowsPictureInPicture={false} onFirstFrameRender={() => setFramed(true)} />;
}

/** How long Explore waits, after it leaves the screen, before pausing a preview no other page took over. */
const HANDOVER_MS = 400;

/**
 * A grid card's silent preview, while it is the card's turn (features/explore/autoplay.ts: one card at a time, in
 * order). It plays on the pooled player, so a tap on a playing card opens it already loaded; when the turn passes the
 * view goes and the pool pauses the player unless the watch page took it.
 */
function GridPreview({ uri }: { uri: string }) {
  const [player] = useState(() => warmPlayer(uri));
  const [framed, setFramed] = useState(false);
  useEffect(() => {
    holdPlayer(uri);
    previewOn(player, true);
    return () => letGoPlayer(uri);
  }, [player, uri]);
  return <VideoView player={player} style={[StyleSheet.absoluteFill, { opacity: framed ? 1 : 0 }]} contentFit="cover" nativeControls={false} allowsPictureInPicture={false} onFirstFrameRender={() => setFramed(true)} />;
}

/** The card's picture, and its preview on its turn. */
function CardMedia({ v }: { v: DiscoverVideo }) {
  const previewing = useIsPreviewing(v.id);
  return (
    <>
      <Thumb v={v} style={StyleSheet.absoluteFill} />
      {previewing && v.mediaUrl && !v.covered ? <GridPreview key={v.mediaUrl} uri={v.mediaUrl} /> : null}
    </>
  );
}

/** A solid white pill over a picture, violet words: the rank ("#2") or the featured label (owner design 2026-12-19). */
function RankPill({ label, big }: { label: string; big?: boolean }) {
  const { theme } = useTheme();
  return (
    <View style={{ minWidth: 32, height: 32, paddingHorizontal: big ? 13 : 9, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.surface }}>
      <AppText variant="bodyStrong" style={{ color: theme.colors.accentInk, fontSize: big ? 13.5 : 15, fontFamily: theme.typography.button.fontFamily }}>
        {label}
      </AppText>
    </View>
  );
}

/**
 * The featured video (owner design 2026-12-19): a wide card, "#1 on Frenz" — it is the first in the server's trending
 * order, so the Trending grid under it starts at #2 — the title large, who posted it and its views on one line, and a
 * white play button. It still plays by itself, silent (FeaturedPreview); a tap opens it at once.
 */
export const FeaturedVideo = memo(function FeaturedVideo({ v, trending }: { v: DiscoverVideo; trending: boolean }) {
  const { theme } = useTheme();
  const tap = useVideoTap(v);
  const { width } = useWindowDimensions();
  const w = width - SIDE * 2;
  const dur = durationLabel(v.durationSec);
  const playsItself = !!v.mediaUrl && !v.covered;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Featured video${v.title ? `: ${v.title}` : ""}`} onPressIn={tap.onPressIn} onPress={tap.onPress} style={pressScale}>
      <View style={{ width: w, height: Math.round(w * FEATURED_RATIO), borderRadius: theme.radius.xl, overflow: "hidden", backgroundColor: theme.colors.fill }}>
        <Thumb v={v} style={StyleSheet.absoluteFill} />
        {playsItself ? <FeaturedPreview key={v.mediaUrl!} uri={v.mediaUrl!} /> : null}
        <LinearGradient colors={[theme.colors.transparent, theme.colors.mediaScrim]} locations={[0.4, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
        <View style={{ position: "absolute", top: 14, left: 14, right: 14, flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
          {trending ? <RankPill label="#1 on Frenz" big /> : <View />}
          {dur ? <MediaPill label={dur} /> : null}
        </View>
        <View style={{ position: "absolute", left: 16, right: 16, bottom: 16, flexDirection: "row", alignItems: "flex-end", gap: 12 }}>
          <View style={{ flex: 1, gap: 8 }}>
            {v.title ? (
              <AppText numberOfLines={2} style={{ color: theme.colors.onGradient, fontFamily: theme.typography.largeTitle.fontFamily, fontSize: 22, lineHeight: 26, letterSpacing: -0.4 }}>
                {v.title}
              </AppText>
            ) : null}
            {v.publisher || v.viewsCount !== null ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                {v.publisher ? <Avatar uri={v.publisher.avatarUrl} handle={v.publisher.handle} size={26} ring={false} label={`${v.publisher.displayName}'s photo`} /> : null}
                {v.publisher ? (
                  <AppText variant="bodyStrong" numberOfLines={1} style={{ color: theme.colors.onGradient, fontSize: 14, flexShrink: 1 }}>
                    @{v.publisher.handle}
                  </AppText>
                ) : null}
                {v.viewsCount !== null ? (
                  <AppText variant="bodyStrong" style={{ color: theme.colors.onGradientMuted, fontSize: 14 }}>
                    {compactCount(v.viewsCount)} views
                  </AppText>
                ) : null}
              </View>
            ) : null}
          </View>
          <View pointerEvents="none" style={{ width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", paddingLeft: 3, backgroundColor: theme.colors.surface }}>
            <Icon name="play" size={24} color={theme.colors.accentInk} />
          </View>
        </View>
      </View>
    </Pressable>
  );
});

/**
 * One grid card (owner design 2026-12-19): a near-square thumbnail with soft corners, the rank on Trending ("#2"),
 * its views in a dark pill, and the title then @handle under it. Every number is the server's.
 */
export const VideoCard = memo(function VideoCard({ v, width, rank }: { v: DiscoverVideo; width: number; rank?: number }) {
  const { theme } = useTheme();
  const tap = useVideoTap(v);
  const dur = durationLabel(v.durationSec);
  const handle = v.publisher ? `@${v.publisher.handle}` : null;
  const headline = v.title || handle;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${rank ? `Number ${rank}. ` : ""}${v.title || "Video"}${handle ? ` by ${handle}` : ""}`} onPressIn={tap.onPressIn} onPress={tap.onPress} style={[{ width, gap: 9 }]}>
      {({ pressed }) => (
        <>
          <View style={{ width, height: Math.round(width * CARD_RATIO), borderRadius: theme.radius.xl, overflow: "hidden", backgroundColor: theme.colors.fill, transform: [{ scale: pressed ? 0.97 : 1 }] }}>
            <CardMedia v={v} />
            <View style={{ position: "absolute", top: 10, left: 10, right: 10, flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              {rank ? <RankPill label={`#${rank}`} /> : <View />}
              {dur ? <MediaPill label={dur} /> : null}
            </View>
            {v.viewsCount !== null ? (
              <View style={{ position: "absolute", left: 10, bottom: 10 }}>
                <MediaPill icon="eye-outline" label={compactCount(v.viewsCount)} />
              </View>
            ) : null}
          </View>
          {headline ? (
            <View style={{ gap: 2, paddingHorizontal: 4 }}>
              <AppText variant="bodyStrong" numberOfLines={1} style={{ fontSize: 15, lineHeight: 19 }}>
                {headline}
              </AppText>
              {v.title && handle ? (
                <AppText variant="caption" tone="secondary" numberOfLines={1}>
                  {handle}
                </AppText>
              ) : null}
            </View>
          ) : null}
        </>
      )}
    </Pressable>
  );
});

/** The tall card's shape (owner reference 2026-12-19, Snapchat's Stories grid): portrait, close together. */
export const TALL_RATIO = 1.48;
export const TALL_GAP = 6;
export const TALL_SIDE = 8;

/**
 * Explore's grid card, on every tab (owner 2026-12-19: the Following grid "for all the tabs"): a tall picture edge to
 * edge, who posted it and the title over a soft fade at the bottom, the views at the top — and on Trending, the
 * server's rank ("#2") top left. It plays on its turn like every grid card.
 */
export const TallCard = memo(function TallCard({ v, width, rank }: { v: DiscoverVideo; width: number; rank?: number }) {
  const { theme } = useTheme();
  const tap = useVideoTap(v);
  const name = v.publisher ? v.publisher.displayName || `@${v.publisher.handle}` : null;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${rank ? `Number ${rank}. ` : ""}${v.title || "Video"}${name ? ` by ${name}` : ""}`} onPressIn={tap.onPressIn} onPress={tap.onPress} style={pressScale}>
      <View style={{ width, height: Math.round(width * TALL_RATIO), borderRadius: 10, overflow: "hidden", backgroundColor: theme.colors.fill }}>
        <CardMedia v={v} />
        <LinearGradient colors={[theme.colors.transparent, theme.colors.mediaScrim]} locations={[0.55, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
        {rank ? (
          <View style={{ position: "absolute", top: 8, left: 8 }}>
            <RankPill label={`#${rank}`} />
          </View>
        ) : null}
        {v.viewsCount !== null ? (
          <View style={{ position: "absolute", top: 8, right: 8 }}>
            <MediaPill icon="eye-outline" label={compactCount(v.viewsCount)} />
          </View>
        ) : null}
        <View style={{ position: "absolute", left: 10, right: 10, bottom: 10, gap: 2 }}>
          {name ? (
            <AppText numberOfLines={1} style={{ color: theme.colors.onMedia, fontFamily: theme.typography.largeTitle.fontFamily, fontSize: 17, lineHeight: 21 }}>
              {name}
            </AppText>
          ) : null}
          {v.title ? (
            <AppText variant="caption" numberOfLines={1} style={{ color: theme.colors.onMediaMuted }}>
              {v.title}
            </AppText>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
});

/** Two tall cards side by side — a row of Explore's grid, on every tab. */
export function TallPair({ row, rankOf }: { row: DiscoverVideo[]; rankOf?: ReadonlyMap<string, number> }) {
  const { width } = useWindowDimensions();
  const w = Math.floor((width - TALL_SIDE * 2 - TALL_GAP) / 2);
  return (
    <View style={{ flexDirection: "row", gap: TALL_GAP, paddingHorizontal: TALL_SIDE, marginBottom: TALL_GAP }}>
      {row.map((v) => (
        <TallCard key={v.id} v={v} width={w} rank={rankOf?.get(v.id)} />
      ))}
    </View>
  );
}

/** A story's picture: its cover, else the photo itself (a video story with no cover shows the author's photo). */
function ringCover(r: StoryRing): string | null {
  const s = r.stories.find((x) => !x.seen) ?? r.stories[0];
  if (!s) return r.avatarUrl;
  return s.thumbnailUrl ?? (s.mediaKind === "image" ? s.mediaUrl : r.avatarUrl);
}

/**
 * Stories from people you follow who don't follow you back, under the search (owner 2026-12-19: "should be stories
 * from people they follow but they don't follow them back, their stories appear there in grid like Snapchat
 * discover"). Tall cards in a row you swipe through; an unwatched story has a violet ring on its author's face. A
 * tap opens the story viewer on that person, then the next.
 */
export function CreatorStories({ rings, myId }: { rings: StoryRing[]; myId: string | null }) {
  const router = useRouter();
  const { theme } = useTheme();
  const { width } = useWindowDimensions();
  if (!rings.length) return null;
  const w = Math.floor((width - SIDE - TALL_GAP * 2) / 2.35);
  return (
    <View style={{ gap: 10 }}>
      <View style={{ paddingHorizontal: SIDE }}>
        <AppText variant="heading">Stories</AppText>
        <AppText variant="caption" tone="secondary">
          From creators you follow
        </AppText>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: TALL_GAP, paddingHorizontal: SIDE }}>
        {rings.map((r) => {
          const cover = ringCover(r);
          const unseen = !ringSeen(r);
          return (
            <Pressable key={r.userId} accessibilityRole="button" accessibilityLabel={`${r.displayName}'s story${unseen ? ", new" : ""}`} onPress={() => openStories(router, rings, myId, r.userId)} style={pressScale}>
              <View style={{ width: w, height: Math.round(w * TALL_RATIO), borderRadius: 10, overflow: "hidden", backgroundColor: theme.colors.fill }}>
                {cover ? <Image source={{ uri: cover }} style={StyleSheet.absoluteFill} resizeMode="cover" fadeDuration={120} accessibilityIgnoresInvertColors /> : null}
                <LinearGradient colors={[theme.colors.transparent, theme.colors.mediaScrim]} locations={[0.5, 1]} style={StyleSheet.absoluteFill} pointerEvents="none" />
                <View style={{ position: "absolute", top: 8, left: 8, width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: unseen ? theme.colors.accent : theme.colors.onMediaMuted, alignItems: "center", justifyContent: "center" }}>
                  <Avatar uri={r.avatarUrl} size={30} ring={false} label={`${r.displayName}'s photo`} />
                </View>
                <AppText numberOfLines={2} style={{ position: "absolute", left: 10, right: 10, bottom: 10, color: theme.colors.onMedia, fontFamily: theme.typography.largeTitle.fontFamily, fontSize: 16, lineHeight: 20 }}>
                  {r.displayName}
                </AppText>
              </View>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/** Two cards side by side — one row of the virtualized grid. */
export function VideoPair({ row, rankOf }: { row: DiscoverVideo[]; rankOf?: ReadonlyMap<string, number> }) {
  const { width } = useWindowDimensions();
  const w = Math.floor((width - SIDE * 2 - GAP) / 2);
  return (
    <View style={{ flexDirection: "row", gap: GAP, paddingHorizontal: SIDE, marginBottom: 18 }}>
      {row.map((v) => (
        <VideoCard key={v.id} v={v} width={w} rank={rankOf?.get(v.id)} />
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
              <View style={{ height: 40, paddingHorizontal: 18, borderRadius: theme.radius.pill, backgroundColor: theme.colors.accent, alignItems: "center", justifyContent: "center" }}>
                <AppText variant="bodyStrong" style={{ fontSize: 15, color: theme.colors.onGradient }}>
                  {o.label}
                </AppText>
              </View>
            ) : (
              <GlassSurface interactive style={{ height: 40, paddingHorizontal: 18, borderRadius: theme.radius.pill, alignItems: "center", justifyContent: "center" }}>
                <AppText variant="bodyStrong" style={{ fontSize: 15 }}>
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
        <AppText variant="title" style={{ fontSize: 22, lineHeight: 28 }}>
          {title}
        </AppText>
        {sub ? (
          <AppText variant="caption" tone="secondary">
            {sub}
          </AppText>
        ) : null}
      </View>
      {action ? (
        <Pressable accessibilityRole="button" onPress={action.onPress} hitSlop={8}>
          <AppText variant="bodyStrong" style={{ color: theme.colors.accentInk, fontSize: 15, fontFamily: theme.typography.button.fontFamily }}>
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
  // the grid's own tall cards, the same size and gaps as TallPair — so nothing moves when the videos arrive
  const w = Math.floor((width - TALL_SIDE * 2 - TALL_GAP) / 2);
  const box = { backgroundColor: theme.colors.fill, borderRadius: theme.radius.md };
  return (
    <Animated.View accessibilityLabel="Loading" style={{ opacity: pulse, gap: 16 }}>
      {featured ? <View style={[box, { marginHorizontal: SIDE, width: width - SIDE * 2, height: Math.round((width - SIDE * 2) * FEATURED_RATIO), borderRadius: theme.radius.xl }]} /> : null}
      <View style={{ gap: TALL_GAP, paddingHorizontal: TALL_SIDE }}>
        {[0, 1].map((r) => (
          <View key={r} style={{ flexDirection: "row", gap: TALL_GAP }}>
            <View style={[box, { width: w, height: Math.round(w * TALL_RATIO), borderRadius: 10 }]} />
            <View style={[box, { width: w, height: Math.round(w * TALL_RATIO), borderRadius: 10 }]} />
          </View>
        ))}
      </View>
    </Animated.View>
  );
}
