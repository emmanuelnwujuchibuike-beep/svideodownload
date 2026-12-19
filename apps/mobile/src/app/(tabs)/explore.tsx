/**
 * Explore 2.0 (owner brief, 2026-12-18) — videos first, people second, community throughout.
 *
 * The header, the search field (opens Search) and the categories: For You · Videos · People · Popular · Following.
 * Each category loads its own content. For You, in order: the featured video (the first in the server's hot-score
 * order), Trending on Frenz, Recommended creators, Popular this week, Trending topics, Creators to watch, Around you,
 * then more videos for as long as you scroll. One virtualized list, two cards to a row, nothing playing on its own,
 * and every count from the server. A tap on a video plays it at once (app/watch.tsx); on a person, their profile.
 */
import type { PersonCard, SuggestionFilter } from "@frenzsave/sdk";
import { useIsFocused, useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Animated, AppState, FlatList, RefreshControl, ScrollView, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { GlassButton } from "@/components/Glass";
import { AppText, Button, Card, EmptyState, Notice } from "@/components/ui";
import { CATEGORIES, topicTarget, topicLabel, trendingRanks, type DiscoverVideo, type ExploreCategory } from "@/features/explore/discover";
import { setRunning, setVisible } from "@/features/explore/autoplay";
import { CategoryBar, CreatorCard, CreatorStories, DiscoverSkeleton, FeaturedVideo, SectionTitle, SIDE, TallPair, TopicChip, VideoRail } from "@/features/explore/DiscoverParts";
import type { FriendStates } from "@/features/explore/friend-state";
import { PersonRow, SearchField, useFriendActions } from "@/features/explore/PeopleParts";
import { prefetchCreatorStories, prefetchPeople, prefetchTab, useCreatorStories, useForYou, usePeople, useVideoList } from "@/features/explore/use-explore";
import { rankingSignature, trendingFor, type TrendingView } from "@/features/explore/trending-rotation";
import { markRankingSeen, seenRanking } from "@/features/explore/trending-seen";
import { WatchList } from "@/features/explore/watch-queue";
import { warmPlayer } from "@/features/video/player-pool";
import { compactCount } from "@/lib/format";
import { usePullRefresh } from "@/lib/pull-refresh";
import { useTheme } from "@/theme/ThemeProvider";

const PEOPLE_FILTERS: { key: SuggestionFilter; label: string }[] = [
  { key: "all", label: "For you" },
  { key: "mutual", label: "Mutual friends" },
  { key: "creators", label: "Creators" },
  { key: "verified", label: "Verified" },
  { key: "nearby", label: "Near you" },
];

type Row = { type: "pair"; key: string; row: DiscoverVideo[] } | { type: "person"; key: string; p: PersonCard };

/** A row counts as on screen when most of it shows (the autoplay order). */
const VIEWABILITY = { itemVisiblePercentThreshold: 60, minimumViewTime: 150 };

const pairs = (items: DiscoverVideo[]): Row[] => {
  const out: Row[] = [];
  for (let i = 0; i < items.length; i += 2) out.push({ type: "pair", key: items[i]!.id, row: items.slice(i, i + 2) });
  return out;
};

export default function ExploreScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const selfId = auth.session?.user.id ?? null;
  const userKey = selfId ?? "anon";
  const [category, setCategory] = useState<ExploreCategory>("for_you");
  const [peopleFilter, setPeopleFilter] = useState<SuggestionFilter>("all");
  const [nonce, setNonce] = useState(0);
  const friends = useFriendActions();

  const forYou = useForYou(userKey, signedIn, selfId, nonce);
  const fy = forYou.data;
  const shownAbove = useMemo(() => new Set([fy?.featured?.id, ...(fy?.trending ?? []).map((v) => v.id), ...(fy?.week ?? []).map((v) => v.id)].filter((x): x is string => !!x)), [fy]);
  const videos = useVideoList(category, userKey, nonce, category === "for_you" ? shownAbove : new Set(), category !== "for_you" || !forYou.loading || !!fy);
  const people = usePeople(peopleFilter, signedIn && category === "people", selfId, nonce);
  const creatorStories = useCreatorStories(signedIn, selfId, nonce);

  // Every tab warms the moment Explore opens (owner 2026-12-19: "all tabs should warm up immediately"): their first
  // pages load side by side and wait in memory, so a tab switch draws at once.
  useEffect(() => {
    for (const c of ["videos", "popular", ...(signedIn ? (["following"] as const) : [])] as const) void prefetchTab(c, userKey, nonce);
    if (signedIn) {
      void prefetchPeople("all", selfId, nonce);
      void prefetchCreatorStories(selfId, nonce);
    }
  }, [userKey, signedIn, selfId, nonce]);
  const merged: FriendStates = { ...(fy?.states ?? {}), ...(people.data?.states ?? {}), ...friends.states };

  const busy = forYou.loading || videos.loading;
  const pull = usePullRefresh(busy, () => setNonce((n) => n + 1));

  // A subtle entrance for the header.
  const [enter] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(enter, { toValue: 1, duration: 320, useNativeDriver: true }).start();
  }, [enter]);

  // a tab switch is instant: no layout animation to wait for, the content is already in memory
  const pick = (c: ExploreCategory) => {
    if (c === category) return;
    setCategory(c);
  };
  const openTopic = (t: { tag: string; source: "hashtag" | "category" }) => {
    const target = topicTarget(t);
    router.push({ pathname: "/explore-topic", params: { kind: target.kind, value: target.value, label: topicLabel(t) } });
  };
  const act = (p: PersonCard, a: "request" | "cancel" | "accept") => void friends.act(p.id, a, "suggestion");

  const categories = CATEGORIES.filter((c) => !c.signedInOnly || signedIn);
  /*
    Trending refreshes on every entry (owner 2026-12-19, trending-rotation.ts): a ranking not yet seen shows ranked
    (the big #1, then #2 …); every later entry hides the #1 card and fills the slots with random videos from people
    outside your circle. An entry = Explore coming into view, or a pull to refresh.
  */
  const inView = useIsFocused();
  const [entry, setEntry] = useState(1);
  const [wasInView, setWasInView] = useState(inView);
  if (inView !== wasInView) {
    setWasInView(inView);
    if (inView) setEntry((n) => n + 1);
  }
  const [trend, setTrend] = useState<TrendingView | null>(null);
  const decided = useRef<string>("");
  useEffect(() => {
    if (!fy || forYou.loading) return;
    const at = `${entry}|${fy.key}`;
    if (decided.current === at) return;
    decided.current = at;
    const member = userKey;
    const ranking = { featured: fy.featured, trending: fy.trending };
    void seenRanking(member).then((seen) => {
      const view = trendingFor(ranking, seen, fy.pool);
      setTrend(view);
      if (view.mode === "ranking") void markRankingSeen(member, rankingSignature(ranking.featured, ranking.trending));
    });
  }, [fy, forYou.loading, entry, userKey]);
  const shownTrend: TrendingView = useMemo(() => trend ?? { mode: "ranking", featured: fy?.featured ?? null, trending: fy?.trending ?? [] }, [trend, fy]);
  // the server's trending order: the featured video is #1, so the Trending grid counts on from #2 (never an invented rank)
  const rankOf = useMemo(() => (shownTrend.mode === "ranking" ? trendingRanks(shownTrend.featured, shownTrend.trending) : new Map<string, number>()), [shownTrend]);

  /* ── the part above the list: header, search, categories, then the category's own top ── */
  const peopleRail = (list: PersonCard[]) => (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingHorizontal: SIDE }}>
      {list.map((p) => (
        <CreatorCard key={p.id} p={p} state={merged[p.id] ?? "none"} busy={!!friends.busy[p.id]} onAction={(a) => act(p, a)} />
      ))}
    </ScrollView>
  );

  let top: React.ReactNode = null;
  if (category === "for_you") {
    if (!fy) top = <DiscoverSkeleton />;
    else
      top = (
        <View style={{ gap: 28 }}>
          {fy.error ? (
            <View style={{ paddingHorizontal: SIDE, gap: 8 }}>
              <Notice tone="error">{fy.error}</Notice>
              <Button label="Try again" variant="outline" icon="refresh" onPress={() => setNonce((n) => n + 1)} />
            </View>
          ) : null}
          {shownTrend.featured ? (
            <View style={{ paddingHorizontal: SIDE }}>
              <FeaturedVideo v={shownTrend.featured} trending />
            </View>
          ) : !fy.error && shownTrend.mode === "ranking" ? (
            <Card style={{ marginHorizontal: SIDE }}>
              <EmptyState icon="videocam-outline" title="No trending videos yet" body="New videos show up here as people post them. Pull down to check again." tag={null} action={<Button label="Browse newest videos" variant="outline" onPress={() => pick("videos")} />} />
            </Card>
          ) : null}

          {shownTrend.trending.length ? (
            <View style={{ gap: 12 }}>
              <SectionTitle title="Trending on Frenz" action={{ label: "See all", onPress: () => pick("popular") }} />
              <View>
                {pairs(shownTrend.trending).map((r) => (r.type === "pair" ? <TallPair key={r.key} row={r.row} rankOf={rankOf} /> : null))}
              </View>
            </View>
          ) : null}

          {signedIn && fy.recommended.length ? (
            <View style={{ gap: 12 }}>
              <SectionTitle title="Recommended creators" action={{ label: "See all", onPress: () => pick("people") }} />
              {peopleRail(fy.recommended)}
            </View>
          ) : null}

          {fy.week.length ? (
            <View style={{ gap: 12 }}>
              <SectionTitle title="Popular this week" sub={fy.weekFallback ? "Not many new videos this week yet — more of what's trending" : "This week's most watched and liked"} />
              <VideoRail videos={fy.week} />
            </View>
          ) : null}

          {fy.topics.length ? (
            <View style={{ gap: 12 }}>
              <SectionTitle title="Trending topics" />
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: SIDE }}>
                {fy.topics.map((t) => (
                  <TopicChip key={`${t.source}:${t.tag}`} t={t} onPress={() => openTopic(t)} />
                ))}
              </ScrollView>
            </View>
          ) : null}

          {signedIn && fy.creators.length ? (
            <View style={{ gap: 12 }}>
              <SectionTitle title="Creators to watch" sub="Creators people are following and watching" />
              {peopleRail(fy.creators)}
            </View>
          ) : null}

          <View style={{ gap: 12 }}>
            <SectionTitle title="Around you" sub={signedIn && fy.nearby.length ? "People in your city or country" : null} />
            {!signedIn ? (
              <Card style={{ marginHorizontal: SIDE }}>
                <EmptyState icon="location-outline" title="See who's around you" body="Sign in to find people near you. Explore never asks for your location." tag={null} action={<Button label="Sign in" onPress={() => router.push("/sign-in")} />} />
              </Card>
            ) : fy.nearby.length ? (
              peopleRail(fy.nearby)
            ) : (
              <Card style={{ marginHorizontal: SIDE }}>
                <EmptyState
                  icon="location-outline"
                  title="No one near you yet"
                  body="Around you uses the city on your profile, never your phone's location. Add yours, or meet people from everywhere."
                  tag={null}
                  action={
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      <Button label="Add your city" variant="outline" onPress={() => router.push("/edit-profile")} />
                      <Button label="Browse people" onPress={() => pick("people")} />
                    </View>
                  }
                />
              </Card>
            )}
          </View>

          <SectionTitle title="More to discover" />
        </View>
      );
  } else if (category === "people") {
    top = (
      <View style={{ gap: 12 }}>
        <CategoryBar value={peopleFilter} options={PEOPLE_FILTERS} onChange={(f: SuggestionFilter) => setPeopleFilter(f)} />
        {!signedIn ? (
          <Card style={{ marginHorizontal: SIDE }}>
            <EmptyState icon="people-outline" title="Find people" body="Sign in to see people you may know, mutual friends and creators to follow." tag={null} action={<Button label="Sign in" onPress={() => router.push("/sign-in")} />} />
          </Card>
        ) : !people.data ? (
          <ActivityIndicator style={{ marginTop: 16 }} color={theme.colors.textSecondary} />
        ) : people.data.error ? (
          <View style={{ paddingHorizontal: SIDE, gap: 8 }}>
            <Notice tone="error">{people.data.error}</Notice>
            <Button label="Try again" variant="outline" icon="refresh" onPress={() => setNonce((n) => n + 1)} />
          </View>
        ) : !people.data.people.length ? (
          <Card style={{ marginHorizontal: SIDE }}>
            <EmptyState
              icon={peopleFilter === "nearby" ? "location-outline" : "people-outline"}
              title={peopleFilter === "nearby" ? "No one near you yet" : "No one to suggest here yet"}
              body={peopleFilter === "nearby" ? "Add your city in Edit profile, or look through everyone." : "Try another filter, or search for someone by name or @handle."}
              tag={null}
              action={<Button label="Search people" variant="outline" icon="search" onPress={() => router.push("/search")} />}
            />
          </Card>
        ) : null}
      </View>
    );
  } else {
    const list = videos.list;
    top = !list ? (
      <DiscoverSkeleton featured={false} />
    ) : list.error ? (
      <View style={{ paddingHorizontal: SIDE, gap: 8 }}>
        <Notice tone="error">{list.error}</Notice>
        <Button label="Try again" variant="outline" icon="refresh" onPress={() => setNonce((n) => n + 1)} />
      </View>
    ) : !list.items.length ? (
      <Card style={{ marginHorizontal: SIDE }}>
        <EmptyState
          icon={category === "following" ? "people-outline" : "videocam-outline"}
          title={category === "following" ? "No videos from people you follow" : "No videos yet"}
          body={category === "following" ? "Follow creators and friends to see their videos here." : "New videos show up here as people post them."}
          tag={null}
          action={<Button label={category === "following" ? "Find creators" : "See For You"} variant="outline" onPress={() => pick(category === "following" ? "people" : "for_you")} />}
        />
      </Card>
    ) : list.note ? (
      <AppText variant="caption" tone="secondary" style={{ paddingHorizontal: SIDE }}>
        {list.note}
      </AppText>
    ) : null;
  }

  const header = (
    <View style={{ gap: 16, paddingBottom: 16 }}>
      <Animated.View style={{ opacity: enter, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }], paddingHorizontal: SIDE, paddingTop: 8, flexDirection: "row", alignItems: "center" }}>
        <AppText variant="largeTitle" accessibilityRole="header" style={{ flex: 1, fontSize: 32, lineHeight: 40, letterSpacing: -1 }}>
          Explore
        </AppText>
        <GlassButton icon="person-add-outline" accessibilityLabel="Add friends" size={46} onPress={() => router.push("/friends")} />
      </Animated.View>
      <View style={{ paddingHorizontal: SIDE }}>
        <SearchField placeholder="Search videos, creators and topics" onPress={() => router.push("/search")} />
      </View>
      {signedIn ? <CreatorStories rings={creatorStories} myId={selfId} /> : null}
      <CategoryBar value={category} options={categories} onChange={pick} />
      {friends.error ? (
        <View style={{ paddingHorizontal: SIDE }}>
          <Notice tone="error">{friends.error}</Notice>
        </View>
      ) : null}
      {category === "following" && !signedIn ? (
        <Card style={{ marginHorizontal: SIDE }}>
          <EmptyState icon="people-outline" title="See who you follow" body="Sign in to see videos from people you follow." tag={null} action={<Button label="Sign in" onPress={() => router.push("/sign-in")} />} />
        </Card>
      ) : (
        top
      )}
    </View>
  );

  // every video on the page, in the order it shows them: what a tapped video's watch page swipes through
  const watchList = useMemo(
    () => (category === "for_you" && fy ? [...(fy.featured ? [fy.featured] : []), ...fy.trending, ...fy.week, ...(videos.list?.items ?? [])] : (videos.list?.items ?? [])),
    [category, fy, videos.list],
  );
  // the top of Explore is warm before anything is touched: the first videos you'd tap start fetching now
  const focused = useIsFocused();
  useEffect(() => {
    if (!focused) return;
    for (const v of watchList.slice(0, 2)) if (v.mediaUrl) warmPlayer(v.mediaUrl);
  }, [focused, watchList]);

  // The grid plays one card at a time, in order (features/explore/autoplay.ts), only while Explore is on screen and
  // the app is in front. The cards on screen are read from the list; with the top of For You showing, Trending's
  // cards lead the order.
  const [appActive, setAppActive] = useState(AppState.currentState === "active");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (st) => setAppActive(st === "active"));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    setRunning(focused && appActive);
    return () => setRunning(false);
  }, [focused, appActive]);
  const trendingIds = useMemo(() => (category === "for_you" ? (fy?.trending ?? []).filter((v) => v.mediaUrl && !v.covered).map((v) => v.id) : []), [category, fy]);
  const trendingRef = useRef(trendingIds);
  useEffect(() => {
    trendingRef.current = trendingIds;
  }, [trendingIds]);
  // FlatList wants one stable callback for its whole life
  const onViewable = useCallback(({ viewableItems }: { viewableItems: { item: Row; index?: number | null; isViewable: boolean }[] }) => {
    const rows = viewableItems.filter((t) => t.isViewable && t.item?.type === "pair").sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    const ids = rows.flatMap((t) => (t.item.type === "pair" ? t.item.row.filter((v: DiscoverVideo) => v.mediaUrl && !v.covered).map((v: DiscoverVideo) => v.id) : []));
    const headerShowing = rows.length === 0 || (rows[0]?.index ?? 0) === 0;
    setVisible(headerShowing ? [...trendingRef.current, ...ids] : ids);
  }, []);
  useEffect(() => {
    // a new tab: its own cards take over the order straight away
    setVisible(category === "for_you" ? trendingIds : []);
  }, [category, trendingIds]);

  const data: Row[] =
    category === "people"
      ? signedIn
        ? (people.data?.people ?? []).map((p) => ({ type: "person" as const, key: p.id, p }))
        : []
      : category === "following" && !signedIn
        ? []
        : category === "for_you" && !fy
          ? []
          : pairs(videos.list?.items ?? []);

  return (
    <WatchList.Provider value={watchList}>
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <FlatList
        data={data}
        keyExtractor={(r) => r.key}
        renderItem={({ item }) =>
          item.type === "pair" ? (
            <TallPair row={item.row} />
          ) : (
            <View style={{ paddingHorizontal: SIDE }}>
              <PersonRow
                name={item.p.displayName}
                handle={item.p.handle}
                avatarUrl={item.p.avatarUrl}
                verified={item.p.isVerified}
                sub={item.p.reason ?? (item.p.followersCount ? `${compactCount(item.p.followersCount)} followers` : null)}
                state={merged[item.p.id] ?? "none"}
                busy={!!friends.busy[item.p.id]}
                onAction={(a) => act(item.p, a)}
              />
            </View>
          )
        }
        ListHeaderComponent={header}
        ListFooterComponent={
          videos.loadingMore ? (
            <ActivityIndicator style={{ marginVertical: 20 }} color={theme.colors.textSecondary} />
          ) : category !== "people" && videos.list && videos.list.items.length > 0 && videos.list.done ? (
            <AppText variant="caption" tone="secondary" style={{ textAlign: "center", marginVertical: 20 }}>
              You&apos;re all caught up
            </AppText>
          ) : undefined
        }
        onViewableItemsChanged={onViewable}
        viewabilityConfig={VIEWABILITY}
        onEndReached={() => void videos.loadMore()}
        onEndReachedThreshold={0.8}
        refreshControl={<RefreshControl {...pull} tintColor={theme.colors.accentInk} />}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: 120 }}
        initialNumToRender={6}
        maxToRenderPerBatch={6}
        windowSize={9}
      />
    </View>
    </WatchList.Provider>
  );
}
