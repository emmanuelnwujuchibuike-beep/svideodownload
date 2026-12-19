/**
 * Reels, after design/frenz-reels.html: full-screen vertical videos, one per swipe. A stack page opened from
 * Home's Reels tab (and closed with the glass Close), not a tab of its own.
 * Top: a glass Close, a glass pill of tabs (For You · Following · AI Reels) with the
 * white sliding pill, and Search. Right rail: the creator, heart, comments, save,
 * share, each with its real count. Bottom left: @handle with Follow, the caption, a progress line.
 * Foot (the website's ViewerCommentBar, owner 2026-12-19: "the comment sheet at the bottom, the gift and all from the
 * website"): your face, "Add a comment…" with the count, opening the comments sheet, and the gift button (a gift on a
 * reel lands in its comments, as on the website).
 *
 * Only the reel on screen plays; the one above and below are mounted (ready) but
 * paused, and nothing further away exists — no decoding nobody watches (the
 * website's no-heat rule).
 */
import type { FeedItem, FeedSort } from "@frenzsave/sdk";
import { LinearGradient } from "expo-linear-gradient";
import { useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEventListener } from "expo";
import { useVideoPlayer, VideoView, type VideoPlayer } from "expo-video";
import { memo, useEffect, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  Share,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/auth/AuthProvider";
import { GlassButton, GlassSurface } from "@/components/Glass";
import { AppText, Avatar, Button, Icon } from "@/components/ui";
import { mediaPlan } from "@/features/feed/feed-state";
import { MediaTap } from "@/features/feed/MediaTap";
import { knownRatio, reelFit } from "@/features/feed/reel-fit";
import { useFeed } from "@/features/feed/use-feed";
import { env } from "@/lib/env";
import { compactCount } from "@/lib/format";
import { CommentsSheet } from "@/features/comments/CommentsSheet";
import { GiftSheet } from "@/features/gift/GiftSheet";
import { useMe } from "@/features/me/use-me";
import { MatureCover } from "@/features/mature/MatureCover";
import { useTheme } from "@/theme/ThemeProvider";

export type ReelsTab = "for_you" | "following" | "ai";
const TABS: { key: ReelsTab; label: string }[] = [
  { key: "for_you", label: "For You" },
  { key: "following", label: "Following" },
  { key: "ai", label: "AI Reels" },
];

function RailButton({
  icon,
  count,
  label,
  active,
  activeColor,
  onPress,
}: {
  icon: React.ComponentProps<typeof Icon>["name"];
  count?: number;
  label: string;
  active?: boolean;
  activeColor?: string;
  onPress?: () => void;
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={count !== undefined ? `${label}, ${count}` : label}
      disabled={!onPress}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => ({
        alignItems: "center",
        gap: 3,
        transform: [{ scale: pressed ? 0.88 : 1 }],
      })}
    >
      <Icon
        name={icon}
        size={30}
        color={
          active
            ? (activeColor ?? theme.colors.onGradient)
            : theme.colors.onGradient
        }
      />
      {count !== undefined ? (
        <AppText
          variant="caption"
          style={{
            color: theme.colors.onGradient,
            fontFamily: theme.typography.bodyStrong.fontFamily,
          }}
        >
          {compactCount(count)}
        </AppText>
      ) : null}
    </Pressable>
  );
}

// The player is a native object we own; setting its sound lives outside the component so the compiler's
// "don't mutate hook values" rule doesn't mistake it for React state.
function applyMuted(player: VideoPlayer, muted: boolean) {
  player.muted = muted;
}

const Reel = memo(function Reel({
  item,
  active,
  height,
  muted,
  showMute,
  onToggleMute,
  onReact,
  onComments,
  onGift,
  onFollow,
  onOpenProfile,
  viewerAvatar,
}: {
  /** Opens the comments in a sheet over the reel (features/comments/CommentsSheet.tsx). */
  onComments(item: FeedItem): void;
  /** The gift sheet for this reel's creator (the gift lands in the reel's comments). */
  onGift(item: FeedItem): void;
  onFollow(item: FeedItem): void;
  onOpenProfile(item: FeedItem): void;
  /** Your own photo in the comment bar — "you are the one who would be typing". */
  viewerAvatar: string | null;
  item: FeedItem;
  active: boolean;
  height: number;
  muted: boolean;
  showMute: boolean;
  onToggleMute(): void;
  onReact(item: FeedItem, type: "like" | "save"): void;
}) {
  const { theme } = useTheme();
  const plan = mediaPlan(item, env.streamCustomerCode);
  const uri = plan.kind === "video" ? plan.uri : null;
  const poster =
    plan.kind === "video"
      ? plan.poster
      : plan.kind === "image"
        ? plan.uri
        : item.thumbnailUrl;
  const player = useVideoPlayer(uri ? { uri } : null, (p) => {
    p.loop = true;
    p.timeUpdateEventInterval = 0.25;
  });
  const [progress, setProgress] = useState(0);
  const [expanded, setExpanded] = useState(false);
  // the website's rule (reel-fit.ts): only 9:16 and taller fills the screen; the rest is shown whole
  const [posterSize, setPosterSize] = useState<{ width: number; height: number } | null>(null);
  const [trackSize, setTrackSize] = useState<{ width: number; height: number } | null>(null);
  const fit = reelFit(knownRatio({ width: item.mediaWidth, height: item.mediaHeight }, posterSize, trackSize));

  useEffect(() => {
    applyMuted(player, muted);
  }, [player, muted]);
  useEffect(() => {
    if (active) player.play();
    else player.pause();
  }, [player, active]);
  useEventListener(player, "timeUpdate", ({ currentTime }) => {
    const d = player.duration;
    if (d > 0) setProgress(Math.min(1, currentTime / d));
  });
  useEventListener(player, "videoTrackChange", ({ videoTrack }) => {
    if (videoTrack?.size) setTrackSize(videoTrack.size);
  });

  const caption = [item.title, item.description]
    .filter((t): t is string => !!t && t.trim().length > 0)
    .join(" ");

  return (
    <View style={{ height, backgroundColor: theme.colors.mediaInk }}>
      {poster ? (
        <>
          {/* behind a picture shown whole: a blurred copy of itself, like the website */}
          {fit === "contain" ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={40} /> : null}
          <Image
            source={{ uri: poster }}
            style={StyleSheet.absoluteFill}
            resizeMode={fit}
            onLoad={(e) => setPosterSize(e.nativeEvent.source)}
          />
        </>
      ) : null}
      {uri ? (
        <VideoView
          player={player}
          style={StyleSheet.absoluteFill}
          contentFit={fit}
          nativeControls={false}
        />
      ) : null}
      {/* One tap: sound on / off, like the website. Two quick taps: like it, with a heart (never unlikes). */}
      <MediaTap
        label={muted ? "Reel. Tap to turn sound on" : "Reel. Tap to turn sound off"}
        style={StyleSheet.absoluteFill}
        onSingle={onToggleMute}
        onDouble={() => {
          if (!item.viewerLiked) onReact(item, "like");
        }}
      />
      {/* a mature reel the viewer hasn't turned on: nothing of it was sent — the eye cover over the whole reel */}
      {item.covered ? <MatureCover /> : null}
      <LinearGradient
        colors={[theme.colors.transparent, theme.colors.mediaScrim]}
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: 320,
        }}
        pointerEvents="none"
      />

      <View
        style={{
          position: "absolute",
          right: 12,
          bottom: 64 + COMMENT_BAR,
          alignItems: "center",
          gap: 20,
        }}
      >
        <View>
          <Avatar
            uri={item.publisher.avatarUrl}
            handle={item.publisher.handle}
            size={44}
            ring={false}
            label={`${item.publisher.displayName}'s photo`}
          />
        </View>
        <RailButton
          icon={item.viewerLiked ? "heart" : "heart-outline"}
          label="Like"
          count={item.likesCount}
          active={item.viewerLiked}
          activeColor={theme.colors.gradient[2]}
          onPress={() => onReact(item, "like")}
        />
        <RailButton
          icon="chatbubble-ellipses"
          label="Comments"
          count={item.commentsCount}
          onPress={() => onComments(item)}
        />
        <RailButton
          icon={item.viewerSaved ? "bookmark" : "bookmark-outline"}
          label="Save"
          count={item.savesCount}
          active={item.viewerSaved}
          activeColor={theme.colors.onGradient}
          onPress={() => onReact(item, "save")}
        />
        <RailButton
          icon="arrow-redo"
          label="Share"
          count={item.sharesCount}
          onPress={() =>
            void Share.share({
              message: `${env.apiBaseUrl}/p/${item.id}`,
            }).catch(() => undefined)
          }
        />
      </View>

      <View
        style={{
          position: "absolute",
          left: 16,
          right: 84,
          bottom: 30 + COMMENT_BAR,
          gap: 8,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open ${item.publisher.displayName || item.publisher.handle}'s profile`}
            onPress={() => onOpenProfile(item)}
            hitSlop={6}
            style={{ flexShrink: 1 }}
          >
            <AppText
              variant="heading"
              numberOfLines={1}
              style={{ color: theme.colors.onGradient, fontSize: 17 }}
            >
              @{item.publisher.handle}
            </AppText>
          </Pressable>
          {item.publisher.isVerified ? (
            <Icon
              name="checkmark-circle"
              size={16}
              color={theme.colors.brand}
            />
          ) : null}
          {item.contentType === "ai_video" ? (
            <View
              style={{
                backgroundColor: theme.colors.onGradientSoft,
                borderRadius: 6,
                paddingHorizontal: 6,
                paddingVertical: 2,
              }}
            >
              <AppText
                variant="label"
                style={{ color: theme.colors.onGradient }}
              >
                AI
              </AppText>
            </View>
          ) : null}
          {/* Follow is one tap; unfollowing stays on the profile, never one stray tap away (the website's rule) */}
          {!item.isFollowing && !item.isOwner ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Follow ${item.publisher.displayName || item.publisher.handle}`}
              onPress={() => onFollow(item)}
              hitSlop={6}
              style={({ pressed }) => ({
                marginLeft: 4,
                paddingHorizontal: 12,
                height: 28,
                borderRadius: 14,
                borderWidth: 1,
                borderColor: theme.colors.onGradient,
                alignItems: "center",
                justifyContent: "center",
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <AppText variant="label" style={{ color: theme.colors.onGradient }}>
                Follow
              </AppText>
            </Pressable>
          ) : null}
        </View>
        {caption ? (
          <Pressable
            onPress={() => setExpanded((e) => !e)}
            accessibilityRole="button"
            accessibilityLabel={
              expanded ? "Show less" : "Show the whole caption"
            }
          >
            <AppText
              variant="callout"
              numberOfLines={expanded ? 8 : 2}
              style={{ color: theme.colors.onGradient }}
            >
              {caption}
            </AppText>
          </Pressable>
        ) : null}
      </View>

      {uri ? (
        <View
          style={{
            position: "absolute",
            left: 16,
            right: 16,
            bottom: COMMENT_BAR + 8,
            height: 2.5,
            borderRadius: 2,
            backgroundColor: theme.colors.onGradientFaint,
          }}
        >
          <View
            style={{
              width: `${progress * 100}%`,
              height: "100%",
              borderRadius: 2,
              backgroundColor: theme.colors.onGradient,
            }}
          />
        </View>
      ) : null}
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          height: COMMENT_BAR,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: 12,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: theme.colors.mediaGlassBorder,
          backgroundColor: theme.colors.mediaGlass,
        }}
      >
        {viewerAvatar ? (
          <Image source={{ uri: viewerAvatar }} style={{ width: 32, height: 32, borderRadius: 16 }} accessibilityIgnoresInvertColors />
        ) : (
          <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.onGradientSoft }}>
            <Icon name="person" size={16} color={theme.colors.onGradient} />
          </View>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Add a comment. ${item.commentsCount} comments`}
          onPress={() => onComments(item)}
          style={{
            flex: 1,
            height: 38,
            borderRadius: 19,
            borderWidth: StyleSheet.hairlineWidth,
            borderColor: theme.colors.mediaGlassBorder,
            flexDirection: "row",
            alignItems: "center",
            paddingHorizontal: 14,
            gap: 6,
          }}
        >
          <AppText numberOfLines={1} style={{ flex: 1, color: theme.colors.onMediaMuted }}>
            Add a comment…
          </AppText>
          {item.commentsCount > 0 ? (
            <AppText variant="caption" style={{ color: theme.colors.onMediaMuted }}>
              {compactCount(item.commentsCount)}
            </AppText>
          ) : null}
        </Pressable>
        {!item.isOwner ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Send ${item.publisher.displayName || item.publisher.handle} a gift`}
            onPress={() => onGift(item)}
            style={({ pressed }) => ({
              width: 38,
              height: 38,
              borderRadius: 19,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: theme.colors.onGradientSoft,
              transform: [{ scale: pressed ? 0.92 : 1 }],
            })}
          >
            <Icon name="gift-outline" size={18} color={theme.colors.onGradient} />
          </Pressable>
        ) : null}
      </View>
      {showMute && active && uri ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: "45%",
            alignSelf: "center",
            backgroundColor: theme.colors.mediaScrimSoft,
            borderRadius: 999,
            padding: 12,
          }}
        >
          <Icon
            name={muted ? "volume-mute" : "volume-high"}
            size={22}
            color={theme.colors.onGradient}
          />
        </View>
      ) : null}
    </View>
  );
});

/** The website's comment bar at the foot of every reel. */
const COMMENT_BAR = 56;

/** The reel you were on in each tab, so reopening Reels picks up where you left off (its list is kept too: feed-cache.ts). */
const reelSpot = new Map<string, number>();

export default function ReelsScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  // A full-screen page above the tabs (iOS can't open a tab hidden from its bar). Each reel's frame ends above
  // the home indicator, so the caption and progress line never sit under it.
  const chrome = insets.bottom;
  const height = screenHeight - chrome;
  const focused = useIsFocused();
  const params = useLocalSearchParams<{ tab?: string }>();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const [tab, setTab] = useState<ReelsTab>(
    params.tab === "ai" || params.tab === "following" ? params.tab : "for_you",
  );
  const [muted, setMuted] = useState(false);
  // The sound icon shows for a moment after a tap, then gets out of the way of the video.
  const [showMute, setShowMute] = useState(false);
  const [flashTimer, setFlashTimer] = useState<ReturnType<
    typeof setTimeout
  > | null>(null);
  function toggleMute() {
    setMuted((m) => !m);
    setShowMute(true);
    if (flashTimer) clearTimeout(flashTimer);
    setFlashTimer(setTimeout(() => setShowMute(false), 800));
  }
  const [activeIndex, setActiveIndex] = useState(() => reelSpot.get(params.tab === "ai" || params.tab === "following" ? params.tab : "for_you") ?? 0);
  // the reel whose comments are open in the sheet (the reel keeps its size and keeps playing above it)
  const [commentsFor, setCommentsFor] = useState<FeedItem | null>(null);
  const [giftFor, setGiftFor] = useState<FeedItem | null>(null);
  const me = useMe(signedIn ? (auth.session?.user.id ?? null) : null, signedIn);
  const viewerAvatar = me.state.status === "ready" ? (me.state.me.profile?.avatarUrl ?? null) : null;

  const needsSignIn = tab === "following" && !signedIn;
  const sort: FeedSort =
    tab === "following" && signedIn ? "following" : "for_you";
  const feed = useFeed(
    sort,
    `${auth.session?.user.id ?? "anon"}:${needsSignIn}`,
    { format: "reel", type: tab === "ai" ? "ai_video" : undefined },
  );
  const items = needsSignIn ? [] : feed.items;
  useEffect(() => {
    reelSpot.set(tab, activeIndex);
  }, [tab, activeIndex]);

  // FlatList requires this callback never to change identity; a lazy state initialiser keeps it stable.
  const [onViewable] = useState(
    () =>
      ({
        viewableItems,
      }: {
        viewableItems: { isViewable: boolean; index?: number | null }[];
      }) => {
        const first = viewableItems.find((v) => v.isViewable);
        if (first?.index != null) setActiveIndex(first.index);
      },
  );

  async function onReact(item: FeedItem, type: "like" | "save") {
    if (!signedIn) {
      router.push("/sign-in");
      return;
    }
    await feed.react(item, type);
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.mediaInk }}>
      <View style={{ height }}>
        <StatusBar style="light" />
        {items.length ? (
          <FlatList
            key={tab}
            data={items}
            keyExtractor={(i) => i.id}
            renderItem={({ item, index }) => (
              <Reel
                item={item}
                active={focused && index === activeIndex}
                height={height}
                muted={muted}
                showMute={showMute}
                onToggleMute={toggleMute}
                onReact={(i, t) => void onReact(i, t)}
                onComments={setCommentsFor}
                onGift={(i) => (signedIn ? setGiftFor(i) : router.push("/sign-in"))}
                onFollow={(i) => (signedIn ? void feed.follow(i) : router.push("/sign-in"))}
                onOpenProfile={(i) => router.push({ pathname: "/u/[handle]", params: { handle: i.publisher.handle } })}
                viewerAvatar={viewerAvatar}
              />
            )}
            // read once, when the list mounts (on opening, and on each tab, which remounts it): the reel you were on
            initialScrollIndex={activeIndex > 0 && activeIndex < items.length ? activeIndex : undefined}
            pagingEnabled
            snapToInterval={height}
            decelerationRate="fast"
            showsVerticalScrollIndicator={false}
            getItemLayout={(_, index) => ({
              length: height,
              offset: height * index,
              index,
            })}
            onViewableItemsChanged={onViewable}
            viewabilityConfig={{ itemVisiblePercentThreshold: 80 }}
            onEndReached={() => void feed.loadMore()}
            onEndReachedThreshold={2}
            initialNumToRender={1}
            maxToRenderPerBatch={2}
            windowSize={3}
            contentInsetAdjustmentBehavior="never"
          />
        ) : (
          <View
            style={{
              flex: 1,
              alignItems: "center",
              justifyContent: "center",
              padding: theme.spacing.xl,
              gap: theme.spacing.md,
            }}
          >
            {needsSignIn ? (
              <>
                <AppText
                  variant="title"
                  style={{
                    color: theme.colors.onGradient,
                    textAlign: "center",
                  }}
                >
                  Reels from people you follow
                </AppText>
                <Button
                  label="Sign in"
                  onPress={() => router.push("/sign-in")}
                />
              </>
            ) : feed.status === "loading" || feed.status === "refreshing" ? (
              <ActivityIndicator color={theme.colors.onGradient} />
            ) : (
              <>
                <Icon
                  name={
                    feed.status === "error"
                      ? "cloud-offline-outline"
                      : "film-outline"
                  }
                  size={40}
                  color={theme.colors.onGradientMuted}
                />
                <AppText
                  variant="title"
                  style={{
                    color: theme.colors.onGradient,
                    textAlign: "center",
                  }}
                >
                  {feed.status === "error"
                    ? "Reels couldn't load"
                    : tab === "ai"
                      ? "No AI Reels yet"
                      : "No reels here yet"}
                </AppText>
                {feed.status === "error" ? (
                  <Button
                    label="Try again"
                    variant="outline"
                    icon="refresh"
                    onPress={() => feed.refresh()}
                  />
                ) : null}
              </>
            )}
          </View>
        )}
      </View>

      {/* Top controls over the video: Close · the tab pill · Search. */}
      <View
        style={{
          position: "absolute",
          top: insets.top + 6,
          left: 12,
          right: 12,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
        }}
      >
        <GlassButton
          icon="chevron-back"
          dark
          accessibilityLabel="Back"
          onPress={() =>
            router.canGoBack() ? router.back() : router.navigate("/")
          }
        />
        <View style={{ flex: 1, alignItems: "center" }}>
          <GlassSurface
            dark
            style={{
              flexDirection: "row",
              borderRadius: 999,
              padding: 4,
              height: 42,
            }}
          >
            {TABS.map((t) => {
              const on = t.key === tab;
              return (
                <Pressable
                  key={t.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  onPress={() => {
                    setActiveIndex(reelSpot.get(t.key) ?? 0);
                    setTab(t.key);
                  }}
                  style={{
                    flexDirection: "row",
                    gap: 5,
                    paddingHorizontal: 12,
                    borderRadius: 999,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: on
                      ? theme.colors.onMedia
                      : theme.colors.transparent,
                  }}
                >
                  {t.key === "ai" ? (
                    <View
                      style={{
                        backgroundColor: theme.colors.brand,
                        borderRadius: 5,
                        paddingHorizontal: 4,
                        paddingVertical: 1,
                      }}
                    >
                      <AppText
                        variant="label"
                        style={{ color: theme.colors.onMedia, fontSize: 10 }}
                      >
                        AI
                      </AppText>
                    </View>
                  ) : null}
                  <AppText
                    variant="bodyStrong"
                    numberOfLines={1}
                    style={{
                      fontSize: 14,
                      // Over video the glass is dark in both themes, so the unselected tabs are white.
                      color: on
                        ? theme.colors.mediaInk
                        : theme.colors.onMediaMuted,
                    }}
                  >
                    {t.key === "ai" ? "Reels" : t.label}
                  </AppText>
                </Pressable>
              );
            })}
          </GlassSurface>
        </View>
        <GlassButton
          icon="search"
          dark
          accessibilityLabel="Search"
          onPress={() => router.push("/search")}
        />
      </View>
      <GiftSheet
        visible={!!giftFor}
        conversationId={null}
        postId={giftFor?.id ?? null}
        recipients={giftFor ? [{ userId: giftFor.publisher.id, name: giftFor.publisher.displayName || `@${giftFor.publisher.handle}`, avatarUrl: giftFor.publisher.avatarUrl }] : []}
        onClose={() => setGiftFor(null)}
        onPosted={() => giftFor && feed.patch({ ...giftFor, commentsCount: giftFor.commentsCount + 1 })}
      />
      <CommentsSheet
        item={commentsFor}
        signedIn={signedIn}
        onClose={() => setCommentsFor(null)}
        onNeedSignIn={() => router.push("/sign-in")}
        onPosted={(i) => {
          const fresh = { ...i, commentsCount: i.commentsCount + 1 };
          feed.patch(fresh);
          setCommentsFor(fresh);
        }}
      />
    </View>
  );
}
