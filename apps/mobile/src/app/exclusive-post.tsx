/**
 * One Exclusive post, full screen (website features/sub/sub-post-viewer.tsx → GET /api/sub/posts/[id]). The server
 * re-checks access every time and hands out short-lived links; my handle moves across the picture as a watermark.
 *
 * Refused because the post is Mature: without the 18+ check → the age screen; with Mature turned off → turn it on
 * (Android) or where to turn it on (iPhone: the website). Refused for no subscription → the creator's profile.
 */
import { type ExclusivePostOpen } from "@frenzsave/sdk";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Image, Platform, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/auth/AuthProvider";
import { GlassButton } from "@/components/Glass";
import { AppText, Button } from "@/components/ui";
import { useAge } from "@/features/exclusive/age-store";
import { MatureChip } from "@/features/exclusive/MatureChip";
import { reportExclusivePost } from "@/features/exclusive/report-exclusive";
import { MATURE_ABOUT, MATURE_WEB_NOTE, matureSwitchInApp, openRefusal, type OpenRefusal } from "@/features/exclusive/exclusive-rules";
import { getApi } from "@/lib/api";
import { choose } from "@/lib/choose";
import { useTheme } from "@/theme/ThemeProvider";

type Media = ExclusivePostOpen["media"][number];

function Video({ m, active }: { m: Media; active: boolean }) {
  const player = useVideoPlayer({ uri: m.url, useCaching: false }, (p) => {
    p.loop = true;
  });
  useEffect(() => {
    if (active) player.play();
    else player.pause();
  }, [active, player]);
  return <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls allowsPictureInPicture={false} />;
}

export default function ExclusivePost() {
  const { theme } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const { id } = useLocalSearchParams<{ id: string }>();
  const auth = useAuth();
  const age = useAge(auth.status === "signed-in" ? (auth.session?.user.id ?? null) : null);
  const [post, setPost] = useState<ExclusivePostOpen | null>(null);
  const [refused, setRefused] = useState<{ why: OpenRefusal; text: string } | null>(null);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    if (!id) return;
    getApi()
      .openExclusivePost(id)
      .then((p) => (setRefused(null), setPost(p)), (e: unknown) => setRefused({ why: openRefusal(e), text: e instanceof Error && e.message ? e.message : "Couldn't open this post." }));
  }, [id]);
  // again after the age screen answers (the age state changes) — the post may open now
  useEffect(load, [load, age?.status]);

  const turnOnMature = () => {
    setBusy(true);
    getApi()
      .setMatureContent(true)
      .then(load, () => Alert.alert("Couldn't turn it on", "Try again in a moment."))
      .finally(() => setBusy(false));
  };

  const close = <GlassButton icon="close" accessibilityLabel="Close" dark onPress={() => router.back()} />;

  if (refused) {
    const action =
      refused.why === "age" ? (
        <Button label="Confirm your age" onPress={() => router.push("/age")} />
      ) : refused.why === "mature" ? (
        matureSwitchInApp(Platform.OS) ? (
          <Button label="Turn on Mature content" onPress={turnOnMature} loading={busy} disabled={busy} />
        ) : (
          <AppText tone="secondary" style={{ textAlign: "center" }}>
            {MATURE_WEB_NOTE}
          </AppText>
        )
      ) : refused.why === "signin" ? (
        <Button label="Sign in" onPress={() => router.push("/sign-in")} />
      ) : refused.why === "other" ? (
        <Button label="Try again" onPress={load} />
      ) : null;
    const title = refused.why === "age" ? "This post is labelled Mature" : refused.why === "mature" ? "Mature content is off" : refused.why === "locked" ? "Subscribers only" : "Couldn't open this post";
    const body = refused.why === "age" ? "Confirm you're 18 or older to see Mature posts." : refused.why === "mature" ? MATURE_ABOUT : refused.text;
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.background, paddingTop: insets.top + theme.spacing.sm, paddingHorizontal: theme.spacing.lg }}>
        {close}
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: theme.spacing.md, paddingBottom: theme.spacing.xxxl }}>
          {refused.why === "age" || refused.why === "mature" ? <MatureChip /> : null}
          <AppText variant="title" style={{ textAlign: "center" }}>
            {title}
          </AppText>
          <AppText tone="secondary" style={{ textAlign: "center" }}>
            {body}
          </AppText>
          {action}
        </View>
      </View>
    );
  }

  if (!post) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.mediaInk, alignItems: "center", justifyContent: "center" }}>
        <View style={{ position: "absolute", top: insets.top + theme.spacing.sm, left: theme.spacing.lg }}>{close}</View>
        <ActivityIndicator color={theme.colors.onMedia} />
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.mediaInk }}>
      <FlatList
        horizontal
        pagingEnabled
        data={post.media}
        keyExtractor={(_, i) => String(i)}
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
        renderItem={({ item, index: i }) => (
          <View style={{ width, height }}>
            {item.kind === "video" ? <Video m={item} active={i === index} /> : <Image source={{ uri: item.url }} resizeMode="contain" style={StyleSheet.absoluteFill} />}
          </View>
        )}
      />
      {post.watermark ? (
        <View pointerEvents="none" style={{ position: "absolute", top: height * (index % 2 ? 0.7 : 0.3), alignSelf: "center" }}>
          <AppText variant="caption" style={{ color: theme.colors.onMediaMuted }}>
            {post.watermark}
          </AppText>
        </View>
      ) : null}
      <View style={{ position: "absolute", top: insets.top + theme.spacing.sm, left: theme.spacing.lg, right: theme.spacing.lg, flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
        {close}
        {post.mature ? <MatureChip /> : null}
        <View style={{ flex: 1 }} />
        {post.media.length > 1 ? (
          <AppText variant="caption" style={{ color: theme.colors.onMedia }}>
            {index + 1}/{post.media.length}
          </AppText>
        ) : null}
        <GlassButton
          icon="ellipsis-horizontal"
          dark
          accessibilityLabel="Post options"
          onPress={() =>
            choose("Exclusive post", [
              ...(post.creatorHandle ? [{ label: `View @${post.creatorHandle}`, run: () => router.push({ pathname: "/u/[handle]", params: { handle: post.creatorHandle! } }) }] : []),
              { label: "Report post", destructive: true, run: () => reportExclusivePost(String(id)) },
            ])
          }
        />
      </View>
      {post.caption ? (
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: theme.spacing.lg, paddingBottom: insets.bottom + theme.spacing.lg, backgroundColor: theme.colors.mediaScrimSoft }}>
          <AppText numberOfLines={4} style={{ color: theme.colors.onMedia }}>
            {post.caption}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}
