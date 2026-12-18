/**
 * History's viewer (owner 2026-12-18: "users who download a video can play it in History, just like the website, the
 * same viewer with the avatar and top section, but native Liquid Glass"). After the website's download player
 * (features/downloads/download-player.tsx): one progress segment per item at the top; under it, back, the poster's
 * picture from the link (a person icon when the link gave none), the title with "Video · TikTok · 2h ago", and more.
 * Tap the left side for the previous item, the right side for the next, the middle to pause; hold to pause and hide
 * the controls; swipe down to close. A video moves on to the next item when it ends. Every control is Liquid Glass.
 *
 * It plays the copy in Photos (media-source.ts). Failed saves never open here.
 */
import { useEventListener } from "expo";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useVideoPlayer, VideoView, type VideoPlayer } from "expo-video";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Image, PanResponder, Pressable, Share, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { GlassButton, GlassSurface } from "@/components/Glass";
import { AppText, Icon } from "@/components/ui";
import { playable, viewerSubtitle, type HistoryRecord } from "@/features/history/history-state";
import { forgetSource, mediaSourceFor, type MediaSource } from "@/features/history/media-source";
import { openHistoryMenu } from "@/features/history/menu";
import { history, useHistory } from "@/features/history/store";
import { takeViewerQueue } from "@/features/history/viewer-queue";
import { relativeTime } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

const MAX_SEGMENTS = 30;

function setPlaying(player: VideoPlayer, on: boolean) {
  if (on) player.play();
  else player.pause();
}

/** The poster's picture from the link, ringed like the website's; a person icon when there is none or it fails. */
function CreatorAvatar({ uri }: { uri: string | null | undefined }) {
  const { theme } = useTheme();
  const [failed, setFailed] = useState(false);
  return (
    <View style={{ width: 38, height: 38, borderRadius: 19, borderWidth: 1.5, borderColor: theme.colors.onGradient, overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.onGradientSoft }}>
      {uri && !failed ? <Image source={{ uri }} onError={() => setFailed(true)} style={{ width: "100%", height: "100%" }} accessibilityIgnoresInvertColors /> : <Icon name="person" size={20} color={theme.colors.onGradient} />}
    </View>
  );
}

/**
 * One video's player. The items either side of the one on screen have theirs made too, loaded and parked at the
 * start, so stepping to them is instant (owner 2026-12-18: "opening instantly and next instantly"). Only the item on
 * screen has a view, plays, and reports.
 */
function VideoStage({ source, active, paused, onProgress, onEnd, onError, poster }: { source: MediaSource; active: boolean; paused: boolean; onProgress(p: number): void; onEnd(): void; onError(): void; poster: string | null }) {
  const player = useVideoPlayer({ uri: source.uri, headers: source.headers }, (p) => {
    p.loop = false;
    p.timeUpdateEventInterval = 0.2;
  });
  useEffect(() => {
    if (!active) rewind(player);
  }, [player, active]);
  useEffect(() => setPlaying(player, active && !paused), [player, active, paused]);
  useEventListener(player, "timeUpdate", ({ currentTime }) => {
    const d = player.duration;
    if (active && d > 0) onProgress(Math.min(1, currentTime / d));
  });
  useEventListener(player, "playToEnd", () => active && onEnd());
  // the app's own message, not iOS's crossed-out play icon, when a file won't play
  useEventListener(player, "statusChange", ({ status }) => {
    if (status === "error") onError();
  });
  if (!active) return null;
  return (
    <>
      {poster ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} resizeMode="contain" blurRadius={0} /> : null}
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} allowsPictureInPicture={false} />
    </>
  );
}

function rewind(player: VideoPlayer) {
  player.pause();
  player.currentTime = 0;
}

type Found = { src: MediaSource | null; error: boolean; server?: boolean };

export default function HistoryViewer() {
  const router = useRouter();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { items } = useHistory();
  // The queue is the list that was on screen when an item was tapped (taken once); a direct open plays that one alone.
  const [queueIds] = useState(() => takeViewerQueue(String(id)));
  const queue = useMemo(() => queueIds.map((q) => items.find((r) => r.id === q)).filter((r): r is HistoryRecord => !!r && playable(r)), [queueIds, items]);
  const [currentId, setCurrentId] = useState(String(id));
  const index = Math.max(0, queue.findIndex((r) => r.id === currentId));
  const r = queue[index] ?? null;

  // every source found so far, by item id; the one on screen first, then the ones either side
  const [sources, setSources] = useState<Record<string, Found>>({});
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [holding, setHolding] = useState(false);
  const [captionOpen, setCaptionOpen] = useState(false);

  const near = [queue[index], queue[index + 1], queue[index - 1]].filter((x): x is HistoryRecord => !!x);
  const nearKey = near.map((x) => x.id).join();
  useEffect(() => {
    let live = true;
    for (const x of near) {
      if (sources[x.id]) continue;
      mediaSourceFor(x).then(
        (src) => live && setSources((m) => (m[x.id] ? m : { ...m, [x.id]: { src, error: false } })),
        () => live && setSources((m) => (m[x.id] ? m : { ...m, [x.id]: { src: null, error: true } })),
      );
    }
    return () => {
      live = false;
    };
    // only when the items around the one on screen change, not with their favourite or Private marks
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nearKey]);

  // A copy wouldn't play: try the server's copy once, then say so.
  const failed = (x: HistoryRecord) => {
    const was = sources[x.id];
    forgetSource(x, !!was?.server);
    if (was?.server) return setSources((m) => ({ ...m, [x.id]: { src: null, error: true, server: true } }));
    setSources((m) => {
      const { [x.id]: _gone, ...rest } = m;
      return rest;
    });
    mediaSourceFor(x, true).then(
      (src) => setSources((m) => ({ ...m, [x.id]: { src, error: false, server: true } })),
      () => setSources((m) => ({ ...m, [x.id]: { src: null, error: true, server: true } })),
    );
  };
  const playFailed = () => r && failed(r);

  const close = () => router.back();
  const go = (to: number) => {
    const next = queue[to];
    if (!next) return to >= queue.length ? close() : undefined;
    setCurrentId(next.id);
    setProgress(0);
    setPaused(false);
    setCaptionOpen(false);
  };

  // Swipe down to close, like the website's viewer and the Photos app.
  const [pan] = useState(() =>
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => g.dy > 12 && Math.abs(g.dy) > Math.abs(g.dx) * 1.5,
      onPanResponderRelease: (_e, g) => {
        if (g.dy > 110) router.back();
      },
    }),
  );

  if (!r) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.mediaInk, alignItems: "center", justifyContent: "center", gap: theme.spacing.md }}>
        <AppText style={{ color: theme.colors.onGradient }}>This item isn&apos;t in your History anymore.</AppText>
        <GlassButton icon="close" label="Close" dark onPress={close} />
      </View>
    );
  }

  const current = sources[r.id] ?? null;
  const total = queue.length;
  const segments = Math.min(total, MAX_SEGMENTS);
  // with more items than segments, the bar shows the place in the whole queue as one line
  const filledBefore = total > MAX_SEGMENTS ? 0 : index;
  const segFill = (i: number) => (total > MAX_SEGMENTS ? (index + (r.kind === "video" ? progress : 1)) / total : i < filledBefore ? 1 : i === filledBefore ? (r.kind === "image" ? 1 : progress) : 0);
  const white = theme.colors.onGradient;

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.mediaInk }} {...pan.panHandlers}>
      {/* The stage: the picture never crosses the status bar; the controls float over it. */}
      <View style={{ flex: 1, marginTop: insets.top, marginBottom: insets.bottom + 64 }}>
        {!current ? (
          <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
            <ActivityIndicator color={white} />
          </View>
        ) : current.error || !current.src ? (
          <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center", padding: theme.spacing.xl, gap: theme.spacing.md }]}>
            <Icon name="alert-circle-outline" size={36} color={white} />
            <AppText variant="heading" style={{ color: white, textAlign: "center" }}>
              Couldn&apos;t play this
            </AppText>
            <AppText style={{ color: white, opacity: 0.75, textAlign: "center" }}>It may have been deleted from Photos, or the link no longer works. You can save it again from its link.</AppText>
            <GlassButton icon="download-outline" label="Save again" dark onPress={() => router.replace({ pathname: "/scan-rewatch", params: { link: r.url } })} />
          </View>
        ) : r.kind === "image" ? (
          <Image source={{ uri: current.src.uri, headers: current.src.headers }} style={StyleSheet.absoluteFill} resizeMode="contain" onError={playFailed} accessibilityLabel={r.title || "Saved picture"} />
        ) : (
          <View style={StyleSheet.absoluteFill} />
        )}
        {/* the players: the one on screen, and the ones either side waiting, loaded, at their start */}
        {near.map((x) => {
          const f = sources[x.id];
          if (x.kind === "image" || !f?.src) return null;
          const on = x.id === r.id;
          return (
            <View key={`${x.id}:${f.src.uri}`} pointerEvents="none" style={on ? StyleSheet.absoluteFill : { width: 0, height: 0 }}>
              <VideoStage
                source={f.src}
                active={on}
                onError={() => failed(x)}
                paused={paused || holding}
                poster={x.kind === "audio" ? x.thumbnail : null}
                onProgress={setProgress}
                onEnd={() => (total > 1 ? go(index + 1) : setProgress(1))}
              />
            </View>
          );
        })}
        {/* the next and previous pictures, decoded ahead */}
        {near.map((x) => {
          const f = sources[x.id];
          return x.kind === "image" && x.id !== r.id && f?.src ? <Image key={`pre:${x.id}`} source={{ uri: f.src.uri, headers: f.src.headers }} style={{ width: 1, height: 1, opacity: 0, position: "absolute" }} /> : null;
        })}

        {/* Tap zones: left = previous, middle = pause, right = next; hold anywhere to pause and hide the controls. */}
        <View style={[StyleSheet.absoluteFill, { flexDirection: "row" }]}>
          {[
            { key: "prev", flex: 3, label: "Previous", run: () => go(index - 1) },
            { key: "pause", flex: 4, label: paused ? "Play" : "Pause", run: () => setPaused((p) => !p) },
            { key: "next", flex: 3, label: "Next", run: () => go(index + 1) },
          ].map((z) => (
            <Pressable key={z.key} accessibilityRole="button" accessibilityLabel={z.label} style={{ flex: z.flex }} onPress={z.run} onLongPress={() => setHolding(true)} onPressOut={() => setHolding(false)} delayLongPress={250} />
          ))}
        </View>
        {paused && r.kind !== "image" && !holding ? (
          <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
            <GlassSurface dark style={{ width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center" }}>
              <Icon name="play" size={34} color={white} />
            </GlassSurface>
          </View>
        ) : null}
      </View>

      {/* The top: the segments, then back · who posted it · what it is and when · more. */}
      <View pointerEvents={holding ? "none" : "box-none"} style={{ position: "absolute", top: insets.top + 6, left: 10, right: 10, gap: 10, opacity: holding ? 0 : 1 }}>
        <View style={{ flexDirection: "row", gap: 3 }}>
          {Array.from({ length: segments }).map((_, i) => (
            <View key={i} style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: theme.colors.onGradientSoft, overflow: "hidden" }}>
              <View style={{ width: `${Math.round(segFill(i) * 100)}%`, height: "100%", backgroundColor: white }} />
            </View>
          ))}
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <GlassButton icon="chevron-back" dark size={38} accessibilityLabel="Close" onPress={close} />
          <CreatorAvatar uri={r.creatorAvatar} />
          <Pressable accessibilityRole="button" accessibilityLabel={captionOpen ? "Hide caption" : "Show full caption"} onPress={() => setCaptionOpen((v) => !v)} style={{ flex: 1, minWidth: 0 }}>
            <AppText variant="bodyStrong" numberOfLines={1} style={{ color: white, fontSize: 14 }}>
              {r.creatorName || r.title || "Untitled"}
            </AppText>
            <AppText variant="caption" numberOfLines={1} style={{ color: white, opacity: 0.75 }}>
              {viewerSubtitle(r, relativeTime(r.savedAt))}
            </AppText>
          </Pressable>
          <GlassButton icon="ellipsis-horizontal" dark size={38} accessibilityLabel="More options" onPress={() => openHistoryMenu(r, router, { onLeave: () => (total > 1 ? go(index + 1) : close()) })} />
        </View>
        {captionOpen ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Hide caption" onPress={() => setCaptionOpen(false)}>
            <GlassSurface dark style={{ borderRadius: theme.radius.lg, padding: theme.spacing.md, maxHeight: 260 }}>
              <AppText style={{ color: white }}>
                {r.title || "Untitled"}
                {total > 1 ? ` · ${index + 1}/${total}` : ""}
              </AppText>
            </GlassSurface>
          </Pressable>
        ) : null}
      </View>

      {/* The bottom: favourite, share, copy link — one glass pill, like the website's bar. */}
      <View pointerEvents={holding ? "none" : "box-none"} style={{ position: "absolute", left: 0, right: 0, bottom: insets.bottom + 10, alignItems: "center", opacity: holding ? 0 : 1 }}>
        <GlassSurface dark interactive style={{ flexDirection: "row", alignItems: "center", gap: 4, padding: 4, borderRadius: theme.radius.pill }}>
          <BarButton icon={r.favorite ? "heart" : "heart-outline"} color={r.favorite ? theme.colors.gradient[2] : white} label={r.favorite ? "Remove from Favourites" : "Add to Favourites"} onPress={() => history.setFavorite(r.id, !r.favorite)} />
          <BarButton
            icon="share-outline"
            color={white}
            label="Share"
            onPress={() => {
              const local = current?.src && !current.src.headers ? current.src.uri : null;
              void Share.share(local ? { url: local } : { message: r.url }).catch(() => undefined);
            }}
          />
          <BarButton icon="refresh" color={white} label="Save again" onPress={() => router.replace({ pathname: "/scan-rewatch", params: { link: r.url } })} />
        </GlassSurface>
      </View>
    </View>
  );
}

function BarButton({ icon, color, label, onPress }: { icon: React.ComponentProps<typeof Icon>["name"]; color: string; label: string; onPress(): void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={4} style={({ pressed }) => ({ width: 52, height: 44, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.6 : 1 })}>
      <Icon name={icon} size={23} color={color} />
    </Pressable>
  );
}
