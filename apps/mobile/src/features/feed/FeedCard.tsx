/**
 * One post, after design/Feed.dc.html: the author row (avatar, name, tick, time,
 * Following), the media edge to edge, then heart · comment · share and save on the
 * right, the count beside the heart, and the caption. Every number is the post's
 * own — nothing is padded or invented.
 */
import type { FeedItem } from "@frenzsave/sdk";
import { useVideoPlayer, VideoView, type VideoPlayer } from "expo-video";
import { memo, useEffect, useSyncExternalStore } from "react";
import { Image, Pressable, Share, StyleSheet, View } from "react-native";

import { GlassButton } from "@/components/Glass";
import { AppText, Avatar, Icon } from "@/components/ui";
import { env } from "@/lib/env";
import { compactCount, relativeTime } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

import { mediaPlan, type MediaPlan } from "./feed-state";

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
 * stops the moment you scroll past it or leave the page. It plays in the card, not in the iOS player. Only the
 * video in view has a player at all: the rest are their poster, so a scrolling feed never decodes videos nobody
 * is looking at.
 */
function VideoMedia({ plan, playing }: { plan: Extract<MediaPlan, { kind: "video" }>; playing: boolean }) {
  const { theme } = useTheme();
  return (
    <View style={{ width: "100%", aspectRatio: plan.aspect, backgroundColor: theme.colors.fill }}>
      {plan.poster ? <Image source={{ uri: plan.poster }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
      {playing ? (
        <PlayingVideo uri={plan.uri} />
      ) : (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
          <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: theme.colors.onGradientSoft, alignItems: "center", justifyContent: "center" }}>
            <Icon name="play" size={28} color={theme.colors.onGradient} />
          </View>
        </View>
      )}
    </View>
  );
}

function applyMuted(player: VideoPlayer, muted: boolean) {
  player.muted = muted;
}

function PlayingVideo({ uri }: { uri: string }) {
  const muted = useFeedMuted();
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = feedMuted;
    p.play();
  });
  useEffect(() => {
    applyMuted(player, muted);
  }, [player, muted]);
  return (
    <>
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} allowsPictureInPicture={false} />
      {/* Tap the video to turn sound on or off. */}
      <Pressable accessibilityRole="button" accessibilityLabel={muted ? "Turn sound on" : "Turn sound off"} onPress={() => setFeedMuted(!muted)} style={StyleSheet.absoluteFill} />
      <View style={{ position: "absolute", right: 12, bottom: 12 }}>
        <GlassButton icon={muted ? "volume-mute" : "volume-high"} dark size={34} accessibilityLabel={muted ? "Turn sound on" : "Turn sound off"} onPress={() => setFeedMuted(!muted)} />
      </View>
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
}: {
  icon: React.ComponentProps<typeof Icon>["name"];
  label: string;
  count?: number;
  active?: boolean;
  activeColor?: string;
  onPress?: () => void;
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
      hitSlop={8}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        opacity: pressed ? 0.6 : 1,
        transform: [{ scale: pressed ? 0.92 : 1 }],
      })}
    >
      <Icon name={icon} size={25} color={color} />
      {count !== undefined && count > 0 ? (
        <AppText variant="bodyStrong" style={{ fontSize: 14, color }}>
          {compactCount(count)}
        </AppText>
      ) : null}
    </Pressable>
  );
}

export const FeedCard = memo(function FeedCard({
  item,
  onReact,
  onNeedSignIn,
  signedIn,
  onComments,
  playing = false,
}: {
  item: FeedItem;
  /** This post is the one in view on a page that is on screen: its video plays. */
  playing?: boolean;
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

  return (
    <View style={{ gap: theme.spacing.md, paddingBottom: theme.spacing.lg }}>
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
      </View>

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
        <VideoMedia plan={plan} playing={playing} />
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
          label="Like"
          count={item.likesCount}
          active={item.viewerLiked}
          activeColor={theme.colors.gradient[2]}
          onPress={() => react("like")}
        />
        <Action
          icon="chatbubble-outline"
          label="Comments"
          count={item.commentsCount}
          onPress={onComments ? () => onComments(item) : undefined}
        />
        <Action
          icon="paper-plane-outline"
          label="Share"
          onPress={() =>
            void Share.share({
              message: `${env.apiBaseUrl}/p/${item.id}`,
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

      {caption ? (
        <AppText
          variant="callout"
          numberOfLines={3}
          style={{ paddingHorizontal: theme.spacing.lg }}
        >
          <AppText variant="bodyStrong" style={{ fontSize: 15 }}>
            {item.publisher.handle}{" "}
          </AppText>
          {caption}
        </AppText>
      ) : null}
    </View>
  );
});
