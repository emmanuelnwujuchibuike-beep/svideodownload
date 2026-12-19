/**
 * A subscribed Exclusive post in the stream (website features/sub/exclusive-feed.tsx ExclusivePost / FeedCard): the
 * creator and the membership chip, the post's own media — a video plays muted while the card is on screen — with the
 * viewer's @handle across it as a watermark, the 18+ and item chips, a like, and the caption. A tap opens the post in
 * full (app/exclusive-post.tsx: every item, links re-checked by the server). No share, save or repost: exclusive posts
 * never leave Frenz.
 */
import type { ExclusiveCreator, ExclusivePost } from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { useVideoPlayer, VideoView, type VideoPlayer } from "expo-video";
import { useEffect, useState } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";

import { GlassButton } from "@/components/Glass";
import { AppText, Avatar, Icon } from "@/components/ui";
import { getApi } from "@/lib/api";
import { relativeTime } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

import { reportExclusivePost } from "./report-exclusive";

import { membershipChip } from "./exclusive-rules";
import { MatureChip } from "./MatureChip";

function playWhen(player: VideoPlayer, on: boolean) {
  if (on) player.play();
  else player.pause();
}

function muteOn(player: VideoPlayer, m: boolean) {
  player.muted = m;
}

function CardVideo({ uri, poster, active }: { uri: string; poster: string | null; active: boolean }) {
  const [muted, setMuted] = useState(true);
  const [framed, setFramed] = useState(false);
  const player = useVideoPlayer(uri, (p) => {
    p.loop = true;
    p.muted = true;
    p.audioMixingMode = "auto";
  });
  useEffect(() => playWhen(player, active), [player, active]);
  const toggle = () => {
    const next = !muted;
    muteOn(player, next);
    setMuted(next);
  };
  return (
    <>
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="cover" nativeControls={false} allowsPictureInPicture={false} surfaceType="textureView" onFirstFrameRender={() => setFramed(true)} />
      {poster && !framed ? <Image source={{ uri: poster }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
      {active ? (
        <View style={{ position: "absolute", right: 12, bottom: 12 }}>
          <GlassButton icon={muted ? "volume-mute" : "volume-high"} dark size={34} accessibilityLabel={muted ? "Turn sound on" : "Turn sound off"} onPress={toggle} />
        </View>
      ) : null}
    </>
  );
}

/** The post's own shape, kept between 4:5 tall and 1.91:1 wide (as the feed does). */
function ratioOf(post: ExclusivePost): number {
  const w = post.mediaWidth ?? 0;
  const h = post.mediaHeight ?? 0;
  if (!w || !h) return 4 / 5;
  return Math.min(1.91, Math.max(0.8, w / h));
}

export function ExclusivePostCard({ post, creator, active, viewerHandle, onAgeLocked }: { post: ExclusivePost; creator: ExclusiveCreator | undefined; active: boolean; viewerHandle: string | null; onAgeLocked(): void }) {
  const { theme } = useTheme();
  const router = useRouter();
  const [liked, setLiked] = useState(!!post.viewerLiked);
  const chip = membershipChip(creator?.accessUntil);
  const open = () => (post.ageLocked ? onAgeLocked() : router.push({ pathname: "/exclusive-post", params: { id: post.id } }));
  const like = () => {
    const next = !liked;
    setLiked(next);
    getApi()
      .likeExclusive(post.id, next)
      .catch(() => setLiked(!next));
  };
  const still = post.mediaKind === "image" ? (post.mediaUrl ?? post.previewUrl) : post.previewUrl;
  return (
    <View style={{ backgroundColor: theme.colors.surface, borderBottomWidth: 8, borderBottomColor: theme.colors.background }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12 }}>
        {creator ? <Avatar uri={creator.avatarUrl} size={40} label={creator.name} handle={creator.handle} /> : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppText variant="bodyStrong" numberOfLines={1}>
            {creator?.name ?? "Exclusive"}
          </AppText>
          <AppText variant="caption" tone="secondary" numberOfLines={1}>
            {creator ? `@${creator.handle} · ` : ""}
            {relativeTime(post.createdAt)}
          </AppText>
        </View>
        {creator?.self ? (
          <View style={{ borderRadius: theme.radius.pill, backgroundColor: theme.colors.accentSoft, paddingHorizontal: 10, paddingVertical: 4 }}>
            <AppText variant="caption" style={{ color: theme.colors.accentInk }}>
              Your post
            </AppText>
          </View>
        ) : chip ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4, borderRadius: theme.radius.pill, backgroundColor: chip.tone === "ended" ? theme.colors.fill : theme.colors.accentSoft, paddingHorizontal: 10, paddingVertical: 4 }}>
            <Icon name={chip.tone === "active" ? "checkmark" : "time-outline"} size={13} color={chip.tone === "ended" ? theme.colors.textSecondary : theme.colors.accentInk} />
            <AppText variant="caption" style={{ color: chip.tone === "ended" ? theme.colors.textSecondary : theme.colors.accentInk }}>
              {chip.text}
            </AppText>
          </View>
        ) : null}
        {creator?.self ? null : (
          <Pressable accessibilityRole="button" accessibilityLabel="Report this post" hitSlop={10} onPress={() => reportExclusivePost(post.id)}>
            <Icon name="ellipsis-horizontal" size={20} color={theme.colors.textSecondary} />
          </Pressable>
        )}
      </View>

      <Pressable accessibilityRole="button" accessibilityLabel={post.ageLocked ? "Mature post. Confirm your age to open it." : "Open exclusive post"} onPress={open} style={{ width: "100%", aspectRatio: post.ageLocked ? 4 / 5 : ratioOf(post), overflow: "hidden", backgroundColor: post.ageLocked ? theme.colors.mediaInk : theme.colors.fill }}>
        {post.ageLocked ? (
          <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", gap: 6, padding: 24 }}>
            <AppText variant="largeTitle" style={{ color: theme.colors.onMedia }}>
              18+
            </AppText>
            <AppText variant="bodyStrong" style={{ color: theme.colors.onMedia }}>
              Mature post
            </AppText>
            <AppText variant="caption" style={{ color: theme.colors.onMediaMuted }}>
              Tap to confirm your age
            </AppText>
          </View>
        ) : post.mediaKind === "video" && post.mediaUrl ? (
          <CardVideo uri={post.mediaUrl} poster={post.previewUrl} active={active} />
        ) : still ? (
          <Image source={{ uri: still }} resizeMode="cover" style={StyleSheet.absoluteFill} />
        ) : (
          <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
            <Icon name={post.hasVideo ? "film-outline" : "images-outline"} size={32} color={theme.colors.textSecondary} />
          </View>
        )}
        {/* the viewer's own handle across the picture: a screenshot names who took it */}
        {viewerHandle && !post.ageLocked ? (
          <View pointerEvents="none" style={{ position: "absolute", top: "46%", alignSelf: "center" }}>
            <AppText variant="caption" style={{ color: theme.colors.onMediaMuted }}>
              @{viewerHandle}
            </AppText>
          </View>
        ) : null}
        <View pointerEvents="none" style={{ position: "absolute", top: 12, left: 12, flexDirection: "row", gap: 6 }}>
          {post.hidden ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4, borderRadius: theme.radius.pill, backgroundColor: theme.colors.mediaScrim, paddingHorizontal: 10, paddingVertical: 4 }}>
              <Icon name="eye-off-outline" size={13} color={theme.colors.onMedia} />
              <AppText variant="caption" style={{ color: theme.colors.onMedia }}>
                Subscribers only
              </AppText>
            </View>
          ) : null}
        </View>
        <View pointerEvents="none" style={{ position: "absolute", top: 12, right: 12, flexDirection: "row", alignItems: "center", gap: 4, borderRadius: theme.radius.pill, backgroundColor: theme.colors.mediaScrim, paddingHorizontal: 10, paddingVertical: 4 }}>
          <Icon name={post.hasVideo ? "film-outline" : "images-outline"} size={13} color={theme.colors.onMedia} />
          <AppText variant="caption" style={{ color: theme.colors.onMedia }}>
            {post.items}
          </AppText>
        </View>
        {post.mature && !post.ageLocked ? (
          <View pointerEvents="none" style={{ position: "absolute", bottom: 12, left: 12 }}>
            <MatureChip />
          </View>
        ) : null}
      </Pressable>

      {!post.ageLocked ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16, paddingHorizontal: 16, paddingTop: 10 }}>
          <Pressable accessibilityRole="button" accessibilityLabel={liked ? "Unlike" : "Like"} accessibilityState={{ selected: liked }} onPress={like} hitSlop={8}>
            <Icon name={liked ? "heart" : "heart-outline"} size={26} color={liked ? theme.colors.gradient[2] : theme.colors.text} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Open and comment" onPress={open} hitSlop={8}>
            <Icon name="chatbubble-outline" size={24} color={theme.colors.text} />
          </Pressable>
          <View style={{ flex: 1 }} />
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Icon name="lock-closed" size={13} color={theme.colors.accentInk} />
            <AppText variant="caption" style={{ color: theme.colors.accentInk }}>
              Exclusive
            </AppText>
          </View>
        </View>
      ) : null}
      {post.caption ? (
        <AppText numberOfLines={3} style={{ paddingHorizontal: 16, paddingTop: 8, paddingBottom: 14 }}>
          {post.caption}
        </AppText>
      ) : (
        <View style={{ height: 12 }} />
      )}
    </View>
  );
}
