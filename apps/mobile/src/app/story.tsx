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
 *
 * The foot is the website's (owner 2026-12-19: "Stories and reels lacks a lot, the viewer, the comment sheet at the
 * bottom, the gift and all from the website"):
 *   someone else's story  quick reactions (Love it · Fire · Wow), then "Reply to Ada…" with the gift button inside it,
 *                         the heart, and Send while typing. A reply is a DM to the author (POST /api/stories/reply);
 *                         a reaction is counted for their "Seen by". A gift lands in the 1:1 chat with the author,
 *                         found or created only on Send (POST /api/stories/:id/gift-conversation).
 *   your own story        "Seen by" — the real viewer count, three faces and the first names — opening the list
 *                         (GET /api/stories/:id/views, the author only); ••• for Allow replies and Delete.
 * The story holds still while you type or a sheet is up. The author's name opens their profile; a video has a sound
 * button.
 */
import { FrenzsaveError, type StoryRing, type StoryRingItem, type StoryViewers } from "@frenzsave/sdk";
import { randomUUID } from "expo-crypto";
import { useEventListener } from "expo";
import { useLocalSearchParams, useRouter } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { useVideoPlayer, VideoView, type VideoPlayer } from "expo-video";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, Animated, Easing, Image, Keyboard, PanResponder, Pressable, ScrollView, StyleSheet, Switch, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/auth/AuthProvider";
import { GlassButton } from "@/components/Glass";
import { Sheet, SheetRow, useKeyboardHeight } from "@/components/Sheet";
import { AppText, Avatar, Icon } from "@/components/ui";
import { REPORT_REASONS } from "@/features/chat/options-spec";
import { GiftSheet } from "@/features/gift/GiftSheet";
import {
  ahead,
  firstUnseen,
  isSingleEmoji,
  QUICK_REACTIONS,
  REPLY_MAX,
  repliesOpen,
  replyName,
  step,
  STORY_IMAGE_MS,
  storyAge,
  viewersCount,
  viewersLine,
  withoutStory,
  type StorySpot,
} from "@/features/stories/story-rules";
import { dropStory, markStorySeen } from "@/features/stories/story-store";
import { choose } from "@/lib/choose";
import { takeStoryQueue } from "@/features/stories/viewer-queue";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

const spotKey = (s: StorySpot) => `${s.ring}:${s.item}`;

/** The band under the story kept for the reply pill / seen-by bar, so they never sit on the picture. */
const STAGE_FOOT = 72;

/** One story video's player: made for the story on screen and the next two, so moving on never waits for a load. */
function StoryVideo({ item, active, paused, muted, onProgress, onEnd }: { item: StoryRingItem; active: boolean; paused: boolean; muted: boolean; onProgress(p: number): void; onEnd(): void }) {
  const player = useVideoPlayer({ uri: item.mediaUrl, useCaching: true }, (p) => {
    p.loop = false;
    p.timeUpdateEventInterval = 0.1;
  });
  useEffect(() => {
    if (!active) rewind(player);
    else if (paused) player.pause();
    else player.play();
  }, [player, active, paused]);
  useEffect(() => {
    muteOn(player, muted);
  }, [player, muted]);
  useEventListener(player, "timeUpdate", ({ currentTime }) => {
    const d = player.duration;
    if (active && d > 0) onProgress(Math.min(1, currentTime / d));
  });
  useEventListener(player, "playToEnd", () => active && onEnd());
  if (!active) return null;
  return (
    <>
      {item.thumbnailUrl ? <Image source={{ uri: item.thumbnailUrl }} style={StyleSheet.absoluteFill} resizeMode="contain" /> : null}
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} allowsPictureInPicture={false} />
    </>
  );
}

function muteOn(player: VideoPlayer, muted: boolean) {
  player.muted = muted;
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
  const [rings, setRings] = useState<StoryRing[]>(() => takeStoryQueue());
  const [at, setAt] = useState<StorySpot | null>(() => {
    const ring = rings.findIndex((r) => r.userId === String(user));
    return ring < 0 ? null : { ring, item: firstUnseen(rings[ring]!) };
  });
  const [progress, setProgress] = useState(0);
  const [held, setHeld] = useState(false);
  const [typing, setTyping] = useState(false);
  const [sheet, setSheet] = useState<null | "gift" | "viewers" | "options">(null);
  const [muted, setMuted] = useState(false);
  const [rise, setRise] = useState<{ id: number; emoji: string } | null>(null);
  // the author's "Allow replies", changed here before the rings are fetched again
  const [repliesSet, setRepliesSet] = useState<Record<string, boolean>>({});
  const paused = held || typing || sheet !== null;

  const close = () => (router.canGoBack() ? router.back() : router.navigate("/"));
  const go = (dir: 1 | -1) => {
    if (!at) return;
    // a tap while typing a reply only puts the keyboard away
    if (typing) return Keyboard.dismiss();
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
  const isOwn = !!ring && ring.userId === myId;
  const key = at ? spotKey(at) : "none";
  const allowReplies = item ? (repliesSet[item.id] ?? repliesOpen(item)) : false;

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

  // your own story: who saw it (the author's list only — the route refuses anyone else)
  const viewers = useStoryViewers(isOwn && item ? item.id : null);

  useImageTimer(!!item && !isVideo, paused, key, setProgress, () => go(1));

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

  const openAuthor = () => {
    if (!ring?.handle) return;
    router.push({ pathname: "/u/[handle]", params: { handle: ring.handle } });
  };

  const playRise = (emoji: string) => setRise((r) => ({ id: (r?.id ?? 0) + 1, emoji }));

  const react = (emoji: string) => {
    if (!ring || !item) return;
    playRise(emoji);
    void getApi()
      .replyToStory(ring.userId, emoji, { storyId: item.id, reaction: true, clientId: randomUUID() })
      .catch(() => undefined);
  };

  const toggleReplies = () => {
    if (!item) return;
    const want = !allowReplies;
    setRepliesSet((m) => ({ ...m, [item.id]: want }));
    void getApi()
      .setStoryAllowReplies(item.id, want)
      .catch((e: unknown) => {
        setRepliesSet((m) => ({ ...m, [item.id]: !want }));
        Alert.alert("Not saved", errText(e, "Try again."));
      });
  };

  const removeStory = () => {
    if (!item || !at) return;
    const id = item.id;
    Alert.alert("Delete this story?", "It leaves everyone's stories straight away.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () =>
          void getApi()
            .deleteStory(id)
            .then(
              () => {
                setSheet(null);
                dropStory(id);
                const left = withoutStory(rings, id);
                // stay on the same author when they have more; otherwise close
                const r = left.findIndex((x) => x.userId === ring?.userId);
                if (r < 0) return close();
                setRings(left);
                setProgress(0);
                setAt({ ring: r, item: Math.min(at.item, left[r]!.stories.length - 1) });
              },
              (e: unknown) => Alert.alert("Not deleted", errText(e, "Try again.")),
            ),
      },
    ]);
  };

  const report = () => {
    if (!ring) return;
    setSheet(null);
    choose(
      `Report ${ring.displayName || ring.handle}`,
      REPORT_REASONS.map((reason) => ({
        label: reason,
        run: () =>
          void getApi()
            .report("user", ring.userId, reason)
            .then(
              () => Alert.alert("Reported", "Thanks — our team will review it."),
              (e: unknown) => Alert.alert("Not sent", errText(e, "Try again.")),
            ),
      })),
    );
  };

  if (!ring || !item || !at) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.mediaInk, alignItems: "center", justifyContent: "center", gap: theme.spacing.md }}>
        <AppText style={{ color: theme.colors.onMedia }}>This story isn&apos;t available any more.</AppText>
        <GlassButton icon="close" dark accessibilityLabel="Close" onPress={close} />
      </View>
    );
  }

  const showReactions = !isOwn && allowReplies && !typing && !held;
  const footRoom = isOwn ? 76 : 70;

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.mediaInk }} {...pan.panHandlers}>
      {/* The stage: the story sits above the reply / reaction band, whole and never cropped (owner, 2026-12-19: "the
          bottom needs to be occupied with comment and reaction sheet so the video pushes up"). */}
      <View testID="story-stage" style={{ position: "absolute", left: 0, right: 0, top: insets.top, bottom: insets.bottom + STAGE_FOOT, borderRadius: theme.radius.lg, overflow: "hidden", backgroundColor: theme.colors.mediaInk }}>
        {/* the picture on screen (already in the cache: it was fetched while the story before played) */}
        {!isVideo ? <Image source={{ uri: item.mediaUrl }} style={StyleSheet.absoluteFill} resizeMode="contain" accessibilityLabel={item.caption ?? `${ring.displayName}'s story`} /> : null}
        {videoSpots.map((s) => {
          const it = rings[s.ring]!.stories[s.item]!;
          const active = spotKey(s) === key;
          return <StoryVideo key={it.id} item={it} active={active} paused={paused} muted={muted} onProgress={active ? setProgress : () => undefined} onEnd={() => go(1)} />;
        })}
      </View>

      {/* left third: back; the rest: next; hold anywhere: pause */}
      <View style={[StyleSheet.absoluteFill, { flexDirection: "row" }]}>
        <Pressable accessibilityRole="button" accessibilityLabel="Previous story" style={{ flex: 1 }} onPress={() => go(-1)} onLongPress={() => setHeld(true)} onPressOut={() => setHeld(false)} delayLongPress={180} />
        <Pressable accessibilityRole="button" accessibilityLabel="Next story" style={{ flex: 2 }} onPress={() => go(1)} onLongPress={() => setHeld(true)} onPressOut={() => setHeld(false)} delayLongPress={180} />
      </View>

      <LinearGradient pointerEvents="none" colors={[theme.colors.mediaScrimSoft, theme.colors.transparent]} style={{ position: "absolute", left: 0, right: 0, top: 0, height: insets.top + 110 }} />
      <LinearGradient pointerEvents="none" colors={[theme.colors.transparent, theme.colors.mediaScrim]} style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: insets.bottom + 200 }} />

      <View pointerEvents="box-none" style={{ position: "absolute", top: insets.top + 8, left: 10, right: 10, gap: 10, opacity: held ? 0 : 1 }}>
        <View style={{ flexDirection: "row", gap: 4 }}>
          {ring.stories.map((s, i) => (
            <View key={s.id} style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: theme.colors.onMediaMuted, opacity: 0.45, overflow: "hidden" }}>
              <View style={{ width: `${(i < at.item ? 1 : i === at.item ? progress : 0) * 100}%`, height: "100%", backgroundColor: theme.colors.onMedia }} />
            </View>
          ))}
        </View>
        <View pointerEvents="box-none" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          {/* the author: their profile, never a tap that moves the story on */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open ${ring.displayName || ring.handle}'s profile`}
            onPress={openAuthor}
            style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 10 }}
          >
            <View style={{ width: 40, height: 40, borderRadius: 20, padding: 2, backgroundColor: theme.colors.accent }}>
              {ring.avatarUrl ? (
                <Image source={{ uri: ring.avatarUrl }} style={{ flex: 1, borderRadius: 18 }} />
              ) : (
                <View style={{ flex: 1, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.mediaInk }}>
                  <AppText variant="bodyStrong" style={{ color: theme.colors.onMedia }}>
                    {(ring.displayName || ring.handle || "?").charAt(0).toUpperCase()}
                  </AppText>
                </View>
              )}
            </View>
            <View style={{ flexShrink: 1, gap: 2 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                <AppText variant="bodyStrong" numberOfLines={1} style={{ color: theme.colors.onMedia, flexShrink: 1, textShadowColor: theme.colors.mediaScrim, textShadowRadius: 6 }}>
                  {isOwn ? "Your story" : ring.displayName || ring.handle}
                </AppText>
                {ring.isVerified ? <Icon name="checkmark-circle" size={15} color={theme.colors.brand} /> : null}
                <AppText variant="caption" style={{ color: theme.colors.onMediaMuted }}>
                  {storyAge(item.createdAt)}
                </AppText>
              </View>
              {isVideo ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <Icon name="musical-notes-outline" size={12} color={theme.colors.onMediaMuted} />
                  <AppText variant="caption" numberOfLines={1} style={{ color: theme.colors.onMediaMuted, flexShrink: 1 }}>
                    Original audio · {replyName(ring)}
                  </AppText>
                </View>
              ) : null}
            </View>
          </Pressable>
          {/* the sound button only where there is sound */}
          {isVideo ? <GlassButton icon={muted ? "volume-mute" : "volume-high"} dark size={40} accessibilityLabel={muted ? "Unmute" : "Mute"} onPress={() => setMuted((m) => !m)} /> : null}
          <GlassButton icon="ellipsis-horizontal" dark size={40} accessibilityLabel="Story options" onPress={() => setSheet("options")} />
          <GlassButton icon="close" dark size={40} accessibilityLabel="Close" onPress={close} />
        </View>
      </View>

      {item.caption ? (
        <View pointerEvents="none" style={{ position: "absolute", left: 16, right: 16, bottom: insets.bottom + footRoom + (showReactions ? 52 : 8), opacity: held ? 0 : 1 }}>
          <AppText style={{ color: theme.colors.onMedia, textAlign: "center", textShadowColor: theme.colors.mediaScrim, textShadowRadius: 6 }}>{item.caption}</AppText>
        </View>
      ) : null}

      {showReactions ? (
        <View accessibilityRole="none" accessibilityLabel="Quick reactions" style={{ position: "absolute", left: 16, right: 16, bottom: insets.bottom + footRoom, flexDirection: "row", justifyContent: "center", gap: 8 }}>
          {QUICK_REACTIONS.map((r) => (
            <Pressable
              key={r.label}
              accessibilityRole="button"
              accessibilityLabel={`React: ${r.label}`}
              onPress={() => react(r.emoji)}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6, height: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.colors.mediaGlassBorder, backgroundColor: theme.colors.mediaGlass, transform: [{ scale: pressed ? 0.95 : 1 }] })}
            >
              <Icon name={r.icon} size={16} color={theme.colors.onMedia} />
              <AppText variant="label" style={{ color: theme.colors.onMedia }}>
                {r.label}
              </AppText>
            </Pressable>
          ))}
        </View>
      ) : null}

      {rise ? <EmojiRise key={rise.id} emoji={rise.emoji} bottom={insets.bottom + footRoom} onDone={() => setRise(null)} /> : null}

      {held ? null : isOwn ? (
        <SeenByBar viewers={viewers} bottom={insets.bottom} onOpen={() => setSheet("viewers")} />
      ) : (
        <ReplyBar
          key={item.id}
          toUserId={ring.userId}
          storyId={item.id}
          name={replyName(ring)}
          allowReplies={allowReplies}
          bottom={insets.bottom}
          onFocusChange={setTyping}
          onEmoji={playRise}
          onGift={() => setSheet("gift")}
        />
      )}

      {!isOwn ? (
        <GiftSheet
          visible={sheet === "gift"}
          conversationId={null}
          storyId={item.id}
          recipients={[{ userId: ring.userId, name: ring.displayName || `@${ring.handle}`, avatarUrl: ring.avatarUrl }]}
          onClose={() => setSheet(null)}
        />
      ) : null}

      {isOwn ? <ViewersSheet visible={sheet === "viewers"} viewers={viewers} onClose={() => setSheet(null)} /> : null}

      <Sheet visible={sheet === "options"} onClose={() => setSheet(null)} title="Story">
        {isOwn ? (
          <>
            <SheetRow icon={<Icon name="eye-outline" size={20} color={theme.colors.text} />} label="Seen by" onPress={() => setSheet("viewers")} />
            <SheetRow
              icon={<Icon name="chatbubble-outline" size={20} color={theme.colors.text} />}
              label="Allow replies"
              onPress={toggleReplies}
              right={<Switch value={allowReplies} onValueChange={toggleReplies} trackColor={{ true: theme.colors.accent, false: theme.colors.fill }} />}
            />
            <SheetRow icon={<Icon name="trash-outline" size={20} color={theme.colors.danger} />} label="Delete story" danger onPress={removeStory} />
          </>
        ) : (
          <>
            <SheetRow
              icon={<Icon name="person-circle-outline" size={20} color={theme.colors.text} />}
              label={`Open ${replyName(ring)}'s profile`}
              onPress={() => {
                setSheet(null);
                openAuthor();
              }}
            />
            <SheetRow icon={<Icon name="flag-outline" size={20} color={theme.colors.danger} />} label="Report" danger onPress={report} />
          </>
        )}
      </Sheet>
    </View>
  );
}

function errText(e: unknown, fallback: string): string {
  return e instanceof FrenzsaveError && e.message ? e.message : fallback;
}

type ViewersState = { status: "idle" | "loading" | "error" } | { status: "ready"; data: StoryViewers };

/** Your story's "Seen by", read when the story is on screen (and again when you come back to it). */
function useStoryViewers(storyId: string | null): ViewersState {
  const [got, setGot] = useState<{ id: string; state: ViewersState } | null>(null);
  useEffect(() => {
    if (!storyId) return;
    const ctl = new AbortController();
    getApi()
      .storyViewers(storyId, ctl.signal)
      .then(
        (data) => !ctl.signal.aborted && setGot({ id: storyId, state: { status: "ready", data } }),
        () => !ctl.signal.aborted && setGot({ id: storyId, state: { status: "error" } }),
      );
    return () => ctl.abort();
  }, [storyId]);
  if (!storyId) return { status: "idle" };
  return got?.id === storyId ? got.state : { status: "loading" };
}

/** Your own story's foot: the real viewer count, the first three faces, the first names. */
function SeenByBar({ viewers, bottom, onOpen }: { viewers: ViewersState; bottom: number; onOpen(): void }) {
  const { theme } = useTheme();
  const ready = viewers.status === "ready" ? viewers.data : null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={ready ? `${viewersCount(ready.totals.viewers)}. See who viewed your story` : "Seen by"}
      onPress={onOpen}
      style={{ position: "absolute", left: 16, right: 16, bottom: bottom + 12, minHeight: 56, flexDirection: "row", alignItems: "center", gap: 10 }}
    >
      {ready && ready.viewers.length > 0 ? (
        <View style={{ flexDirection: "row" }}>
          {ready.viewers.slice(0, 3).map((v, i) => (
            <View key={v.id} style={{ marginLeft: i ? -10 : 0, borderRadius: 16, borderWidth: 2, borderColor: theme.colors.mediaInk }}>
              <Avatar uri={v.avatarUrl} size={28} ring={false} label={v.displayName ?? v.handle ?? "Viewer"} />
            </View>
          ))}
        </View>
      ) : null}
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <AppText variant="bodyStrong" style={{ color: theme.colors.onMedia }}>
            {ready ? viewersCount(ready.totals.viewers) : "Seen by"}
          </AppText>
          <Icon name="chevron-up" size={14} color={theme.colors.onMedia} />
        </View>
        <AppText variant="caption" numberOfLines={1} style={{ color: theme.colors.onMediaMuted }}>
          {ready ? viewersLine(ready) : viewers.status === "error" ? "Tap to see who viewed it" : "Loading…"}
        </AppText>
      </View>
    </Pressable>
  );
}

/** Who saw your story: the newest first, a heart by anyone who reacted. Totals are the server's real counts. */
function ViewersSheet({ visible, viewers, onClose }: { visible: boolean; viewers: ViewersState; onClose(): void }) {
  const { theme } = useTheme();
  const ready = viewers.status === "ready" ? viewers.data : null;
  return (
    <Sheet visible={visible} onClose={onClose} title={ready ? viewersCount(ready.totals.viewers) : "Seen by"} tall>
      {ready ? (
        <>
          <View style={{ flexDirection: "row", gap: theme.spacing.lg, paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.md }}>
            <Figure icon="eye-outline" label="Viewers" value={ready.totals.viewers} />
            <Figure icon="heart-outline" label="Reactions" value={ready.totals.reactions} />
            <Figure icon="repeat-outline" label="Reshares" value={ready.totals.reshares} />
          </View>
          <ScrollView style={{ maxHeight: 460 }}>
            {ready.viewers.length === 0 ? (
              <AppText style={{ color: theme.colors.textSecondary, textAlign: "center", padding: theme.spacing.xl }}>No viewers yet</AppText>
            ) : (
              ready.viewers.map((v) => (
                <View key={v.id} style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.sm }}>
                  <Avatar uri={v.avatarUrl} handle={v.handle} size={40} ring={false} label={v.displayName ?? v.handle ?? "Viewer"} onOpen={onClose} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <AppText variant="bodyStrong" numberOfLines={1}>
                      {v.displayName ?? v.handle ?? "Someone"}
                    </AppText>
                    <AppText variant="caption" style={{ color: theme.colors.textSecondary }}>
                      {v.handle ? `@${v.handle} · ` : ""}
                      {storyAge(v.viewedAt)}
                      {v.screenshotted ? " · took a screenshot" : ""}
                    </AppText>
                  </View>
                  {v.reacted ? <Icon name="heart" size={18} color={theme.colors.gradient[2]} /> : null}
                </View>
              ))
            )}
          </ScrollView>
        </>
      ) : viewers.status === "error" ? (
        <AppText style={{ color: theme.colors.textSecondary, textAlign: "center", padding: theme.spacing.xl }}>Couldn&apos;t load who viewed it. Try again.</AppText>
      ) : (
        <ActivityIndicator style={{ padding: theme.spacing.xl }} color={theme.colors.accent} />
      )}
    </Sheet>
  );
}

/** A total, or a dash where the server hasn't counted it (never a made-up 0). */
function Figure({ icon, label, value }: { icon: "eye-outline" | "heart-outline" | "repeat-outline"; label: string; value: number | null }) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }} accessibilityLabel={`${label}: ${value ?? "not counted"}`}>
      <Icon name={icon} size={16} color={theme.colors.textSecondary} />
      <AppText variant="bodyStrong">{value === null ? "—" : value.toLocaleString()}</AppText>
    </View>
  );
}

/**
 * The reply band, as on the website: one outlined pill — "Reply to Ada…" with the gift button inside it — then the
 * heart. Typing swaps the heart for Send. With the author's "Allow replies" off the pill says so and takes no text.
 */
function ReplyBar({
  toUserId,
  storyId,
  name,
  allowReplies,
  bottom,
  onFocusChange,
  onEmoji,
  onGift,
}: {
  toUserId: string;
  storyId: string;
  name: string;
  allowReplies: boolean;
  bottom: number;
  onFocusChange(v: boolean): void;
  onEmoji(emoji: string): void;
  onGift(): void;
}) {
  const { theme } = useTheme();
  const [focused, setFocused] = useState(false);
  const keyboard = useKeyboardHeight(focused);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [liked, setLiked] = useState(false);
  const typed = text.trim().length > 0;

  const send = async () => {
    const t = text.trim();
    if (!t || busy) return;
    setBusy(true);
    setText("");
    const single = isSingleEmoji(t);
    if (single) onEmoji(t);
    try {
      await getApi().replyToStory(toUserId, t, { storyId, reaction: single, clientId: randomUUID() });
      setSent(true);
      setTimeout(() => setSent(false), 1600);
    } catch (e) {
      setText(t);
      Alert.alert("Not sent", errText(e, "Try again."));
    } finally {
      setBusy(false);
    }
  };

  const like = () => {
    if (liked) return;
    setLiked(true);
    onEmoji("❤️");
    void getApi()
      .replyToStory(toUserId, "❤️", { storyId, reaction: true, clientId: randomUUID() })
      .catch(() => setLiked(false));
  };

  return (
    <View style={{ position: "absolute", left: 12, right: 12, bottom: (keyboard > 0 ? keyboard : bottom) + 10, flexDirection: "row", alignItems: "center", gap: 8 }}>
      {sent ? (
        <AppText variant="caption" style={{ position: "absolute", top: -22, left: 0, right: 0, textAlign: "center", color: theme.colors.onMedia }}>
          Sent to {name} ✓
        </AppText>
      ) : null}
      <View style={{ flex: 1, height: 50, borderRadius: 25, borderWidth: 1, borderColor: theme.colors.onMediaMuted, flexDirection: "row", alignItems: "center", paddingLeft: 18, paddingRight: 6, gap: 8 }}>
        {allowReplies ? (
          <TextInput
            value={text}
            onChangeText={setText}
            onFocus={() => {
              setFocused(true);
              onFocusChange(true);
            }}
            onBlur={() => {
              setFocused(false);
              onFocusChange(false);
            }}
            maxLength={REPLY_MAX}
            placeholder={`Reply to ${name}…`}
            placeholderTextColor={theme.colors.onMediaMuted}
            returnKeyType="send"
            onSubmitEditing={() => void send()}
            style={{ flex: 1, minWidth: 0, color: theme.colors.onMedia, fontSize: 16, paddingVertical: 0 }}
            accessibilityLabel={`Reply to ${name}`}
          />
        ) : (
          <AppText numberOfLines={1} style={{ flex: 1, color: theme.colors.onMediaMuted }}>
            Replies are off
          </AppText>
        )}
        {!typed ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Send ${name} a gift for this story`}
            onPress={onGift}
            style={({ pressed }) => ({ width: 38, height: 38, borderRadius: 19, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.mediaGlass, transform: [{ scale: pressed ? 0.95 : 1 }] })}
          >
            <Icon name="gift-outline" size={18} color={theme.colors.onMedia} />
          </Pressable>
        ) : null}
      </View>
      {typed ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Send reply"
          disabled={busy}
          onPress={() => void send()}
          style={{ width: 50, height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.accent, opacity: busy ? 0.5 : 1 }}
        >
          {busy ? <ActivityIndicator color={theme.colors.onGradient} /> : <Icon name="send" size={20} color={theme.colors.onGradient} />}
        </Pressable>
      ) : allowReplies ? (
        <Pressable accessibilityRole="button" accessibilityLabel={liked ? "Liked" : "Like story"} accessibilityState={{ selected: liked }} onPress={like} style={{ width: 50, height: 50, alignItems: "center", justifyContent: "center" }}>
          <Icon name={liked ? "heart" : "heart-outline"} size={28} color={liked ? theme.colors.gradient[2] : theme.colors.onMedia} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** The website's quick-reaction flourish: copies of the emoji rise from the foot at staggered heights and fade. */
const RISE = [
  { x: -90, h: 0.56, d: 0 },
  { x: 60, h: 0.68, d: 60 },
  { x: -20, h: 0.78, d: 120 },
  { x: 100, h: 0.5, d: 180 },
  { x: -60, h: 0.64, d: 240 },
  { x: 30, h: 0.72, d: 300 },
];
function EmojiRise({ emoji, bottom, onDone }: { emoji: string; bottom: number; onDone(): void }) {
  const [values] = useState(() => RISE.map(() => new Animated.Value(0)));
  const [lift] = useState(() => 560);
  useEffect(() => {
    const anim = Animated.parallel(values.map((v, i) => Animated.timing(v, { toValue: 1, duration: 1600, delay: RISE[i]!.d, easing: Easing.out(Easing.cubic), useNativeDriver: true })));
    anim.start(() => onDone());
    return () => anim.stop();
    // runs once per rise (the component is keyed by it)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, bottom, alignItems: "center" }}>
      {values.map((v, i) => (
        <Animated.Text
          key={i}
          style={{
            position: "absolute",
            fontSize: 44,
            opacity: v.interpolate({ inputRange: [0, 0.15, 0.75, 1], outputRange: [0, 1, 1, 0] }),
            transform: [
              { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [0, -lift * RISE[i]!.h * 1.4] }) },
              { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [0, RISE[i]!.x] }) },
              { scale: v.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.5, 1.25, 1] }) },
            ],
          }}
        >
          {emoji}
        </Animated.Text>
      ))}
    </View>
  );
}
