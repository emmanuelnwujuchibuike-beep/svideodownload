/**
 * Reels, after design/frenz-reels.html: full-screen vertical videos, one per swipe.
 * Top: a glass Close, a glass pill of tabs (For You · Following · AI Reels) with the
 * white sliding pill, and Search. Right rail: the creator, heart, comments, save,
 * share, each with its real count. Bottom left: @handle, the caption, a progress line.
 *
 * Only the reel on screen plays; the one above and below are mounted (ready) but
 * paused, and nothing further away exists — no decoding nobody watches (the
 * website's no-heat rule).
 */
import type { FeedItem, FeedSort } from "@frenzsave/sdk";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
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
import { useFeed } from "@/features/feed/use-feed";
import { env } from "@/lib/env";
import { compactCount } from "@/lib/format";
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
        size={32}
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
  onToggleMute,
  onReact,
}: {
  item: FeedItem;
  active: boolean;
  height: number;
  muted: boolean;
  onToggleMute(): void;
  onReact(item: FeedItem, type: "like" | "save"): void;
}) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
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

  const caption = [item.title, item.description]
    .filter((t): t is string => !!t && t.trim().length > 0)
    .join(" ");

  return (
    <View style={{ height, backgroundColor: "black" }}>
      {poster ? (
        <Image
          source={{ uri: poster }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
        />
      ) : null}
      {uri ? (
        <VideoView
          player={player}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          nativeControls={false}
        />
      ) : null}
      {/* Tap anywhere to mute / unmute, like the website. */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={muted ? "Turn sound on" : "Turn sound off"}
        onPress={onToggleMute}
        style={StyleSheet.absoluteFill}
      />
      <LinearGradient
        colors={["transparent", "rgba(0,0,0,0.65)"]}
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
          bottom: insets.bottom + 96,
          alignItems: "center",
          gap: 18,
        }}
      >
        <View>
          <Avatar
            uri={item.publisher.avatarUrl}
            size={50}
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
          bottom: insets.bottom + 92,
          gap: 8,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <AppText
            variant="heading"
            style={{ color: theme.colors.onGradient, fontSize: 17 }}
          >
            @{item.publisher.handle}
          </AppText>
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
            bottom: insets.bottom + 80,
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
      {muted && active && uri ? (
        <View
          pointerEvents="none"
          style={{
            position: "absolute",
            top: "46%",
            alignSelf: "center",
            backgroundColor: "rgba(0,0,0,0.45)",
            borderRadius: 999,
            padding: 12,
          }}
        >
          <Icon name="volume-mute" size={22} color={theme.colors.onGradient} />
        </View>
      ) : null}
    </View>
  );
});

export default function ReelsScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const params = useLocalSearchParams<{ tab?: string }>();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const [tab, setTab] = useState<ReelsTab>(
    params.tab === "ai" || params.tab === "following" ? params.tab : "for_you",
  );
  const [muted, setMuted] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const needsSignIn = tab === "following" && !signedIn;
  const sort: FeedSort =
    tab === "following" && signedIn ? "following" : "for_you";
  const feed = useFeed(
    sort,
    `${auth.session?.user.id ?? "anon"}:${needsSignIn}`,
    { format: "reel", type: tab === "ai" ? "ai_video" : undefined },
  );
  const items = needsSignIn ? [] : feed.items;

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
    <View style={{ flex: 1, backgroundColor: "black" }}>
      <StatusBar style="light" />
      {items.length ? (
        <FlatList
          key={tab}
          data={items}
          keyExtractor={(i) => i.id}
          renderItem={({ item, index }) => (
            <Reel
              item={item}
              active={index === activeIndex}
              height={height}
              muted={muted}
              onToggleMute={() => setMuted((m) => !m)}
              onReact={(i, t) => void onReact(i, t)}
            />
          )}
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
                style={{ color: theme.colors.onGradient, textAlign: "center" }}
              >
                Reels from people you follow
              </AppText>
              <Button label="Sign in" onPress={() => router.push("/sign-in")} />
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
                style={{ color: theme.colors.onGradient, textAlign: "center" }}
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
          icon="close"
          accessibilityLabel="Close Reels"
          onPress={() => router.back()}
        />
        <GlassSurface
          style={{
            flex: 1,
            flexDirection: "row",
            borderRadius: 999,
            padding: 4,
            height: 44,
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
                  setActiveIndex(0);
                  setTab(t.key);
                }}
                style={{
                  flex: 1,
                  borderRadius: 999,
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: on ? theme.colors.onGradient : "transparent",
                }}
              >
                <AppText
                  variant="bodyStrong"
                  numberOfLines={1}
                  style={{
                    fontSize: 13.5,
                    color: on ? "#000" : theme.colors.text,
                  }}
                >
                  {t.label}
                </AppText>
              </Pressable>
            );
          })}
        </GlassSurface>
        <GlassButton
          icon="search"
          accessibilityLabel="Search"
          onPress={() => router.push("/explore")}
        />
      </View>
    </View>
  );
}
