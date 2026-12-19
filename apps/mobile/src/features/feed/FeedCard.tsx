/**
 * One post, after design/Feed.dc.html: the author row (avatar, name, tick, time,
 * Following), the media edge to edge, then heart · comment · share and save on the
 * right, the count beside the heart, and the caption. Every number is the post's
 * own — nothing is padded or invented.
 */
import type { FeedItem } from "@frenzsave/sdk";
import { VideoView, type VideoPlayer } from "expo-video";
import { useRouter } from "expo-router";

import { holders, onPlayer, usePooledPlayer } from "@/features/video/player-pool";
import { memo, useEffect, useState, useSyncExternalStore } from "react";
import { Animated, Easing, Image, Pressable, Share, StyleSheet, Text, View } from "react-native";

import { GlassButton } from "@/components/Glass";
import { AppText, Avatar, Icon } from "@/components/ui";
import { MatureCover } from "@/features/mature/MatureCover";
import { env } from "@/lib/env";
import { compactCount, relativeTime } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

import { AlbumMedia, Caption, CommentPreviewRow, ReactionRow, reactionGlyph, RepostLine } from "./CardParts";
import { albumOf, mediaPlan, type MediaPlan } from "./feed-state";
import { doubleTapAction } from "./media-tap";
import { MediaTap } from "./MediaTap";
import { postLink } from "./PostMenu";
import { setReelLead } from "./reel-lead";

/**
 * The feed's sound setting, shared by every card: videos start muted (like Instagram and X); a tap turns sound on
 * for the rest of the visit.
 */
let feedMuted = true;
const muteListeners = new Set<() => void>();
function setFeedMuted(m: boolean) {
  feedMuted = m;
  muteListeners.forEach((l) => l());
}
function useFeedMuted(): boolean {
  return useSyncExternalStore(
    (l) => {
      muteListeners.add(l);
      return () => muteListeners.delete(l);
    },
    () => feedMuted,
  );
}

/**
 * A feed video (owner 2026-12-18): it plays by itself while it is the post in view and the page is on screen, and
 * stops the moment you scroll past it or leave the page. It plays in the card, not in the iOS player.
 *
 * Instant start, like TikTok (owner 2026-12-18): the video in view and the ones either side of it are "warm" — they
 * already have a player that has loaded and drawn its first frame behind the poster — so when you scroll to one it
 * is already on screen and simply starts. Everything further away is just its poster, so a long feed never decodes
 * videos nobody is near.
 */
function VideoMedia({ plan, playing, warm, views, onFirstFrame }: { plan: Extract<MediaPlan, { kind: "video" }>; playing: boolean; warm: boolean; views: number; onFirstFrame?: () => void }) {
  const { theme } = useTheme();
  return (
    <View style={{ width: "100%", aspectRatio: plan.aspect, backgroundColor: theme.colors.fill }}>
      {playing || warm ? (
        <FeedVideo uri={plan.uri} poster={plan.poster} active={playing} onFirstFrame={onFirstFrame} />
      ) : plan.poster ? (
        <Image source={{ uri: plan.poster }} style={StyleSheet.absoluteFill} resizeMode="cover" />
      ) : null}
      {!playing ? (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
          <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: theme.colors.onGradientSoft, alignItems: "center", justifyContent: "center" }}>
            <Icon name="play" size={28} color={theme.colors.onGradient} />
          </View>
        </View>
      ) : null}
      {/* the post's own view count, like the website's ▶ 1.2K */}
      {views > 0 ? (
        <View pointerEvents="none" style={{ position: "absolute", left: 10, bottom: 10, flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: theme.radius.pill, backgroundColor: theme.colors.mediaScrim }}>
          <Icon name="play" size={12} color={theme.colors.onGradient} />
          <AppText variant="caption" style={{ color: theme.colors.onGradient, fontWeight: "700" }}>
            {compactCount(views)}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

function applyMuted(player: VideoPlayer, muted: boolean) {
  onPlayer(player, (p) => {
    p.muted = muted;
  });
}

/** The feed's sound: the shared mute, and other apps' music keeps playing while muted (sound on takes over, as on Instagram). */
function feedSound(player: VideoPlayer) {
  onPlayer(player, (p) => {
    p.muted = feedMuted;
    p.audioMixingMode = "auto";
  });
}

function playWhen(player: VideoPlayer, on: boolean) {
  onPlayer(player, (p) => (on ? p.play() : p.pause()));
}

function FeedVideo({ uri, poster, active, onFirstFrame }: { uri: string; poster: string | null; active: boolean; onFirstFrame?: () => void }) {
  const muted = useFeedMuted();
  // made (and loading) as soon as the card is warm, before it is in view; it plays only once it is. Pooled, so Reels
  // takes over this very player when the video is tapped.
  const player = usePooledPlayer(uri)!;
  const [framed, setFramed] = useState(false);
  useEffect(() => {
    applyMuted(player, muted);
  }, [player, muted]);
  useEffect(() => {
    if (active) {
      // back from Reels: the feed's own sound setting again
      feedSound(player);
    }
    // leaving the feed for Reels: Reels holds this player too and is playing it, so the feed doesn't pause it
    if (!active && holders(uri) > 1) return;
    playWhen(player, active);
  }, [player, active, uri]);
  return (
    <>
      {/* a TextureView on Android, so it scrolls and layers with the poster cleanly */}
      <VideoView
        player={player}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
        nativeControls={false}
        allowsPictureInPicture={false}
        surfaceType="textureView"
        onFirstFrameRender={() => {
          setFramed(true);
          onFirstFrame?.();
        }}
      />
      {/* the poster covers it until the first frame is drawn, so there is never a black flash */}
      {poster && !framed ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
      {!active ? null : (
        <>
      {/* a single tap on the video also turns sound on or off (MediaTap, in the card) */}
      <View style={{ position: "absolute", right: 12, bottom: 12 }}>
        <GlassButton icon={muted ? "volume-mute" : "volume-high"} dark size={34} accessibilityLabel={muted ? "Turn sound on" : "Turn sound off"} onPress={() => setFeedMuted(!muted)} />
      </View>
        </>
      )}
    </>
  );
}

function Action({
  icon,
  label,
  count,
  active,
  activeColor,
  onPress,
  onLongPress,
  glyph,
}: {
  icon: React.ComponentProps<typeof Icon>["name"];
  label: string;
  count?: number;
  active?: boolean;
  activeColor?: string;
  onPress?: () => void;
  /** Long-press (the heart: the Wow flavours). */
  onLongPress?: () => void;
  /** An emoji drawn in place of the icon (your Wow flavour). */
  glyph?: string | null;
}) {
  const { theme } = useTheme();
  const color = active
    ? (activeColor ?? theme.colors.accentInk)
    : theme.colors.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={count !== undefined ? `${label}, ${count}` : label}
      accessibilityState={{ selected: !!active, disabled: !onPress }}
      disabled={!onPress}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={300}
      hitSlop={8}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        opacity: pressed ? 0.6 : 1,
        transform: [{ scale: pressed ? 0.92 : 1 }],
      })}
    >
      {glyph ? <Text style={{ fontSize: 22 }}>{glyph}</Text> : <Icon name={icon} size={25} color={color} />}
      {count !== undefined && count > 0 ? (
        <AppText variant="bodyStrong" style={{ fontSize: 14, color }}>
          {compactCount(count)}
        </AppText>
      ) : null}
    </Pressable>
  );
}

/**
 * Repost, with a moment that shows it happened (owner 2026-12-19): the arrows spin a full turn and pop, and a
 * "Reposted" chip floats up from the button. Undoing a repost just turns it back, quietly.
 */
function RepostAction({ item, onPress }: { item: FeedItem; onPress?: () => void }) {
  const { theme } = useTheme();
  const [spin] = useState(() => new Animated.Value(0));
  const [chip] = useState(() => new Animated.Value(0));
  const [shown, setShown] = useState(false);
  const go = () => {
    if (!onPress) return;
    if (!item.viewerReposted) {
      spin.setValue(0);
      chip.setValue(0);
      setShown(true);
      Animated.parallel([
        Animated.timing(spin, { toValue: 1, duration: 520, easing: Easing.out(Easing.back(1.6)), useNativeDriver: true }),
        Animated.sequence([
          Animated.timing(chip, { toValue: 1, duration: 260, useNativeDriver: true }),
          Animated.timing(chip, { toValue: 2, duration: 420, delay: 520, useNativeDriver: true }),
        ]),
      ]).start(() => setShown(false));
    }
    onPress();
  };
  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] });
  const scale = spin.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.35, 1] });
  return (
    <View>
      <Animated.View style={{ transform: [{ rotate }, { scale }] }}>
        <Action icon="repeat" label={item.viewerReposted ? "Undo repost" : "Repost"} count={item.repostsCount} active={!!item.viewerReposted} activeColor={theme.colors.accentInk} onPress={onPress ? go : undefined} />
      </Animated.View>
      {shown ? (
        <Animated.View
          pointerEvents="none"
          style={{
            position: "absolute",
            bottom: 34,
            left: -18,
            paddingHorizontal: 10,
            paddingVertical: 4,
            borderRadius: theme.radius.pill,
            backgroundColor: theme.colors.accent,
            opacity: chip.interpolate({ inputRange: [0, 1, 2], outputRange: [0, 1, 0] }),
            transform: [{ translateY: chip.interpolate({ inputRange: [0, 1, 2], outputRange: [8, 0, -14] }) }, { scale: chip.interpolate({ inputRange: [0, 1, 2], outputRange: [0.7, 1, 1] }) }],
          }}
        >
          <AppText variant="caption" style={{ color: theme.colors.onGradient, fontWeight: "700" }}>
            Reposted
          </AppText>
        </Animated.View>
      ) : null}
    </View>
  );
}

export const FeedCard = memo(function FeedCard({
  item,
  onReact,
  onNeedSignIn,
  signedIn,
  onComments,
  playing = false,
  warm = false,
  onFirstFrame,
  onWow,
  onRepost,
  onFollow,
  onMenu,
  onGift,
}: {
  item: FeedItem;
  /** Long-press the heart: like with a Wow flavour (null = a plain like). */
  onWow?(item: FeedItem, emotion: string | null): void;
  onRepost?(item: FeedItem): void;
  onFollow?(item: FeedItem): void;
  /** The ⋯ menu (PostMenu). */
  onMenu?(item: FeedItem): void;
  /** Send a sticker gift on this post (lands in its comments). */
  onGift?(item: FeedItem): void;
  /** This post is the one in view on a page that is on screen: its video plays. */
  playing?: boolean;
  /** Near the post in view: its video loads now (behind the poster) so it starts the instant it is in view. */
  warm?: boolean;
  /** Its video has drawn its first frame (the feed uses this to open already playing). */
  onFirstFrame?(item: FeedItem): void;
  onReact(item: FeedItem, type: "like" | "save"): void;
  onNeedSignIn(): void;
  signedIn: boolean;
  /** Opens the post with its comments; leave out where the comments are already on screen. */
  onComments?(item: FeedItem): void;
}) {
  const { theme } = useTheme();
  const plan = mediaPlan(item, env.streamCustomerCode);
  const caption = [item.title, item.description]
    .filter((t): t is string => !!t && t.trim().length > 0)
    .join("\n");
  const react = (type: "like" | "save") =>
    signedIn ? onReact(item, type) : onNeedSignIn();
  const [picking, setPicking] = useState(false);
  const album = albumOf(item);
  const signed = (run?: (i: FeedItem) => void) => (run ? () => (signedIn ? run(item) : onNeedSignIn()) : undefined);
  const router = useRouter();
  const openReel = () => {
    setReelLead(item);
    router.push({ pathname: "/reels", params: { post: item.id } });
  };

  return (
    <View style={{ gap: theme.spacing.md, paddingBottom: theme.spacing.lg }}>
      <RepostLine item={item} />
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.md,
          paddingHorizontal: theme.spacing.lg,
        }}
      >
        <Avatar
          uri={item.publisher.avatarUrl}
          handle={item.publisher.handle}
          size={42}
          ring={false}
          label={`${item.publisher.displayName}'s photo`}
        />
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <AppText
              variant="bodyStrong"
              numberOfLines={1}
              style={{ flexShrink: 1 }}
            >
              {item.publisher.displayName || item.publisher.handle}
            </AppText>
            {item.publisher.isVerified ? (
              <Icon
                name="checkmark-circle"
                size={15}
                color={theme.colors.brand}
              />
            ) : null}
            <AppText variant="caption" tone="secondary">
              · {relativeTime(item.createdAt)}
            </AppText>
          </View>
          {item.isFollowing ? (
            <AppText variant="caption" tone="accent">
              Following
            </AppText>
          ) : (
            <AppText variant="caption" tone="secondary">
              @{item.publisher.handle}
            </AppText>
          )}
        </View>
        {item.contentType ? (
          <AppText variant="label" tone="accent">
            AI
          </AppText>
        ) : null}
        {/* Follow is one tap; unfollowing stays in the ⋯ menu, never one stray tap away (the website's rule) */}
        {onFollow && !item.isFollowing && !item.isOwner ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`Follow ${item.publisher.displayName}`} onPress={signed(onFollow)} hitSlop={10}>
            <AppText variant="caption" tone="accent" style={{ fontWeight: "800", fontSize: 14 }}>
              Follow
            </AppText>
          </Pressable>
        ) : null}
        {onMenu ? (
          <Pressable accessibilityRole="button" accessibilityLabel="More options" onPress={() => onMenu(item)} hitSlop={10}>
            <Icon name="ellipsis-horizontal" size={22} color={theme.colors.textSecondary} />
          </Pressable>
        ) : null}
      </View>

      {item.covered ? (
        // a mature post the viewer hasn't turned on: nothing of it was sent; the eye cover leads to Settings
        <View style={{ width: "100%", aspectRatio: 4 / 5 }}>
          <MatureCover />
        </View>
      ) : album ? (
        // an album pages sideways: each slide takes its own taps, so the swipe is never caught by a tap layer above it
        <AlbumMedia
          slides={album}
          aspect={plan.kind === "none" ? 1 : plan.aspect}
          label={item.title || "Album"}
          onDouble={() => {
            const act = doubleTapAction(item.viewerLiked, signedIn);
            if (act === "sign-in") onNeedSignIn();
            else if (act === "like") onReact(item, "like");
          }}
        />
      ) : plan.kind === "image" || plan.kind === "video" ? (
        <MediaTap
          label={item.title || (plan.kind === "video" ? "Video" : "Post")}
          // one tap on a video opens it in Reels (the speaker button mutes); two taps anywhere on the media: like
          onSingle={plan.kind === "video" ? () => openReel() : undefined}
          onDouble={() => {
            const act = doubleTapAction(item.viewerLiked, signedIn);
            if (act === "sign-in") onNeedSignIn();
            else if (act === "like") onReact(item, "like");
          }}
        >
      {plan.kind === "image" ? (
        <Image
          source={{ uri: plan.uri }}
          accessibilityLabel={item.title || "Post image"}
          resizeMode="cover"
          style={{
            width: "100%",
            aspectRatio: plan.aspect,
            backgroundColor: theme.colors.fill,
          }}
        />
      ) : plan.kind === "video" ? (
        <VideoMedia plan={plan} playing={playing} warm={warm} views={item.viewsCount} onFirstFrame={onFirstFrame ? () => onFirstFrame(item) : undefined} />
      ) : null}
        </MediaTap>
      ) : null}

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.xl,
          paddingHorizontal: theme.spacing.lg,
        }}
      >
        <Action
          icon={item.viewerLiked ? "heart" : "heart-outline"}
          label={item.viewerReactionEmotion ? `Wow, ${item.viewerReactionEmotion}` : "Like"}
          count={item.likesCount}
          active={item.viewerLiked}
          activeColor={theme.colors.gradient[2]}
          glyph={item.viewerLiked ? reactionGlyph(item.viewerReactionEmotion) : null}
          onPress={() => (picking ? setPicking(false) : react("like"))}
          onLongPress={onWow ? () => (signedIn ? setPicking((v) => !v) : onNeedSignIn()) : undefined}
        />
        <Action
          icon="chatbubble-outline"
          label="Comments"
          count={item.commentsCount}
          onPress={onComments ? () => onComments(item) : undefined}
        />
        {onRepost ? (
          <RepostAction item={item} onPress={signed(onRepost)} />
        ) : null}
        {onGift && !item.isOwner ? <Action icon="gift-outline" label="Gift" onPress={signed(onGift)} /> : null}
        <Action
          icon="paper-plane-outline"
          label="Send"
          onPress={() =>
            void Share.share({
              message: postLink(item.id),
            }).catch(() => undefined)
          }
        />
        <View style={{ flex: 1 }} />
        <Action
          icon={item.viewerSaved ? "bookmark" : "bookmark-outline"}
          label="Save"
          active={item.viewerSaved}
          onPress={() => react("save")}
        />
      </View>

      {picking && onWow ? (
        <ReactionRow
          current={item.viewerReactionEmotion}
          onPick={(emotion) => {
            setPicking(false);
            onWow(item, emotion);
          }}
        />
      ) : null}

      {caption ? <Caption handle={item.publisher.handle} text={caption} /> : null}
      <CommentPreviewRow item={item} onOpen={onComments ? () => onComments(item) : undefined} />
    </View>
  );
});
