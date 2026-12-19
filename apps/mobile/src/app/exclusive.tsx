/**
 * Exclusive, as on the website (features/sub/exclusive-feed.tsx, design/frenz-exclusive-feed.html): specially made
 * content creators charge for — AI movies, series, lessons and more.
 *
 * "Your subscriptions" (For You · Following, tall creator cards), then ONE stream: the posts of creators I subscribe
 * to, with a locked post from a creator I don't after every third. A locked post is its own BLURRED preview — every
 * item, clips playing — and a tap opens it full screen, swiped up and down like Reels and still blurred. Only the
 * entry on screen plays. Pull down for a fresh shuffle.
 *
 * Posts labelled Mature stay out until "Show mature content" is on (the server leaves them out). Nothing is sold in
 * the app; a creator whose price is on inquiry is asked in a chat.
 */
import { FrenzsaveError, type ExclusiveCreator, type ExclusiveDiscoverCard, type ExclusiveFeedPage, type ExclusivePost } from "@frenzsave/sdk";
import { useIsFocused, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { AppText, Button, Icon, Notice } from "@/components/ui";
import { useAge } from "@/features/exclusive/age-store";
import { ExclusivePostCard } from "@/features/exclusive/ExclusivePostCard";
import { EXCLUSIVE_ABOUT, interleave } from "@/features/exclusive/exclusive-rules";
import { LockedCard, LockedReels } from "@/features/exclusive/Locked";
import { MatureChip } from "@/features/exclusive/MatureChip";
import { SubscriptionsHero } from "@/features/exclusive/SubscriptionsHero";
import { useMe } from "@/features/me/use-me";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

type Entry = { kind: "post"; post: ExclusivePost } | { kind: "locked"; card: ExclusiveDiscoverCard };
const keyOf = (e: Entry) => (e.kind === "post" ? e.post.id : `locked-${e.card.id}`);
const VIEWABILITY = { itemVisiblePercentThreshold: 60 };

function errText(e: unknown, fallback: string) {
  return e instanceof FrenzsaveError && e.message ? e.message : fallback;
}

export default function ExclusiveScreen() {
  const { theme } = useTheme();
  const router = useRouter();
  const auth = useAuth();
  const focused = useIsFocused();
  const signedIn = auth.status === "signed-in";
  const me = useMe(signedIn ? (auth.session?.user.id ?? null) : null, signedIn);
  const viewerHandle = me.state.status === "ready" ? me.state.me.handle : null;

  const [page, setPage] = useState<ExclusiveFeedPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [more, setMore] = useState(false);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [reel, setReel] = useState<string | null>(null);
  const seed = useRef<string | null>(null);
  const list = useRef<FlatList<Entry>>(null);

  const load = useCallback((fresh: boolean) => {
    // a fresh shuffle drops the visit's order
    if (fresh) seed.current = null;
    return getApi()
      .exclusiveFeed({ seed: seed.current })
      .then(
        (p) => {
          seed.current = p.seed ?? null;
          setPage(p);
          setError(null);
        },
        (e: unknown) => setError(errText(e, "Couldn't load your exclusive feed. Pull to try again.")),
      );
  }, []);

  // again once the age check is answered: the server then sends the Mature posts' previews
  const age = useAge(signedIn ? (auth.session?.user.id ?? null) : null);
  useEffect(() => {
    if (signedIn) void load(false);
  }, [signedIn, load, age?.status]);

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

  const lockedCards = useMemo(() => (page?.discover?.cards ?? []).filter((c) => page?.discover?.creators[c.creatorId]), [page]);
  const stream = useMemo<Entry[]>(() => (page ? interleave(page.posts, lockedCards) : []), [page, lockedCards]);
  const following = useMemo(() => Object.values(page?.creators ?? {}).filter((c: ExclusiveCreator) => !c.self), [page]);
  const forYou = useMemo(() => Object.values(page?.discover?.creators ?? {}), [page]);
  const firstLocked = stream.findIndex((e) => e.kind === "locked");

  // the entry most on screen plays; nothing plays while another screen is on top or the Reels are open
  const onViewable = useCallback(({ viewableItems }: { viewableItems: { item: Entry; isViewable: boolean }[] }) => {
    const top = viewableItems.find((v) => v.isViewable);
    setActiveKey(top ? keyOf(top.item) : null);
  }, []);
  const playing = focused && !reel ? activeKey : null;

  if (!signedIn) {
    return (
      <View style={{ flex: 1, padding: theme.spacing.lg, gap: theme.spacing.lg, backgroundColor: theme.colors.background }}>
        <AppText variant="largeTitle">Exclusive</AppText>
        <AppText tone="secondary">{EXCLUSIVE_ABOUT}</AppText>
        <Button label="Sign in" onPress={() => router.push("/sign-in")} />
      </View>
    );
  }

  const header = (
    <View style={{ gap: theme.spacing.md, paddingBottom: theme.spacing.sm }}>
      <SubscriptionsHero following={following} forYou={forYou} fresh={new Map()} onDiscover={firstLocked >= 0 ? () => list.current?.scrollToIndex({ index: firstLocked, viewPosition: 0 }) : null} />
      {!following.length && !forYou.length ? (
        <View style={{ paddingHorizontal: theme.spacing.lg, gap: theme.spacing.xs }}>
          <AppText variant="largeTitle">Exclusive</AppText>
          <AppText tone="secondary">{EXCLUSIVE_ABOUT}</AppText>
        </View>
      ) : null}
      <Pressable accessibilityRole="button" onPress={() => router.push("/account/mature")} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: theme.spacing.lg }}>
        <MatureChip />
        <AppText variant="caption" tone="secondary" style={{ flex: 1 }}>
          Mature posts are hidden until you turn them on ›
        </AppText>
      </Pressable>
      {error ? (
        <View style={{ paddingHorizontal: theme.spacing.lg }}>
          <Notice tone="error">{error}</Notice>
        </View>
      ) : null}
      {!page && !error ? <ActivityIndicator style={{ marginTop: theme.spacing.xl }} color={theme.colors.textSecondary} /> : null}
      {stream.length ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: theme.spacing.lg, paddingTop: theme.spacing.md }}>
          <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: theme.colors.accent }} />
          <AppText variant="label" tone="secondary" style={{ letterSpacing: 2.2, fontSize: 12.5 }}>
            SUBSCRIBER-ONLY POSTS
          </AppText>
        </View>
      ) : null}
    </View>
  );

  const empty = page && !page.posts.length ? (
    <View style={{ alignItems: "center", gap: theme.spacing.sm, padding: theme.spacing.xl, marginHorizontal: theme.spacing.lg, marginTop: theme.spacing.md, borderRadius: theme.radius.lg, backgroundColor: theme.colors.surface }}>
      <View style={{ width: 56, height: 56, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.accentSoft }}>
        <Icon name="lock-closed" size={24} color={theme.colors.accentInk} />
      </View>
      <AppText variant="bodyStrong">{page.subscriptions > 0 ? "No exclusive posts yet" : "Your exclusive feed is empty"}</AppText>
      <AppText variant="caption" tone="secondary" style={{ textAlign: "center" }}>
        {page.subscriptions > 0 ? "When the creators you subscribe to share something for subscribers, it shows up here first." : "Subscribe to a creator to see the posts they share only with subscribers, all in one place."}
      </AppText>
    </View>
  ) : null;

  return (
    <>
      <FlatList
        ref={list}
        style={{ flex: 1, backgroundColor: theme.colors.background }}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: theme.spacing.xxxl }}
        data={stream}
        keyExtractor={keyOf}
        onViewableItemsChanged={onViewable}
        viewabilityConfig={VIEWABILITY}
        windowSize={5}
        onScrollToIndexFailed={(info) => list.current?.scrollToOffset({ offset: info.averageItemLength * info.index })}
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
        ListHeaderComponent={header}
        ListFooterComponent={
          <>
            {empty}
            {more ? <ActivityIndicator style={{ marginTop: theme.spacing.lg }} color={theme.colors.textSecondary} /> : null}
          </>
        }
        renderItem={({ item }) =>
          item.kind === "post" ? (
            <ExclusivePostCard post={item.post} creator={page?.creators[item.post.creatorId]} active={playing === keyOf(item)} viewerHandle={viewerHandle} onAgeLocked={() => router.push("/age")} />
          ) : (
            <LockedCard card={item.card} creator={page!.discover!.creators[item.card.creatorId]!} active={playing === keyOf(item)} onOpen={() => setReel(item.card.id)} />
          )
        }
      />
      <LockedReels cards={lockedCards} creators={page?.discover?.creators ?? {}} startId={reel} onClose={() => setReel(null)} />
    </>
  );
}
