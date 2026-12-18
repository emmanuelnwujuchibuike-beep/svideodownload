/**
 * The story viewer (owner 2026-12-18: "when I click on the ring it plays the story, with the story viewer instant
 * play, and next to prefetch so they never load while watching"). Opened from a ring in the feed's rail
 * (features/stories/StoriesRail.tsx) and walks through the rings in the rail's order.
 *
 * Instant: the pictures of the next STORY_PREFETCH_AHEAD stories are fetched ahead, and the videos among the story on
 * screen and the next two each have a player made, loaded and parked at the start, so stepping on is a cut, not a
 * load (the same way the Private History viewer does it). Only the story on screen has a view and plays.
 *
 * Tap the right side for the next story, the left for the one before; hold to pause; swipe down or ✕ to close.
 * A view is recorded on the website's POST /api/stories/:id/views; the ring turns grey only when it was recorded.
 */
import type { StoryRing, StoryRingItem } from "@frenzsave/sdk";
import { useEventListener } from "expo";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useVideoPlayer, VideoView, type VideoPlayer } from "expo-video";
import { useEffect, useMemo, useState } from "react";
import { Animated, Easing, Image, PanResponder, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/auth/AuthProvider";
import { GlassButton } from "@/components/Glass";
import { AppText } from "@/components/ui";
import { ahead, firstUnseen, step, STORY_IMAGE_MS, storyAge, type StorySpot } from "@/features/stories/story-rules";
import { markStorySeen } from "@/features/stories/story-store";
import { takeStoryQueue } from "@/features/stories/viewer-queue";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

const spotKey = (s: StorySpot) => `${s.ring}:${s.item}`;

/** One story video's player: made for the story on screen and the next two, so moving on never waits for a load. */
function StoryVideo({ item, active, paused, onProgress, onEnd }: { item: StoryRingItem; active: boolean; paused: boolean; onProgress(p: number): void; onEnd(): void }) {
  const player = useVideoPlayer({ uri: item.mediaUrl, useCaching: true }, (p) => {
    p.loop = false;
    p.timeUpdateEventInterval = 0.1;
  });
  useEffect(() => {
    if (!active) rewind(player);
    else if (paused) player.pause();
    else player.play();
  }, [player, active, paused]);
  useEventListener(player, "timeUpdate", ({ currentTime }) => {
    const d = player.duration;
    if (active && d > 0) onProgress(Math.min(1, currentTime / d));
  });
  useEventListener(player, "playToEnd", () => active && onEnd());
  if (!active) return null;
  return (
    <>
      {item.thumbnailUrl ? <Image source={{ uri: item.thumbnailUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} allowsPictureInPicture={false} />
    </>
  );
}

function rewind(player: VideoPlayer) {
  player.pause();
  player.currentTime = 0;
}

/** A picture's timer: it fills the bar over STORY_IMAGE_MS, stops while held, then moves on. */
function useImageTimer(on: boolean, paused: boolean, key: string, onProgress: (p: number) => void, onEnd: () => void) {
  const [value] = useState(() => new Animated.Value(0));
  useEffect(() => {
    value.setValue(0);
  }, [key, value]);
  useEffect(() => {
    if (!on || paused) return;
    const id = value.addListener(({ value: v }) => onProgress(v));
    // continue from where a hold stopped it
    let from = 0;
    value.stopAnimation((v) => (from = v));
    const anim = Animated.timing(value, { toValue: 1, duration: Math.max(1, STORY_IMAGE_MS * (1 - from)), easing: Easing.linear, useNativeDriver: false });
    anim.start(({ finished }) => finished && onEnd());
    return () => {
      anim.stop();
      value.removeListener(id);
    };
    // onProgress / onEnd are fresh each render; the timer restarts only for a new story or a pause
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, paused, key, value]);
}

export default function StoryViewer() {
  const router = useRouter();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const auth = useAuth();
  const myId = auth.session?.user.id ?? null;
  const { user } = useLocalSearchParams<{ user: string }>();
  const [rings] = useState<StoryRing[]>(() => takeStoryQueue());
  const [at, setAt] = useState<StorySpot | null>(() => {
    const ring = rings.findIndex((r) => r.userId === String(user));
    return ring < 0 ? null : { ring, item: firstUnseen(rings[ring]!) };
  });
  const [progress, setProgress] = useState(0);
  const [held, setHeld] = useState(false);

  const close = () => (router.canGoBack() ? router.back() : router.navigate("/"));
  const go = (dir: 1 | -1) => {
    if (!at) return;
    const next = step(rings, at, dir);
    if (next) {
      setProgress(0);
      setAt(next);
    } else if (dir === 1) close();
    else setProgress(0);
  };

  const ring = at ? rings[at.ring] : undefined;
  const item = at && ring ? ring.stories[at.item] : undefined;
  const isVideo = item?.mediaKind === "video";
  const key = at ? spotKey(at) : "none";

  // the next stories, fetched before you reach them: pictures into the image cache, videos into parked players
  const next = useMemo(() => (at ? ahead(rings, at) : []), [rings, at]);
  useEffect(() => {
    for (const s of next) {
      const it = rings[s.ring]?.stories[s.item];
      const pic = it ? (it.mediaKind === "image" ? it.mediaUrl : it.thumbnailUrl) : null;
      if (pic) void Image.prefetch(pic).catch(() => undefined);
    }
  }, [next, rings]);
  const videoSpots = useMemo(() => (at ? [at, ...next.slice(0, 2)] : []).filter((s) => rings[s.ring]?.stories[s.item]?.mediaKind === "video"), [at, next, rings]);

  // a view, recorded once per story (never your own); the ring greys only when the server kept it
  useEffect(() => {
    if (!item || !ring || ring.userId === myId || item.seen) return;
    let live = true;
    getApi()
      .viewStory(item.id)
      .then((r) => live && r.recorded && markStorySeen(item.id), () => undefined);
    return () => {
      live = false;
    };
  }, [item, ring, myId]);

  useImageTimer(!!item && !isVideo, held, key, setProgress, () => go(1));

  // swipe down to close; the gesture is made once and reads the latest close through a counter
  const [closes, setCloses] = useState(0);
  useEffect(() => {
    if (closes) close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closes]);
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => g.dy > 12 && Math.abs(g.dy) > Math.abs(g.dx) * 1.5,
      onPanResponderRelease: (_e, g) => {
        if (g.dy > 90) setCloses((n) => n + 1);
      },
    }),
  );

  if (!ring || !item || !at) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.mediaInk, alignItems: "center", justifyContent: "center", gap: theme.spacing.md }}>
        <AppText style={{ color: theme.colors.onMedia }}>This story isn&apos;t available any more.</AppText>
        <GlassButton icon="close" dark accessibilityLabel="Close" onPress={close} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.mediaInk }} {...pan.panHandlers}>
      {/* the picture on screen (already in the cache: it was fetched while the story before played) */}
      {!isVideo ? <Image source={{ uri: item.mediaUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityLabel={item.caption ?? `${ring.displayName}'s story`} /> : null}
      {videoSpots.map((s) => {
        const it = rings[s.ring]!.stories[s.item]!;
        const active = spotKey(s) === key;
        return <StoryVideo key={it.id} item={it} active={active} paused={held} onProgress={active ? setProgress : () => undefined} onEnd={() => go(1)} />;
      })}

      {/* left third: back; the rest: next; hold anywhere: pause */}
      <View style={[StyleSheet.absoluteFill, { flexDirection: "row" }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Previous story" style={{ flex: 1 }} onPress={() => go(-1)} onLongPress={() => setHeld(true)} onPressOut={() => setHeld(false)} delayLongPress={180} />
        <Pressable accessibilityRole="button" accessibilityLabel="Next story" style={{ flex: 2 }} onPress={() => go(1)} onLongPress={() => setHeld(true)} onPressOut={() => setHeld(false)} delayLongPress={180} />
      </View>

      <View pointerEvents="box-none" style={{ position: "absolute", top: insets.top + 8, left: 10, right: 10, gap: 10 }}>
        <View style={{ flexDirection: "row", gap: 4 }}>
          {ring.stories.map((s, i) => (
            <View key={s.id} style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: theme.colors.onMediaMuted, opacity: 0.45, overflow: "hidden" }}>
              <View style={{ width: `${(i < at.item ? 1 : i === at.item ? progress : 0) * 100}%`, height: "100%", backgroundColor: theme.colors.onMedia }} />
            </View>
          ))}
        </View>
        <View pointerEvents="box-none" style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          {ring.avatarUrl ? <Image source={{ uri: ring.avatarUrl }} style={{ width: 34, height: 34, borderRadius: 17 }} /> : null}
          <AppText variant="bodyStrong" numberOfLines={1} style={{ color: theme.colors.onMedia, flexShrink: 1 }}>
            {ring.userId === myId ? "Your story" : ring.displayName || ring.handle}
          </AppText>
          <AppText variant="caption" style={{ color: theme.colors.onMediaMuted }}>
            {storyAge(item.createdAt)}
          </AppText>
          <View style={{ flex: 1 }} />
          <GlassButton icon="close" dark accessibilityLabel="Close" onPress={close} />
        </View>
      </View>

      {item.caption ? (
        <View pointerEvents="none" style={{ position: "absolute", left: 16, right: 16, bottom: insets.bottom + 24 }}>
          <AppText style={{ color: theme.colors.onMedia, textAlign: "center", textShadowColor: theme.colors.mediaScrim, textShadowRadius: 6 }}>{item.caption}</AppText>
        </View>
      ) : null}
    </View>
  );
}
