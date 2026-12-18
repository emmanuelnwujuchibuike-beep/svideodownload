/**
 * One trending topic, filtered (Explore 2.0): a category shows its trending videos from /api/explore?category=; a
 * hashtag shows the videos whose caption carries it (/api/search, videos). With no videos, the topic's other posts;
 * with nothing at all, a way back to discovering.
 */
import type { ExplorePost, PostTile } from "@frenzsave/sdk";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, View } from "react-native";

import { PostGrid } from "@/components/PostGrid";
import { AppText, Button, Card, EmptyState, Notice } from "@/components/ui";
import { videosOf, type DiscoverVideo } from "@/features/explore/discover";
import { SIDE, VideoPair } from "@/features/explore/DiscoverParts";
import { WatchList } from "@/features/explore/watch-queue";
import { messageFor } from "@/features/explore/PeopleParts";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

type Loaded = { key: string; videos: DiscoverVideo[]; others: PostTile[]; error: string | null };

const NONE: DiscoverVideo[] = [];

export default function ExploreTopic() {
  const router = useRouter();
  const { theme } = useTheme();
  const { kind, value, label } = useLocalSearchParams<{ kind: string; value: string; label?: string }>();
  const [nonce, setNonce] = useState(0);
  const key = `${kind}|${value}|${nonce}`;
  const [data, setData] = useState<Loaded | null>(null);

  useEffect(() => {
    let live = true;
    const api = getApi();
    const load: Promise<ExplorePost[]> =
      kind === "category" ? api.explore(undefined, { sort: "trending", category: String(value), limit: 48 }) : api.search(String(value), undefined, "video").then((r) => r.posts as ExplorePost[]);
    load.then(
      (posts) => live && setData({ key, videos: videosOf(posts), others: posts.filter((p) => p.mediaKind !== "video"), error: null }),
      (e: unknown) => live && setData({ key, videos: [], others: [], error: messageFor(e) }),
    );
    return () => {
      live = false;
    };
  }, [key, kind, value]);

  const current = data?.key === key ? data : null;
  const rows: DiscoverVideo[][] = [];
  for (let i = 0; i < (current?.videos.length ?? 0); i += 2) rows.push(current!.videos.slice(i, i + 2));
  const title = label || (kind === "hashtag" ? `#${value}` : String(value));

  return (
    <WatchList.Provider value={current?.videos ?? NONE}>
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <Stack.Screen options={{ title: "" }} />
      <FlatList
        data={rows}
        keyExtractor={(r) => r[0]!.id}
        renderItem={({ item }) => <VideoPair row={item} />}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: 60 }}
        ListHeaderComponent={
          <View style={{ paddingHorizontal: SIDE, paddingTop: 8, paddingBottom: 16, gap: 6 }}>
            <AppText variant="largeTitle" accessibilityRole="header">
              {title}
            </AppText>
            {current && !current.error ? (
              <AppText variant="callout" tone="secondary">
                {current.videos.length ? `${current.videos.length === 1 ? "1 video" : `${current.videos.length} videos`}${kind === "hashtag" ? " with this tag" : " in this topic"}` : null}
              </AppText>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          !current ? (
            <ActivityIndicator style={{ marginTop: 24 }} color={theme.colors.textSecondary} />
          ) : current.error ? (
            <View style={{ paddingHorizontal: SIDE, gap: 8 }}>
              <Notice tone="error">{current.error}</Notice>
              <Button label="Try again" variant="outline" icon="refresh" onPress={() => setNonce((n) => n + 1)} />
            </View>
          ) : current.others.length ? (
            <View style={{ gap: 8 }}>
              <AppText variant="caption" tone="secondary" style={{ paddingHorizontal: SIDE }}>
                No videos here yet — these are the topic&apos;s photos and audio.
              </AppText>
              <PostGrid tiles={current.others} onOpen={(id) => router.push(`/post/${id}`)} />
            </View>
          ) : (
            <Card style={{ marginHorizontal: SIDE }}>
              <EmptyState icon="pricetag-outline" title="Nothing here yet" body="Nobody has posted in this topic lately." tag={null} action={<Button label="Back to Explore" variant="outline" onPress={() => router.back()} />} />
            </Card>
          )
        }
      />
    </View>
    </WatchList.Provider>
  );
}
