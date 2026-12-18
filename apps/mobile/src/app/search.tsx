/** Search — videos, creators, people and topics across Frenz (website /api/search). Opens with the keyboard up. */
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { PostGrid } from "@/components/PostGrid";
import { Card, EmptyState, Notice, Screen, SectionHeader } from "@/components/ui";
import { topicLabel, topicTarget } from "@/features/explore/discover";
import { TopicChip } from "@/features/explore/DiscoverParts";
import { statesFrom, type FriendStates } from "@/features/explore/friend-state";
import { PersonRow, SearchField, useFriendActions, useSearch } from "@/features/explore/PeopleParts";
import { getApi } from "@/lib/api";
import { compactCount } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

export default function SearchScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const selfId = auth.session?.user.id ?? null;
  const friends = useFriendActions();
  const search = useSearch();
  const [known, setKnown] = useState<FriendStates>({});

  // Who's already a friend or asked, so a result's button starts right (fails open to "Add friend").
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    getApi()
      .friends()
      .then(
        (list) => live && setKnown(statesFrom(list, selfId)),
        () => undefined,
      );
    return () => {
      live = false;
    };
  }, [signedIn, selfId]);

  const merged: FriendStates = { ...known, ...friends.states };
  const { current } = search;

  return (
    <Screen edges={[]}>
      <SearchField placeholder="Search videos, creators, people and topics" value={search.query} onChangeText={search.onType} autoFocus />
      {friends.error ? <Notice tone="error">{friends.error}</Notice> : null}

      {!search.searching ? (
        <EmptyState icon="search-outline" title="Search Frenz" body="Find videos by what they're about, creators and people by name or @handle, and topics by #hashtag." tag={null} />
      ) : !current ? (
        <ActivityIndicator style={{ marginTop: theme.spacing.lg }} color={theme.colors.textSecondary} />
      ) : current.error ? (
        <Notice tone="error">{current.error}</Notice>
      ) : current.data && (current.data.people.length || current.data.posts.length || current.data.tags?.length) ? (
        <View style={{ gap: theme.spacing.lg }}>
          {current.data.tags?.length ? (
            <View style={{ gap: theme.spacing.sm, marginHorizontal: -theme.spacing.lg }}>
              <View style={{ paddingHorizontal: theme.spacing.lg }}>
                <SectionHeader title="Topics" />
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: theme.spacing.lg }}>
                {current.data.tags.map((t) => (
                  <TopicChip
                    key={`${t.source}:${t.tag}`}
                    t={t}
                    onPress={() => {
                      const target = topicTarget(t);
                      router.push({ pathname: "/explore-topic", params: { kind: target.kind, value: target.value, label: topicLabel(t) } });
                    }}
                  />
                ))}
              </ScrollView>
            </View>
          ) : null}
          {current.data.people.length ? (
            <View>
              <SectionHeader title="People" />
              {current.data.people.map((p) => (
                <PersonRow
                  key={p.id}
                  name={p.displayName}
                  handle={p.handle}
                  avatarUrl={p.avatarUrl}
                  verified={p.isVerified}
                  sub={p.followersCount ? `${compactCount(p.followersCount)} followers` : null}
                  state={p.id === selfId ? "self" : (merged[p.id] ?? "none")}
                  busy={!!friends.busy[p.id]}
                  onAction={(a) => void friends.act(p.id, a, "search")}
                />
              ))}
            </View>
          ) : null}
          {current.data.posts.length ? (
            <View style={{ gap: theme.spacing.sm, marginHorizontal: -theme.spacing.lg }}>
              <View style={{ paddingHorizontal: theme.spacing.lg }}>
                <SectionHeader title="Videos and posts" />
              </View>
              <PostGrid tiles={current.data.posts} onOpen={(id) => router.push(`/post/${id}`)} />
            </View>
          ) : null}
        </View>
      ) : (
        <Card>
          <EmptyState icon="search-outline" title="No matches" body={`Nothing on Frenz matches "${current.q}" yet. Try a name or @handle.`} tag={null} />
        </Card>
      )}
    </Screen>
  );
}
