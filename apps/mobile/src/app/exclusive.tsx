/**
 * Exclusive (website app/(app)/exclusive): specially made content creators charge for — AI movies, series, lessons
 * and more. The posts of creators I subscribe to, then creators to discover (a blurred teaser, never the file).
 *
 * Posts labelled Mature carry a label and stay out of the feed until "Show mature content" is on (the server leaves
 * them out). Nothing is sold in the iPhone app; a creator whose price is "on inquiry" is asked in a chat.
 */
import { FrenzsaveError, type ExclusiveDiscoverCreator, type ExclusiveFeedPage, type ExclusivePost } from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Image, Platform, Pressable, RefreshControl, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { AppText, Avatar, Button, Icon, Notice } from "@/components/ui";
import { MatureChip } from "@/features/exclusive/MatureChip";
import { EXCLUSIVE_ABOUT, priceLine } from "@/features/exclusive/exclusive-rules";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

type Row = { kind: "post"; post: ExclusivePost } | { kind: "discover"; page: NonNullable<ExclusiveFeedPage["discover"]> } | { kind: "empty" };

function errText(e: unknown, fallback: string) {
  return e instanceof FrenzsaveError && e.message ? e.message : fallback;
}

function PostCard({ post, page }: { post: ExclusivePost; page: ExclusiveFeedPage }) {
  const { theme } = useTheme();
  const router = useRouter();
  const c = page.creators[post.creatorId];
  const open = () => router.push({ pathname: "/exclusive-post", params: { id: post.id } });
  return (
    <View style={{ gap: theme.spacing.sm }}>
      {c ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
          <Avatar uri={c.avatarUrl} size={34} label={c.name} handle={c.handle} />
          <AppText variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
            {c.name}
          </AppText>
        </View>
      ) : null}
      <Pressable accessibilityRole="button" accessibilityLabel={post.mature ? "Open Mature post" : "Open post"} onPress={open} style={{ aspectRatio: 4 / 5, borderRadius: theme.radius.lg, overflow: "hidden", backgroundColor: theme.colors.fill }}>
        {post.previewUrl && !post.ageLocked ? <Image source={{ uri: post.previewUrl }} resizeMode="cover" style={{ width: "100%", height: "100%" }} /> : null}
        {post.ageLocked ? (
          <View style={{ position: "absolute", inset: 0, alignItems: "center", justifyContent: "center", gap: theme.spacing.xs, padding: theme.spacing.lg }}>
            <Icon name="eye-off-outline" size={30} color={theme.colors.textSecondary} />
            <AppText variant="bodyStrong">Mature</AppText>
            <AppText variant="caption" tone="secondary" style={{ textAlign: "center" }}>
              Confirm you&apos;re 18+ to see it.
            </AppText>
          </View>
        ) : null}
        <View style={{ position: "absolute", top: 10, left: 10, flexDirection: "row", gap: 6 }}>
          {post.mature ? <MatureChip /> : null}
          {post.hasVideo ? (
            <View style={{ borderRadius: theme.radius.pill, backgroundColor: theme.colors.mediaScrim, paddingHorizontal: 8, paddingVertical: 4 }}>
              <Icon name="play" size={12} color={theme.colors.onMedia} />
            </View>
          ) : null}
        </View>
        {post.items > 1 ? (
          <View style={{ position: "absolute", top: 10, right: 10, borderRadius: theme.radius.pill, backgroundColor: theme.colors.mediaScrim, paddingHorizontal: 8, paddingVertical: 3 }}>
            <AppText variant="caption" style={{ color: theme.colors.onMedia }}>
              {post.items}
            </AppText>
          </View>
        ) : null}
      </Pressable>
      {post.caption ? (
        <AppText numberOfLines={3} tone="secondary">
          {post.caption}
        </AppText>
      ) : null}
    </View>
  );
}

function CreatorCard({ c, cover, blur, mature }: { c: ExclusiveDiscoverCreator; cover: string | null; blur: string | null; mature: boolean }) {
  const { theme } = useTheme();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const price = priceLine(c, Platform.OS);
  const profile = () => router.push({ pathname: "/u/[handle]", params: { handle: c.handle } });
  const inquire = () => {
    setBusy(true);
    getApi()
      .inquire(c.id)
      .then(
        (r) => router.push({ pathname: "/chat/[id]", params: { id: r.conversationId, title: c.name, avatar: c.avatarUrl ?? "", verified: c.verified ? "1" : "", handle: c.handle, other: c.id } }),
        (e: unknown) => Alert.alert("Couldn't start the chat", errText(e, "Try again in a moment.")),
      )
      .finally(() => setBusy(false));
  };
  return (
    <View style={{ width: 196, borderRadius: theme.radius.lg, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border, overflow: "hidden" }}>
      <Pressable accessibilityRole="button" accessibilityLabel={`${c.name}'s profile`} onPress={profile} style={{ height: 150, backgroundColor: theme.colors.fill }}>
        {cover || blur ? <Image source={{ uri: (cover ?? blur)! }} resizeMode="cover" blurRadius={cover ? 18 : 6} style={{ width: "100%", height: "100%" }} /> : null}
        <View style={{ position: "absolute", inset: 0, alignItems: "center", justifyContent: "center" }}>
          <Icon name="lock-closed" size={24} color={theme.colors.onMedia} />
        </View>
        {mature ? (
          <View style={{ position: "absolute", top: 8, left: 8 }}>
            <MatureChip />
          </View>
        ) : null}
      </Pressable>
      <View style={{ padding: theme.spacing.md, gap: theme.spacing.sm }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
          <Avatar uri={c.avatarUrl} size={28} label={c.name} />
          <AppText variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
            {c.name}
          </AppText>
        </View>
        <AppText variant="caption" tone="secondary" numberOfLines={1}>
          {[c.totalPosts ? `${c.totalPosts.toLocaleString()} ${c.totalPosts === 1 ? "post" : "posts"}` : null, price ?? "Subscribers only"].filter(Boolean).join(" · ")}
        </AppText>
        {c.inquiry ? <Button label="Inquire" icon="chatbubble-ellipses-outline" onPress={inquire} loading={busy} disabled={busy} /> : <Button label="View profile" variant="outline" onPress={profile} />}
      </View>
    </View>
  );
}

function Discover({ page }: { page: NonNullable<ExclusiveFeedPage["discover"]> }) {
  const { theme } = useTheme();
  // one card per creator: their newest teaser
  const seen = new Set<string>();
  const cards = page.cards.filter((card) => (seen.has(card.creatorId) || !page.creators[card.creatorId] ? false : (seen.add(card.creatorId), true)));
  if (!cards.length) return null;
  return (
    <View style={{ gap: theme.spacing.md }}>
      <AppText variant="heading">Discover creators</AppText>
      <FlatList
        horizontal
        data={cards}
        keyExtractor={(card) => card.id}
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: theme.spacing.md }}
        renderItem={({ item }) => <CreatorCard c={page.creators[item.creatorId]!} cover={item.coverUrl} blur={item.blurUrl ?? null} mature={!!item.mature} />}
      />
    </View>
  );
}

export default function ExclusiveScreen() {
  const { theme } = useTheme();
  const router = useRouter();
  const auth = useAuth();
  const [page, setPage] = useState<ExclusiveFeedPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [more, setMore] = useState(false);
  const seed = useRef<string | null>(null);

  const load = useCallback((fresh: boolean) => {
    if (fresh) seed.current = null;
    return getApi()
      .exclusiveFeed({ seed: seed.current })
      .then(
        (p) => {
          seed.current = p.seed ?? null;
          setPage(p);
          setError(null);
        },
        (e: unknown) => setError(errText(e, "Couldn't load Exclusive. Pull to try again.")),
      );
  }, []);

  useEffect(() => {
    if (auth.status === "signed-in") void load(false);
  }, [auth.status, load]);

  const loadMore = () => {
    if (!page?.next || more) return;
    setMore(true);
    getApi()
      .exclusiveFeed({ cursor: page.next, seed: seed.current })
      .then(
        (p) => setPage((cur) => (cur ? { ...cur, posts: [...cur.posts, ...p.posts.filter((x) => !cur.posts.some((y) => y.id === x.id))], creators: { ...cur.creators, ...p.creators }, next: p.next } : p)),
        () => undefined,
      )
      .finally(() => setMore(false));
  };

  if (auth.status !== "signed-in") {
    return (
      <View style={{ flex: 1, padding: theme.spacing.lg, gap: theme.spacing.lg, backgroundColor: theme.colors.background }}>
        <AppText tone="secondary">{EXCLUSIVE_ABOUT}</AppText>
        <Button label="Sign in" onPress={() => router.push("/sign-in")} />
      </View>
    );
  }

  const rows: Row[] = page ? [...(page.discover ? [{ kind: "discover" as const, page: page.discover }] : []), ...(page.posts.length ? page.posts.map((post) => ({ kind: "post" as const, post })) : [{ kind: "empty" as const }])] : [];

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: theme.colors.background }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.xl, paddingBottom: theme.spacing.xxxl }}
      data={rows}
      keyExtractor={(r, i) => (r.kind === "post" ? r.post.id : `${r.kind}-${i}`)}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void load(true).finally(() => setRefreshing(false));
          }}
        />
      }
      onEndReached={loadMore}
      onEndReachedThreshold={0.6}
      ListHeaderComponent={
        <View style={{ gap: theme.spacing.sm }}>
          <AppText variant="largeTitle">Exclusive</AppText>
          <AppText tone="secondary">{EXCLUSIVE_ABOUT}</AppText>
          <Pressable accessibilityRole="button" onPress={() => router.push("/account/mature")} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <MatureChip />
            <AppText variant="caption" tone="secondary">
              Mature posts are hidden until you turn them on ›
            </AppText>
          </Pressable>
          {error ? <Notice tone="error">{error}</Notice> : null}
          {!page && !error ? <ActivityIndicator style={{ marginTop: theme.spacing.xl }} color={theme.colors.textSecondary} /> : null}
        </View>
      }
      ListFooterComponent={more ? <ActivityIndicator color={theme.colors.textSecondary} /> : undefined}
      renderItem={({ item }) =>
        item.kind === "post" ? (
          <PostCard post={item.post} page={page!} />
        ) : item.kind === "discover" ? (
          <Discover page={item.page} />
        ) : (
          <View style={{ alignItems: "center", gap: theme.spacing.sm, paddingVertical: theme.spacing.xl }}>
            <Icon name="sparkles-outline" size={30} color={theme.colors.textSecondary} />
            <AppText variant="bodyStrong">{page && page.subscriptions > 0 ? "No posts yet" : "No subscriptions yet"}</AppText>
            <AppText variant="caption" tone="secondary" style={{ textAlign: "center" }}>
              {page && page.subscriptions > 0 ? "New posts from creators you subscribe to show up here." : "Posts from creators you subscribe to show up here."}
            </AppText>
          </View>
        )
      }
    />
  );
}
