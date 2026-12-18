/**
 * The parts of the website's feed card the app was missing (owner 2026-12-18: "the feed page still lacks a lot"):
 * an album you swipe through, the caption with tappable #tags and @mentions and a "more", the Wow flavours on a
 * long-press of the heart, the "@x reposted" line, and the comment shown under a post. Every number and name is the
 * server's; nothing is invented.
 */
import { POST_REACTIONS, type FeedItem } from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { useState } from "react";
import { FlatList, Image, Pressable, Text, useWindowDimensions, View } from "react-native";

import { AppText, Avatar, Icon } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

import { captionParts, repostLine } from "./feed-state";
import { MediaTap } from "./MediaTap";

/** An album (2+ pictures or clips): swipe sideways, with "2/5" and dots, like the website's MediaGrid slides. */
export function AlbumMedia({ slides, aspect, label, onDouble }: { slides: NonNullable<FeedItem["mediaItems"]>; aspect: number; label: string; onDouble?: () => void }) {
  const { theme } = useTheme();
  const { width: screen } = useWindowDimensions();
  // pages are the album's own width (the card may be inset), measured once it's laid out
  const [width, setWidth] = useState(screen);
  const [index, setIndex] = useState(0);
  return (
    <View onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width) || screen)} style={{ width: "100%", aspectRatio: aspect, backgroundColor: theme.colors.fill }}>
      <FlatList
        data={slides}
        horizontal
        pagingEnabled
        nestedScrollEnabled
        directionalLockEnabled
        decelerationRate="fast"
        showsHorizontalScrollIndicator={false}
        keyExtractor={(s, i) => `${i}:${s.url}`}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width)))}
        renderItem={({ item: s, index: i }) => (
          <MediaTap label={`${label}, ${i + 1} of ${slides.length}`} onDouble={() => onDouble?.()} style={{ width, height: "100%" }}>
            <Image source={{ uri: s.kind === "video" ? (s.thumbnailUrl ?? s.url) : s.url }} resizeMode="cover" style={{ width: "100%", height: "100%" }} />
            {s.kind === "video" ? (
              <View pointerEvents="none" style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center" }}>
                <Icon name="play-circle" size={54} color={theme.colors.onGradient} />
              </View>
            ) : null}
          </MediaTap>
        )}
      />
      <View pointerEvents="none" style={{ position: "absolute", top: 10, right: 10, paddingHorizontal: 9, paddingVertical: 3, borderRadius: theme.radius.pill, backgroundColor: theme.colors.mediaScrim }}>
        <AppText variant="caption" style={{ color: theme.colors.onGradient, fontWeight: "700" }}>
          {index + 1}/{slides.length}
        </AppText>
      </View>
      <View pointerEvents="none" style={{ position: "absolute", bottom: 10, left: 0, right: 0, flexDirection: "row", justifyContent: "center", gap: 5 }}>
        {slides.slice(0, 10).map((_, i) => (
          <View key={i} style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: theme.colors.onGradient, opacity: i === index ? 1 : 0.45 }} />
        ))}
      </View>
    </View>
  );
}

/** The caption: #tags open their topic, @mentions open the person; long captions fold after three lines. */
export function Caption({ handle, text }: { handle: string; text: string }) {
  const router = useRouter();
  const { theme } = useTheme();
  const [open, setOpen] = useState(false);
  const long = text.length > 140 || text.split("\n").length > 3;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={open ? "Show less" : "Show the whole caption"} disabled={!long} onPress={() => setOpen((v) => !v)} style={{ paddingHorizontal: theme.spacing.lg }}>
      <AppText variant="callout" numberOfLines={open ? undefined : 3}>
        <AppText variant="bodyStrong" style={{ fontSize: 15 }}>
          {handle}{" "}
        </AppText>
        {captionParts(text).map((p, i) =>
          p.kind === "text" ? (
            <Text key={i}>{p.text}</Text>
          ) : (
            <Text
              key={i}
              accessibilityRole="link"
              style={{ color: theme.colors.accentInk, fontWeight: "600" }}
              onPress={() =>
                p.kind === "tag"
                  ? router.push({ pathname: "/explore-topic", params: { kind: "hashtag", value: p.text.slice(1), label: p.text } })
                  : router.push(`/u/${encodeURIComponent(p.text.slice(1))}`)
              }
            >
              {p.text}
            </Text>
          ),
        )}
      </AppText>
      {long && !open ? (
        <AppText variant="caption" tone="secondary" style={{ marginTop: 2 }}>
          more
        </AppText>
      ) : null}
    </Pressable>
  );
}

/** The Wow flavours: one row, tap one to react with it (or tap your current one again for a plain like). */
export function ReactionRow({ current, onPick }: { current: string | null | undefined; onPick(emotion: string | null): void }) {
  const { theme } = useTheme();
  return (
    <View accessibilityRole="menu" style={{ flexDirection: "row", alignSelf: "flex-start", marginHorizontal: theme.spacing.lg, gap: 2, paddingHorizontal: 6, paddingVertical: 4, borderRadius: theme.radius.pill, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border }}>
      {POST_REACTIONS.map((r) => (
        <Pressable
          key={r.id}
          accessibilityRole="menuitem"
          accessibilityLabel={r.label}
          accessibilityState={{ selected: current === r.id }}
          onPress={() => onPick(current === r.id ? null : r.id)}
          style={({ pressed }) => ({ padding: 5, borderRadius: 18, backgroundColor: current === r.id ? theme.colors.accentSoft : theme.colors.transparent, transform: [{ scale: pressed ? 1.25 : 1 }] })}
        >
          <Text style={{ fontSize: 24 }}>{r.glyph}</Text>
        </Pressable>
      ))}
    </View>
  );
}

/** The glyph for a Wow flavour, or null for a plain like. */
export const reactionGlyph = (emotion: string | null | undefined) => POST_REACTIONS.find((r) => r.id === emotion)?.glyph ?? null;

/** "@ann reposted" (people you follow), with the first one's recommendation, or the server's reason. */
export function RepostLine({ item }: { item: FeedItem }) {
  const { theme } = useTheme();
  const line = repostLine(item.repostBadge);
  const reason = item.repostReason?.text;
  if (!line && !reason) return null;
  return (
    <View style={{ paddingHorizontal: theme.spacing.lg, gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon name="repeat" size={15} color={theme.colors.textSecondary} />
        {item.repostBadge?.avatars[0] ? <Image source={{ uri: item.repostBadge.avatars[0] }} style={{ width: 16, height: 16, borderRadius: 8 }} /> : null}
        <AppText variant="caption" tone="secondary" numberOfLines={1} style={{ flex: 1, fontWeight: "600" }}>
          {line ?? `${item.repostReason?.emoji ?? ""} ${reason}`.trim()}
        </AppText>
      </View>
      {item.repostBadge?.caption ? (
        <AppText variant="callout" numberOfLines={3}>
          {item.repostBadge.caption}
        </AppText>
      ) : null}
    </View>
  );
}

const PREVIEW_BADGE: Record<NonNullable<FeedItem["commentPreview"]>["reason"], string | null> = { friend: "Friend", creator: "Creator", verified: "Verified", top: "Top comment", newest: null };

/** One comment under the post, with why it was chosen (the server's reason); tap to read them all. */
export function CommentPreviewRow({ item, onOpen }: { item: FeedItem; onOpen?: () => void }) {
  const { theme } = useTheme();
  const c = item.commentPreview;
  if (!c) return null;
  const badge = PREVIEW_BADGE[c.reason];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Comment by ${c.authorName}: ${c.body}. Show all comments`} disabled={!onOpen} onPress={onOpen} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: theme.spacing.lg }}>
      <Avatar uri={c.authorAvatarUrl} size={22} ring={false} label="" />
      <AppText variant="caption" numberOfLines={2} style={{ flex: 1 }}>
        <AppText variant="caption" style={{ fontWeight: "700" }}>
          {c.authorHandle}{" "}
        </AppText>
        {c.body}
      </AppText>
      {badge ? (
        <AppText variant="caption" tone="accent" style={{ fontSize: 11, fontWeight: "700" }}>
          {badge}
        </AppText>
      ) : null}
    </Pressable>
  );
}
