import type { FeedItem, FeedSort } from "@frenzsave/sdk";
import { useIsFocused, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  FlatList,
  Image,
  Pressable,
  type FlatListProps,
  RefreshControl,
  View,
} from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import {
  FloatingTopBar,
  FLOATING_BAR_HEIGHT,
} from "@/components/FloatingTopBar";
import { GlassButton, GlassSurface } from "@/components/Glass";
import {
  AppText,
  Avatar,
  
  Button,
  useScrollTopPad,
  Card,
  EmptyState,
  Icon,
  Notice,
} from "@/components/ui";
import { FeedCard } from "@/features/feed/FeedCard";
import { PostMenu } from "@/features/feed/PostMenu";
import { GiftSheet } from "@/features/gift/GiftSheet";
import { COVER_PERCENT, feedBootReady, mediaPlan, pickInView, warmVideoIds, WHOLE_PERCENT } from "@/features/feed/feed-state";
import { useFeedsHydrated } from "@/features/feed/feed-disk";
import { useFeed } from "@/features/feed/use-feed";
import { markFeedReady } from "@/lib/boot-signal";
import { env } from "@/lib/env";
import { usePullRefresh } from "@/lib/pull-refresh";
import { useTheme } from "@/theme/ThemeProvider";

const isVideo = (item: FeedItem) => mediaPlan(item, env.streamCustomerCode).kind === "video";

/** A video counts as in view once 60% of it has been on screen for a moment. */
const NO_ITEMS: FeedItem[] = [];
const VIEWABILITY = { itemVisiblePercentThreshold: 60, minimumViewTime: 150 };

const SORTS: { value: FeedSort; label: string }[] = [
  { value: "for_you", label: "For You" },
  { value: "following", label: "Following" },
];

export default function HomeScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const feedsHydrated = useFeedsHydrated();
  const [sort, setSort] = useState<FeedSort>("for_you");
  // Following needs a sign-in; signed out, the tab asks for one instead of loading.
  const wantsSignIn = sort === "following" && !signedIn;
  const feed = useFeed(
    wantsSignIn ? "for_you" : sort,
    `${auth.session?.user.id ?? "anon"}:${wantsSignIn}`,
    { wait: auth.status === "loading" || !feedsHydrated },
  );
  const [reactError, setReactError] = useState<string | null>(null);
  // the ⋯ menu's post, and the post a gift is being sent on
  const [menuFor, setMenuFor] = useState<FeedItem | null>(null);
  const [giftFor, setGiftFor] = useState<FeedItem | null>(null);
  const topPad = useScrollTopPad(true);
  const pull = usePullRefresh(feed.status === "refreshing", () => void feed.refresh());
  // The video that plays: the first video post mostly in view, and only while this page is on screen and the app
  // is in front (owner 2026-12-18: the feed plays by itself, and stops when you scroll past or leave the page).
  const focused = useIsFocused();
  const [inView, setInView] = useState<string | null>(null);
  const [appActive, setAppActive] = useState(AppState.currentState === "active");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setAppActive(s === "active"));
    return () => sub.remove();
  }, []);
  const [top, setTop] = useState(0);
  // Two watchers (feed-state.ts pickInView): the video covering half the screen, else the first one wholly on screen.
  const [viewPairs] = useState<NonNullable<FlatListProps<FeedItem>["viewabilityConfigCallbackPairs"]>>(() => {
    const seen = { covering: [] as string[], whole: [] as string[] };
    const videos = (list: { isViewable: boolean; item: FeedItem | null | undefined }[]) => list.filter((v) => v.isViewable && v.item && isVideo(v.item)).map((v) => v.item!.id);
    const pick = () => setInView(pickInView(seen.covering, seen.whole));
    return [
      {
        viewabilityConfig: { viewAreaCoveragePercentThreshold: COVER_PERCENT, minimumViewTime: 100 },
        onViewableItemsChanged: ({ viewableItems }) => {
          seen.covering = videos(viewableItems);
          pick();
        },
      },
      {
        viewabilityConfig: { itemVisiblePercentThreshold: WHOLE_PERCENT, minimumViewTime: 100 },
        onViewableItemsChanged: ({ viewableItems }) => {
          seen.whole = videos(viewableItems);
          pick();
        },
      },
      {
        viewabilityConfig: VIEWABILITY,
        onViewableItemsChanged: ({ viewableItems }) => setTop(viewableItems[0]?.index ?? 0),
      },
    ];
  });
  const playingId = focused && appActive ? inView : null;
  // TikTok-style instant start: the videos around the one in view load ahead, behind their posters
  const items = wantsSignIn ? NO_ITEMS : feed.items;
  const posts = useMemo(() => items.map((i) => ({ id: i.id, video: isVideo(i) })), [items]);
  const warm = useMemo(() => new Set(warmVideoIds(posts, top, inView)), [posts, top, inView]);
  // the posters of the next few posts, fetched before you scroll to them
  useEffect(() => {
    for (const i of items.slice(top, top + 6)) if (i.thumbnailUrl) void Image.prefetch(i.thumbnailUrl).catch(() => undefined);
  }, [items, top]);
  // the app loader waits for this, so the feed opens already playing (lib/boot-signal.ts)
  const firstVideoAt = posts.findIndex((p) => p.video);
  const [firstFramed, setFirstFramed] = useState(false);
  useEffect(() => {
    if (feedBootReady({ status: feed.status, wantsSignIn, firstVideoAt, firstFramed })) markFeedReady();
  }, [feed.status, wantsSignIn, firstVideoAt, firstFramed]);

  async function onReact(item: FeedItem, type: "like" | "save") {
    const ok = await feed.react(item, type);
    setReactError(
      ok
        ? null
        : type === "like"
          ? "Your like didn't go through. Try again."
          : "Couldn't save that post. Try again.",
    );
  }

  const header = (
    <View style={{ gap: theme.spacing.xl, paddingBottom: theme.spacing.md }}>
      <View
        style={{ gap: theme.spacing.xl, paddingHorizontal: theme.spacing.lg }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            paddingTop: theme.spacing.sm,
            gap: theme.spacing.sm,
          }}
        >
          {/* Room for the floating header: Search, the feed tabs and Add friends (drawn over the list, below). */}
          <View style={{ height: FLOATING_BAR_HEIGHT }} />
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            signedIn ? "Your story" : "Sign in to add a story"
          }
          onPress={() => router.push(signedIn ? "/create" : "/sign-in")}
          style={{ alignItems: "center", gap: 6, width: 72 }}
        >
          <View>
            <Avatar size={66} label="Your story" />
            <View
              style={{
                position: "absolute",
                right: 0,
                bottom: 0,
                width: 22,
                height: 22,
                borderRadius: 11,
                backgroundColor: theme.colors.accentInk,
                borderWidth: 2,
                borderColor: theme.colors.background,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon name="add" size={14} color={theme.colors.onGradient} />
            </View>
          </View>
          <AppText variant="caption">Your story</AppText>
        </Pressable>

        {reactError ? <Notice tone="error">{reactError}</Notice> : null}
      </View>
    </View>
  );

  let empty: React.ReactElement;
  if (wantsSignIn) {
    empty = (
      <Card style={{ marginHorizontal: theme.spacing.lg }}>
        <EmptyState
          icon="people-outline"
          title="See who you follow"
          body="Sign in to see posts from the friends and creators you follow."
          tag={null}
          action={
            <Button label="Sign in" onPress={() => router.push("/sign-in")} />
          }
        />
      </Card>
    );
  } else if (feed.status === "loading") {
    empty = (
      <ActivityIndicator
        style={{ marginTop: theme.spacing.xxl }}
        color={theme.colors.textSecondary}
      />
    );
  } else if (feed.status === "error") {
    empty = (
      <Card style={{ marginHorizontal: theme.spacing.lg }}>
        <EmptyState
          icon="cloud-offline-outline"
          title="Can't load posts"
          body={feed.error ?? "Try again in a moment."}
          tag={null}
          action={
            <Button
              label="Try again"
              variant="outline"
              icon="refresh"
              onPress={() => void feed.refresh()}
            />
          }
        />
      </Card>
    );
  } else {
    empty = (
      <Card style={{ marginHorizontal: theme.spacing.lg }}>
        <EmptyState
          icon="sparkles-outline"
          title={
            sort === "following"
              ? "Nothing new from people you follow"
              : "No posts yet"
          }
          body={
            sort === "following"
              ? "Follow more friends and creators to fill this up."
              : "New posts will show up here."
          }
          tag={null}
        />
      </Card>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <FlatList
        data={items}
        keyExtractor={(i) => i.id}
        renderItem={({ item }) => (
          <FeedCard
            item={item}
            signedIn={signedIn}
            onReact={(i, t) => void onReact(i, t)}
            onNeedSignIn={() => router.push("/sign-in")}
            onComments={(i) => router.push(`/post/${i.id}`)}
            playing={item.id === playingId}
            warm={warm.has(item.id)}
            onFirstFrame={item.id === posts[firstVideoAt]?.id ? () => setFirstFramed(true) : undefined}
            onWow={(i, emotion) => void feed.wow(i, emotion).then((ok) => setReactError(ok ? null : "Your reaction didn't go through. Try again."))}
            onRepost={(i) => void feed.repost(i).then((ok) => setReactError(ok ? null : "Your repost didn't go through. Try again."))}
            onFollow={(i) => void feed.follow(i).then((ok) => setReactError(ok ? null : "Couldn't follow. Try again."))}
            onMenu={setMenuFor}
            onGift={setGiftFor}
          />
        )}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={
          feed.loadingMore ? (
            <ActivityIndicator
              style={{ marginVertical: theme.spacing.xl }}
              color={theme.colors.textSecondary}
            />
          ) : undefined
        }
        ItemSeparatorComponent={() => (
          <View
            style={{
              height: 1,
              backgroundColor: theme.colors.border,
              marginBottom: theme.spacing.lg,
            }}
          />
        )}
        viewabilityConfigCallbackPairs={viewPairs}
        extraData={`${playingId}|${[...warm].join()}|${firstVideoAt}`}
        onEndReached={() => void feed.loadMore()}
        onEndReachedThreshold={0.6}
        refreshControl={
          <RefreshControl {...pull} tintColor={theme.colors.accentInk} />
        }
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{
          paddingTop: topPad,
          paddingBottom: theme.spacing.xxxl,
        }}
        initialNumToRender={4}
        windowSize={7}
        removeClippedSubviews
      />
      {/* Like the website: Search on the left, Add friends on the right (Create lives in the bottom nav). Float on scroll. */}
      <FloatingTopBar
        center={
          /* The feed tabs, like the website's For You · Following · Reels row (owner 2026-12-18: "put this tab on
             the top header that floats on scroll"): one Liquid Glass pill between Search and Add friends, equal
             thirds, the one you're on in ink with the violet bar under it. Reels opens the full-screen viewer. */
          <GlassSurface interactive style={{ height: FLOATING_BAR_HEIGHT, borderRadius: FLOATING_BAR_HEIGHT / 2, flexDirection: "row", alignItems: "stretch", paddingHorizontal: 4 }}>
            <View accessibilityRole="tablist" style={{ flex: 1, flexDirection: "row" }}>
              {[...SORTS.map((s) => ({ key: s.value, label: s.label, on: s.value === sort, press: () => setSort(s.value) })), { key: "reels", label: "Reels", on: false, press: () => router.push("/reels") }].map((t) => (
                <Pressable
                  key={t.key}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: t.on }}
                  accessibilityLabel={t.label}
                  onPress={t.press}
                  style={({ pressed }) => ({ flex: t.key === "following" ? 1.25 : 1, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.6 : 1 })}
                >
                  <AppText variant="bodyStrong" tone={t.on ? "primary" : "secondary"} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ fontSize: 15 }}>
                    {t.label}
                  </AppText>
                  <View style={{ position: "absolute", bottom: 5, width: 18, height: 3, borderRadius: 2, backgroundColor: t.on ? theme.colors.accentInk : theme.colors.transparent }} />
                </Pressable>
              ))}
            </View>
          </GlassSurface>
        }
        left={
          <GlassButton
            icon="search"
            accessibilityLabel="Search"
            onPress={() =>
              router.push("/search")
            }
          />
        }
        right={
          <GlassButton
            icon="person-add-outline"
            accessibilityLabel="Add friends"
            onPress={() => router.push("/friends")}
          />
        }
      />
      <PostMenu item={menuFor} signedIn={signedIn} actions={feed} onClose={() => setMenuFor(null)} onNeedSignIn={() => router.push("/sign-in")} />
      <GiftSheet
        visible={!!giftFor}
        conversationId={null}
        postId={giftFor?.id ?? null}
        recipients={giftFor ? [{ userId: giftFor.publisher.id, name: giftFor.publisher.displayName || `@${giftFor.publisher.handle}`, avatarUrl: giftFor.publisher.avatarUrl }] : []}
        onClose={() => setGiftFor(null)}
        onPosted={() => giftFor && feed.patch({ ...giftFor, commentsCount: giftFor.commentsCount + 1 })}
      />
    </View>
  );
}
