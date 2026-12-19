/**
 * Watching a video from Explore (owner 2026-12-18: "make videos in Explore play instantly on tap and never load —
 * videos should never load on tap unless bad network").
 *
 * Opening the post page used to fetch the post first and then buffer the video. Here nothing waits: the grid already
 * has the video's file, its player was made (and started fetching) the moment a finger touched the card
 * (features/video/player-pool.ts), and this page shows that same player — the poster until its first frame, which
 * is normally already decoded. Swipe up for the next video in the list, which is warmed while you watch. A spinner
 * only appears if the video is still buffering after BUFFER_GRACE_MS, which only a bad network causes. The like,
 * comments and share rail fills in from the post afterwards, never holding the video up. Reels' shape rule applies:
 * only a 9:16 video fills the screen; anything else is shown whole over its own blurred picture.
 */
import type { FeedItem } from "@frenzsave/sdk";
import { useEventListener } from "expo";
import { useIsFocused, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { VideoView, type VideoPlayer } from "expo-video";
import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Image, Pressable, Share, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/auth/AuthProvider";
import { GlassButton } from "@/components/Glass";
import { AppText, Avatar, Icon } from "@/components/ui";
import { CommentsSheet } from "@/features/comments/CommentsSheet";
import { MediaTap } from "@/features/feed/MediaTap";
import type { DiscoverVideo } from "@/features/explore/discover";
import { takeWatchQueue } from "@/features/explore/watch-queue";
import { toggled } from "@/features/feed/feed-state";
import { MatureCover } from "@/features/mature/MatureCover";
import { knownRatio, reelFit } from "@/features/feed/reel-fit";
import { holdPlayer, letGoPlayer, warmPlayer } from "@/features/video/player-pool";
import { getApi } from "@/lib/api";
import { env } from "@/lib/env";
import { compactCount } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

/** Buffering shorter than this shows nothing: only a slow network ever gets a spinner. */
const BUFFER_GRACE_MS = 700;

function playWhen(player: VideoPlayer, on: boolean) {
  if (on) player.play();
  else player.pause();
}

function Page({ v, height, active, onOpenComments, post, onPost }: { v: DiscoverVideo; height: number; active: boolean; onOpenComments(p: FeedItem): void; post: FeedItem | null; onPost(p: FeedItem): void }) {
  const { theme } = useTheme();
  const router = useRouter();
  const auth = useAuth();
  const uri = v.mediaUrl!;
  // the same player the card warmed on touch — already fetching, often already buffered
  const [player] = useState(() => warmPlayer(uri));
  const [framed, setFramed] = useState(false);
  const [paused, setPaused] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [slow, setSlow] = useState(false);
  const [track, setTrack] = useState<{ width: number; height: number } | null>(null);
  const [poster, setPoster] = useState<{ width: number; height: number } | null>(null);

  useEffect(() => {
    holdPlayer(uri);
    return () => letGoPlayer(uri);
  }, [uri]);
  useEffect(() => playWhen(player, active && !paused), [player, active, paused]);
  useEventListener(player, "statusChange", ({ status }) => setBuffering(status === "loading"));
  useEventListener(player, "videoTrackChange", ({ videoTrack }) => {
    if (videoTrack?.size) setTrack({ width: videoTrack.size.width, height: videoTrack.size.height });
  });
  // the spinner only after a real wait
  useEffect(() => {
    if (!buffering || !active) return;
    const t = setTimeout(() => setSlow(true), BUFFER_GRACE_MS);
    return () => {
      clearTimeout(t);
      setSlow(false);
    };
  }, [buffering, active]);

  const fit = reelFit(knownRatio(poster, track));
  const like = async () => {
    if (!post) return;
    if (auth.status !== "signed-in") return router.push("/sign-in");
    const next = toggled(post, "like");
    onPost(next);
    try {
      await getApi().like(post.id, next.viewerLiked);
    } catch {
      onPost(post);
    }
  };

  return (
    <View style={{ height, backgroundColor: theme.colors.mediaInk }}>
      {fit === "contain" && v.thumbnailUrl ? <Image source={{ uri: v.thumbnailUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={40} /> : null}
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit={fit} nativeControls={false} allowsPictureInPicture={false} onFirstFrameRender={() => setFramed(true)} />
      {/* the poster, only until the first frame (normally already there) */}
      {!framed && v.thumbnailUrl ? (
        <Image
          source={{ uri: v.thumbnailUrl }}
          style={StyleSheet.absoluteFill}
          resizeMode={fit}
          onLoad={(e) => setPoster({ width: e.nativeEvent.source.width, height: e.nativeEvent.source.height })}
        />
      ) : null}
      {/* one tap: pause / play; two quick taps: like, with a heart (never unlikes) */}
      <MediaTap
        label={paused ? "Video, paused. Tap to play" : "Video. Tap to pause"}
        style={StyleSheet.absoluteFill}
        onSingle={() => setPaused((p) => !p)}
        onDouble={() => {
          if (post && !post.viewerLiked) void like();
          else if (!post && auth.status !== "signed-in") router.push("/sign-in");
        }}
      />
      {slow ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
          <ActivityIndicator color={theme.colors.onGradient} />
        </View>
      ) : paused ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
          <Icon name="play" size={64} color={theme.colors.onGradientMuted} />
        </View>
      ) : null}
      {/* a mature video the viewer hasn't turned on: nothing of it was sent — the eye cover over all of it */}
      {v.covered || post?.covered ? <MatureCover /> : null}

      {/* the rail: fills in from the post, never holding the video up */}
      <View style={{ position: "absolute", right: 12, bottom: 96, alignItems: "center", gap: 20 }}>
        {v.publisher ? <Avatar uri={v.publisher.avatarUrl} handle={v.publisher.handle} size={44} ring={false} label={`${v.publisher.displayName}'s photo`} /> : null}
        <RailButton icon={post?.viewerLiked ? "heart" : "heart-outline"} color={post?.viewerLiked ? theme.colors.gradient[2] : undefined} label="Like" count={post?.likesCount} onPress={post ? () => void like() : undefined} />
        <RailButton icon="chatbubble-ellipses" label="Comments" count={post?.commentsCount} onPress={post ? () => onOpenComments(post) : undefined} />
        <RailButton icon="arrow-redo" label="Share" onPress={() => void Share.share({ message: `${env.apiBaseUrl}/p/${v.id}` }).catch(() => undefined)} />
      </View>
      <View pointerEvents="box-none" style={{ position: "absolute", left: 16, right: 84, bottom: 40, gap: 6 }}>
        {v.publisher ? (
          <Pressable accessibilityRole="link" onPress={() => router.push({ pathname: "/u/[handle]", params: { handle: v.publisher!.handle } })}>
            <AppText variant="bodyStrong" style={{ color: theme.colors.onGradient }}>
              @{v.publisher.handle}
            </AppText>
          </Pressable>
        ) : null}
        {v.title ? (
          <AppText numberOfLines={2} style={{ color: theme.colors.onGradient }}>
            {v.title}
          </AppText>
        ) : null}
      </View>
    </View>
  );
}

function RailButton({ icon, label, count, onPress, color }: { icon: React.ComponentProps<typeof Icon>["name"]; label: string; count?: number; onPress?: () => void; color?: string }) {
  const { theme } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={count !== undefined ? `${label}, ${count}` : label} disabled={!onPress} onPress={onPress} hitSlop={6} style={({ pressed }) => ({ alignItems: "center", gap: 3, opacity: pressed ? 0.6 : 1 })}>
      <Icon name={icon} size={32} color={color ?? theme.colors.onGradient} />
      {count !== undefined ? (
        <AppText variant="caption" style={{ color: theme.colors.onGradient, fontWeight: "700" }}>
          {compactCount(count)}
        </AppText>
      ) : null}
    </Pressable>
  );
}

export default function WatchScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const focused = useIsFocused();
  const auth = useAuth();
  const [queue] = useState(takeWatchQueue);
  const [index, setIndex] = useState(0);
  const [posts, setPosts] = useState<Record<string, FeedItem>>({});
  const [commentsFor, setCommentsFor] = useState<FeedItem | null>(null);
  const current = queue[index];

  // the next video warms while this one plays, so a swipe is instant too
  useEffect(() => {
    const next = queue[index + 1];
    if (next?.mediaUrl) warmPlayer(next.mediaUrl);
  }, [queue, index]);
  // the rail's numbers, fetched after the video is already playing
  const currentId = current?.id ?? null;
  const known = currentId ? !!posts[currentId] : true;
  useEffect(() => {
    if (!currentId || known) return;
    let live = true;
    getApi()
      .postItem(currentId)
      .then((p) => live && setPosts((m) => ({ ...m, [p.id]: p })))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [currentId, known]);

  const [onViewable] = useState(() => ({ viewableItems }: { viewableItems: { index?: number | null; isViewable: boolean }[] }) => {
    const first = viewableItems.find((x) => x.isViewable);
    if (first?.index != null) setIndex(first.index);
  });

  if (!queue.length) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 12 }}>
        <AppText>This video isn&apos;t available.</AppText>
        <GlassButton icon="chevron-back" label="Back" onPress={() => router.back()} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <StatusBar style="light" />
      <FlatList
        data={queue}
        keyExtractor={(v) => v.id}
        renderItem={({ item, index: i }) => (
          <Page v={item} height={height} active={focused && i === index && !commentsFor} post={posts[item.id] ?? null} onPost={(p) => setPosts((m) => ({ ...m, [p.id]: p }))} onOpenComments={setCommentsFor} />
        )}
        extraData={`${index}|${!!commentsFor}|${Object.keys(posts).length}`}
        pagingEnabled
        snapToInterval={height}
        decelerationRate="fast"
        showsVerticalScrollIndicator={false}
        getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={{ itemVisiblePercentThreshold: 80 }}
        initialNumToRender={1}
        maxToRenderPerBatch={2}
        windowSize={3}
        contentInsetAdjustmentBehavior="never"
      />
      <View style={{ position: "absolute", top: insets.top + 8, left: 12 }}>
        <GlassButton icon="chevron-back" dark accessibilityLabel="Back" onPress={() => router.back()} />
      </View>
      <CommentsSheet
        item={commentsFor}
        signedIn={auth.status === "signed-in"}
        onClose={() => setCommentsFor(null)}
        onNeedSignIn={() => router.push("/sign-in")}
        onPosted={(p) => {
          const fresh = { ...p, commentsCount: p.commentsCount + 1 };
          setPosts((m) => ({ ...m, [p.id]: fresh }));
          setCommentsFor(fresh);
        }}
      />
    </View>
  );
}
