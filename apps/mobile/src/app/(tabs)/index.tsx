import type { FeedItem, FeedSort } from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  View,
} from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { LinearGradient } from "expo-linear-gradient";
import { GlassButton } from "@/components/Glass";
import {
  AppText,
  Avatar,
  BrandBand,
  Button,
  useScrollTopPad,
  Card,
  EmptyState,
  FrenzMark,
  Icon,
  Notice,
} from "@/components/ui";
import { FeedCard } from "@/features/feed/FeedCard";
import { useFeed } from "@/features/feed/use-feed";
import { useTheme } from "@/theme/ThemeProvider";

const SORTS: { value: FeedSort; label: string }[] = [
  { value: "for_you", label: "For You" },
  { value: "following", label: "Following" },
];

export default function HomeScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const [sort, setSort] = useState<FeedSort>("for_you");
  // Following needs a sign-in; signed out, the tab asks for one instead of loading.
  const wantsSignIn = sort === "following" && !signedIn;
  const feed = useFeed(
    wantsSignIn ? "for_you" : sort,
    `${auth.session?.user.id ?? "anon"}:${wantsSignIn}`,
  );
  const [reactError, setReactError] = useState<string | null>(null);
  const topPad = useScrollTopPad(true);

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
      <BrandBand />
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
          <FrenzMark size={34} />
          <AppText variant="title" style={{ flex: 1, fontSize: 23 }}>
            Frenz
          </AppText>
          <GlassButton
            icon="play"
            accessibilityLabel="Reels"
            onPress={() => router.push("/reels")}
          />
          <GlassButton
            icon="search"
            accessibilityLabel="Search"
            onPress={() => router.push("/explore")}
          />
          <GlassButton
            icon="add"
            accessibilityLabel="Create"
            onPress={() => router.push("/create")}
          />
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

        {/* Into Reels and AI Reels: the full-screen vertical viewer. */}
        <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
          {(
            [
              { key: "for_you", label: "Reels", icon: "film" },
              { key: "ai", label: "AI Reels", icon: "sparkles" },
            ] as const
          ).map((r) => (
            <Pressable
              key={r.key}
              accessibilityRole="button"
              accessibilityLabel={`Open ${r.label}`}
              onPress={() =>
                router.push({ pathname: "/reels", params: { tab: r.key } })
              }
              style={({ pressed }) => ({
                flex: 1,
                transform: [{ scale: pressed ? 0.97 : 1 }],
              })}
            >
              <LinearGradient
                colors={
                  r.key === "ai"
                    ? theme.colors.gradientTileB
                    : theme.colors.gradientTileA
                }
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 10,
                  borderRadius: theme.radius.lg,
                  paddingHorizontal: 14,
                  height: 56,
                }}
              >
                <View
                  style={{
                    width: 32,
                    height: 32,
                    borderRadius: 16,
                    backgroundColor: theme.colors.onGradientSoft,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Icon
                    name={r.icon}
                    size={17}
                    color={theme.colors.onGradient}
                  />
                </View>
                <AppText
                  variant="bodyStrong"
                  style={{ color: theme.colors.onGradient, flex: 1 }}
                >
                  {r.label}
                </AppText>
                <Icon
                  name="chevron-forward"
                  size={16}
                  color={theme.colors.onGradientMuted}
                />
              </LinearGradient>
            </Pressable>
          ))}
        </View>

        {/* Feed tabs, like the website's For You · Following row. */}
        <View
          accessibilityRole="tablist"
          style={{
            flexDirection: "row",
            gap: theme.spacing.xl,
            borderBottomWidth: 1,
            borderBottomColor: theme.colors.border,
          }}
        >
          {SORTS.map((s) => {
            const on = s.value === sort;
            return (
              <Pressable
                key={s.value}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => setSort(s.value)}
                style={{
                  paddingBottom: 10,
                  marginBottom: -1,
                  borderBottomWidth: 2.5,
                  borderBottomColor: on
                    ? theme.colors.accentInk
                    : theme.colors.transparent,
                }}
              >
                <AppText variant="heading" tone={on ? "primary" : "secondary"}>
                  {s.label}
                </AppText>
              </Pressable>
            );
          })}
        </View>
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
        data={wantsSignIn ? [] : feed.items}
        keyExtractor={(i) => i.id}
        renderItem={({ item }) => (
          <FeedCard
            item={item}
            signedIn={signedIn}
            onReact={(i, t) => void onReact(i, t)}
            onNeedSignIn={() => router.push("/sign-in")}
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
        onEndReached={() => void feed.loadMore()}
        onEndReachedThreshold={0.6}
        refreshControl={
          <RefreshControl
            refreshing={feed.status === "refreshing"}
            onRefresh={() => void feed.refresh()}
            tintColor={theme.colors.accentInk}
          />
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
    </View>
  );
}
