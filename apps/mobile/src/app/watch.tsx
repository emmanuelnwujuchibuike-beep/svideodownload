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
import { LinearGradient } from "expo-linear-gradient";
import { StatusBar } from "expo-status-bar";
import { VideoView, type VideoPlayer } from "expo-video";
import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Image, Pressable, Share, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/auth/AuthProvider";
import { GlassButton } from "@/components/Glass";
import { AppText, Avatar, Icon } from "@/components/ui";
import { COMMENT_BAR, CommentBar } from "@/features/comments/CommentBar";
import { CommentsSheet } from "@/features/comments/CommentsSheet";
import { GiftSheet } from "@/features/gift/GiftSheet";
import { useMe } from "@/features/me/use-me";
import { MediaTap } from "@/features/feed/MediaTap";
import type { DiscoverVideo } from "@/features/explore/discover";
import { takeWatchQueue } from "@/features/explore/watch-queue";
import { toggled } from "@/features/feed/feed-state";
import { MatureCover } from "@/features/mature/MatureCover";
import { knownRatio, reelFit } from "@/features/feed/reel-fit";
import { holdPlayer, letGoPlayer, onPlayer, warmPlayer } from "@/features/video/player-pool";
import { getApi } from "@/lib/api";
import { env } from "@/lib/env";
import { compactCount } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

/** Buffering shorter than this shows nothing: only a slow network ever gets a spinner. */
const BUFFER_GRACE_MS = 700;

function playWhen(player: VideoPlayer, on: boolean) {
  onPlayer(player, (p) => (on ? p.play() : p.pause()));
}

function soundOn(player: VideoPlayer, muted: boolean) {
  onPlayer(player, (p) => {
    p.muted = muted;
  });
}

type PageActions = {
  onOpenComments(p: FeedItem): void;
  onPost(p: FeedItem): void;
  onGift(p: FeedItem): void;
  onToggleMute(): void;
};

function Page({
  v,
  height,
  active,
  post,
  muted,
  viewerAvatar,
  viewerHandle,
  bottomInset,
  actions,
}: {
  v: DiscoverVideo;
  height: number;
  active: boolean;
  post: FeedItem | null;
  muted: boolean;
  viewerAvatar: string | null;
  /** Your handle, so the comment bar's Gift is there from the first frame on someone else's video. */
  viewerHandle: string | null;
  bottomInset: number;
  actions: PageActions;
}) {
  const { onOpenComments, onPost, onGift, onToggleMute } = actions;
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
  const [progress, setProgress] = useState(0);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    holdPlayer(uri);
    return () => letGoPlayer(uri);
  }, [uri]);
  useEffect(() => playWhen(player, active && !paused), [player, active, paused]);
  useEffect(() => soundOn(player, muted), [player, muted]);
  useEventListener(player, "timeUpdate", ({ currentTime }) => {
    const d = player.duration;
    if (active && d > 0) setProgress(Math.min(1, currentTime / d));
  });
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
  const signedIn = auth.status === "signed-in";
  const react = async (type: "like" | "save") => {
    if (!post) return;
    if (!signedIn) return router.push("/sign-in");
    const next = toggled(post, type);
    onPost(next);
    try {
      if (type === "like") await getApi().like(post.id, next.viewerLiked);
      else await getApi().save(post.id, next.viewerSaved);
    } catch {
      onPost(post);
    }
  };
  const like = () => react("like");
  // Follow is one tap; unfollowing stays on the profile, never one stray tap away (the website's rule)
  const follow = async () => {
    if (!post) return;
    if (!signedIn) return router.push("/sign-in");
    onPost({ ...post, isFollowing: true });
    try {
      await getApi().follow(post.publisher.id, true);
    } catch {
      onPost(post);
    }
  };
  const openProfile = () => v.publisher && router.push({ pathname: "/u/[handle]", params: { handle: v.publisher.handle } });
  // the video sits above the comment bar, whole: never cropped behind it (owner 2026-12-19)
  const stage = height - COMMENT_BAR - bottomInset;
  const caption = [v.title, post?.description].filter((t): t is string => !!t && t.trim().length > 0).join(" ");
  // decided from the first frame (not when the post arrives), so the comment bar never squeezes under a finger
  const canGift = post ? !post.isOwner : !!v.publisher && v.publisher.handle !== viewerHandle;
  const gift = async () => {
    if (!signedIn) return router.push("/sign-in");
    const p = post ?? (await getApi().postItem(v.id).catch(() => null));
    if (p && !p.isOwner) onGift(p);
  };

  return (
    <View style={{ height, backgroundColor: theme.colors.mediaInk }}>
      <View testID="watch-stage" style={{ height: stage, overflow: "hidden" }}>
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

      <LinearGradient pointerEvents="none" colors={[theme.colors.transparent, theme.colors.mediaScrim]} style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 260 }} />

      {/* the rail: fills in from the post, never holding the video up */}
      <View style={{ position: "absolute", right: 10, bottom: 28, alignItems: "center", gap: 18 }}>
        {v.publisher ? (
          <View style={{ alignItems: "center", marginBottom: 4 }}>
            <Pressable accessibilityRole="button" accessibilityLabel={`Open ${v.publisher.displayName || v.publisher.handle}'s profile`} onPress={openProfile}>
              <Avatar uri={v.publisher.avatarUrl} handle={v.publisher.handle} size={46} ring={false} label={`${v.publisher.displayName}'s photo`} />
            </Pressable>
            {post && !post.isFollowing && !post.isOwner ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Follow ${v.publisher.displayName || v.publisher.handle}`}
                onPress={() => void follow()}
                hitSlop={6}
                style={{ position: "absolute", bottom: -9, width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.accent }}
              >
                <Icon name="add" size={15} color={theme.colors.onGradient} />
              </Pressable>
            ) : null}
          </View>
        ) : null}
        <RailButton icon={post?.viewerLiked ? "heart" : "heart-outline"} color={post?.viewerLiked ? theme.colors.gradient[2] : undefined} label="Like" counted count={post?.likesCount} onPress={post ? () => void like() : undefined} />
        <RailButton icon="chatbubble-ellipses" label="Comments" counted count={post?.commentsCount} onPress={post ? () => onOpenComments(post) : undefined} />
        <RailButton icon={post?.viewerSaved ? "bookmark" : "bookmark-outline"} label="Save" counted count={post?.savesCount} onPress={post ? () => void react("save") : undefined} />
        {/* no Gift here: the comment bar below has it, as on Reels (owner 2026-12-19) */}
        <RailButton icon="arrow-redo" label="Share" counted count={post?.sharesCount} onPress={() => void Share.share({ message: `${env.apiBaseUrl}/p/${v.id}` }).catch(() => undefined)} />
        <RailButton icon={muted ? "volume-mute" : "volume-high"} label={muted ? "Sound on" : "Sound off"} onPress={onToggleMute} />
      </View>
      <View pointerEvents="box-none" style={{ position: "absolute", left: 16, right: 84, bottom: 22, gap: 6 }}>
        {v.publisher ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Pressable accessibilityRole="link" onPress={openProfile} style={{ flexShrink: 1 }}>
              <AppText variant="heading" numberOfLines={1} style={{ color: theme.colors.onGradient, fontSize: 17 }}>
                @{v.publisher.handle}
              </AppText>
            </Pressable>
            {v.publisher.isVerified || post?.publisher.isVerified ? <Icon name="checkmark-circle" size={16} color={theme.colors.brand} /> : null}
          </View>
        ) : null}
        {caption ? (
          <Pressable accessibilityRole="button" accessibilityLabel={expanded ? "Show less" : "Show the whole caption"} onPress={() => setExpanded((e) => !e)}>
            <AppText variant="callout" numberOfLines={expanded ? 8 : 2} style={{ color: theme.colors.onGradient }}>
              {caption}
            </AppText>
          </Pressable>
        ) : null}
        {v.viewsCount !== null ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Icon name="play" size={12} color={theme.colors.onGradientMuted} />
            <AppText variant="caption" style={{ color: theme.colors.onGradientMuted }}>
              {compactCount(v.viewsCount)} views
            </AppText>
          </View>
        ) : null}
      </View>
      {/* how far in: a thin line on the stage's edge */}
      <View pointerEvents="none" style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 2.5, backgroundColor: theme.colors.onGradientFaint }}>
        <View style={{ width: `${progress * 100}%`, height: "100%", backgroundColor: theme.colors.onGradient }} />
      </View>
      </View>
      <CommentBar
        count={post?.commentsCount}
        viewerAvatar={viewerAvatar}
        creatorName={v.publisher?.displayName || v.publisher?.handle || "the creator"}
        bottomInset={bottomInset}
        onComments={post ? () => onOpenComments(post) : undefined}
        onGift={canGift ? () => void gift() : undefined}
      />
    </View>
  );
}

const RAIL_COUNT_HEIGHT = 16;

/**
 * One rail button. `counted` keeps the number's line from the first frame, empty until the post arrives, so the
 * rail never grows and shifts under a finger mid-tap (owner 2026-12-19: fast taps landed on the wrong button).
 */
function RailButton({ icon, label, count, counted, onPress, color }: { icon: React.ComponentProps<typeof Icon>["name"]; label: string; count?: number; counted?: boolean; onPress?: () => void; color?: string }) {
  const { theme } = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={count !== undefined ? `${label}, ${count}` : label} disabled={!onPress} onPress={onPress} hitSlop={6} style={({ pressed }) => ({ alignItems: "center", gap: 3, opacity: pressed ? 0.6 : 1 })}>
      <Icon name={icon} size={32} color={color ?? theme.colors.onGradient} />
      {counted ? (
        <AppText variant="caption" numberOfLines={1} style={{ color: theme.colors.onGradient, fontWeight: "700", height: RAIL_COUNT_HEIGHT, lineHeight: RAIL_COUNT_HEIGHT }}>
          {count !== undefined ? compactCount(count) : ""}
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
  const [giftFor, setGiftFor] = useState<FeedItem | null>(null);
  const [muted, setMuted] = useState(false);
  const signedIn = auth.status === "signed-in";
  const me = useMe(signedIn ? (auth.session?.user.id ?? null) : null, signedIn);
  const viewerAvatar = me.state.status === "ready" ? (me.state.me.profile?.avatarUrl ?? null) : null;
  const viewerHandle = me.state.status === "ready" ? me.state.me.handle : null;
  const patch = (p: FeedItem) => setPosts((m) => ({ ...m, [p.id]: p }));
  const actions: PageActions = { onOpenComments: setCommentsFor, onPost: patch, onGift: setGiftFor, onToggleMute: () => setMuted((m) => !m) };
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
  // the next video's numbers too, so its rail is whole the moment it's swiped to
  const nextId = queue[index + 1]?.id ?? null;
  const nextKnown = nextId ? !!posts[nextId] : true;
  useEffect(() => {
    if (!nextId || nextKnown) return;
    let live = true;
    getApi()
      .postItem(nextId)
      .then((p) => live && setPosts((m) => ({ ...m, [p.id]: p })))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [nextId, nextKnown]);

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
          <Page
            v={item}
            height={height}
            active={focused && i === index && !commentsFor && !giftFor}
            post={posts[item.id] ?? null}
            muted={muted}
            viewerAvatar={viewerAvatar}
            viewerHandle={viewerHandle}
            bottomInset={insets.bottom}
            actions={actions}
          />
        )}
        extraData={`${index}|${!!commentsFor}|${!!giftFor}|${muted}|${viewerAvatar}|${JSON.stringify(Object.values(posts).map((p) => [p.id, p.viewerLiked, p.viewerSaved, p.isFollowing, p.commentsCount]))}`}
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
      <GiftSheet
        visible={!!giftFor}
        conversationId={null}
        postId={giftFor?.id ?? null}
        recipients={giftFor ? [{ userId: giftFor.publisher.id, name: giftFor.publisher.displayName || `@${giftFor.publisher.handle}`, avatarUrl: giftFor.publisher.avatarUrl }] : []}
        onClose={() => setGiftFor(null)}
        onPosted={() => giftFor && patch({ ...giftFor, commentsCount: giftFor.commentsCount + 1 })}
      />
      <CommentsSheet
        item={commentsFor}
        signedIn={signedIn}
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
