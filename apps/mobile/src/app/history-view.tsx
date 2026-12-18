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
import { mediaSourceFor, type MediaSource } from "@/features/history/media-source";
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

function VideoStage({ source, paused, onProgress, onEnd, onError, poster }: { source: MediaSource; paused: boolean; onProgress(p: number): void; onEnd(): void; onError(): void; poster: string | null }) {
  const player = useVideoPlayer({ uri: source.uri, headers: source.headers }, (p) => {
    p.loop = false;
    p.timeUpdateEventInterval = 0.2;
    p.play();
  });
  useEffect(() => setPlaying(player, !paused), [player, paused]);
  useEventListener(player, "timeUpdate", ({ currentTime }) => {
    const d = player.duration;
    if (d > 0) onProgress(Math.min(1, currentTime / d));
  });
  useEventListener(player, "playToEnd", onEnd);
  // the app's own message, not iOS's crossed-out play icon, when a file won't play
  useEventListener(player, "statusChange", ({ status }) => {
    if (status === "error") onError();
  });
  return (
    <>
      {poster ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} resizeMode="contain" blurRadius={0} /> : null}
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} allowsPictureInPicture={false} />
    </>
  );
}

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

  const [source, setSource] = useState<{ id: string; src: MediaSource | null; error: boolean; server?: boolean } | null>(null);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [holding, setHolding] = useState(false);
  const [captionOpen, setCaptionOpen] = useState(false);

  useEffect(() => {
    if (!r) return;
    let live = true;
    mediaSourceFor(r).then(
      (src) => live && setSource({ id: r.id, src, error: false }),
      () => live && setSource({ id: r.id, src: null, error: true }),
    );
    return () => {
      live = false;
    };
    // the source only changes with the item, not with its favourite or Private marks
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r?.id]);

  // The Photos copy wouldn't play: try the server's copy once, then say so.
  const playFailed = () => {
    if (!r) return;
    const tried = source?.id === r.id && source.server;
    if (tried) return setSource({ id: r.id, src: null, error: true, server: true });
    setSource(null);
    mediaSourceFor(r, true).then(
      (src) => setSource((s) => (s === null ? { id: r.id, src, error: false, server: true } : s)),
      () => setSource((s) => (s === null ? { id: r.id, src: null, error: true, server: true } : s)),
    );
  };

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

  const current = source?.id === r.id ? source : null;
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
          <VideoStage key={`${r.id}:${current.src.uri}`} source={current.src} onError={playFailed} paused={paused || holding} poster={r.kind === "audio" ? r.thumbnail : null} onProgress={setProgress} onEnd={() => (total > 1 ? go(index + 1) : setProgress(1))} />
        )}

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
