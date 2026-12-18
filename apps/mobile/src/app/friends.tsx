/**
 * Add friends — search people, answer friend requests, and People you may know. Only people: posts live on
 * Explore and Search. Every button follows the server's friendship state; nothing here is sample data.
 */
import type { FriendRequest, PersonCard } from "@frenzsave/sdk";
import { Stack, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { HeaderGlassButton } from "@/components/Glass";
import { AppText, Button, Card, EmptyState, Notice, Screen, ScreenHeader, SectionHeader } from "@/components/ui";
import { statesFrom, type FriendStates } from "@/features/explore/friend-state";
import { messageFor, PersonRow, SearchField, useFriendActions, useSearch } from "@/features/explore/PeopleParts";
import { getApi } from "@/lib/api";
import { compactCount } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

type Home = { key: string; incoming: FriendRequest[]; people: PersonCard[]; states: FriendStates; error: string | null };

export default function AddFriendsScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const selfId = auth.session?.user.id ?? null;
  const [nonce, setNonce] = useState(0);
  const homeKey = `${selfId ?? "anon"}|${nonce}`;
  const [home, setHome] = useState<Home | null>(null);
  const friends = useFriendActions();
  const search = useSearch();

  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    const api = getApi();
    Promise.allSettled([api.friends(), api.peopleSuggestions(30)]).then(([f, p]) => {
      if (!live) return;
      const list = f.status === "fulfilled" ? f.value : { friends: [], incoming: [], outgoing: [] };
      const failed = [f, p].find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
      setHome({
        key: homeKey,
        incoming: list.incoming,
        people: p.status === "fulfilled" ? p.value : [],
        states: statesFrom(list, selfId),
        error: failed ? messageFor(failed.reason) : null,
      });
    });
    return () => {
      live = false;
    };
  }, [homeKey, signedIn, selfId]);

  const merged: FriendStates = { ...(home?.states ?? {}), ...friends.states };
  const incoming = (home?.incoming ?? []).filter((r) => (merged[r.user.id] ?? "incoming") === "incoming");
  const { current } = search;

  return (
    <Screen edges={[]}>
      {/* Your friends list, at the top opposite the back button (owner 2026-12-18). */}
      <Stack.Screen
        options={{
          headerRight: () => (signedIn ? <HeaderGlassButton icon="people-outline" accessibilityLabel="Your friends" onPress={() => router.push("/friends-list")} /> : null),
        }}
      />
      <ScreenHeader title="Add friends" subtitle="Find people you know on Frenz." />
      <SearchField placeholder="Search by name or @handle" value={search.query} onChangeText={search.onType} />
      {friends.error ? <Notice tone="error">{friends.error}</Notice> : null}

      {!signedIn ? (
        <Card>
          <EmptyState
            icon="people-outline"
            title="Find your friends"
            body="Sign in to see people you may know and send friend requests."
            tag={null}
            action={<Button label="Sign in" onPress={() => router.push("/sign-in")} />}
          />
        </Card>
      ) : search.searching ? (
        !current ? (
          <ActivityIndicator style={{ marginTop: theme.spacing.lg }} color={theme.colors.textSecondary} />
        ) : current.error ? (
          <Notice tone="error">{current.error}</Notice>
        ) : current.data?.people.length ? (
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
                state={merged[p.id] ?? "none"}
                busy={!!friends.busy[p.id]}
                onAction={(a) => void friends.act(p.id, a, "search")}
              />
            ))}
          </View>
        ) : (
          <Card>
            <EmptyState icon="search-outline" title="No one found" body={`No one on Frenz matches "${current.q}". Try a name or @handle.`} tag={null} />
          </Card>
        )
      ) : !home || home.key !== homeKey ? (
        <ActivityIndicator style={{ marginTop: theme.spacing.lg }} color={theme.colors.textSecondary} />
      ) : (
        <View style={{ gap: theme.spacing.xl }}>
          {home.error ? (
            <View style={{ gap: theme.spacing.sm }}>
              <Notice tone="error">{home.error}</Notice>
              <Button label="Try again" variant="outline" icon="refresh" onPress={() => setNonce((n) => n + 1)} />
            </View>
          ) : null}

          {incoming.length ? (
            <View>
              <SectionHeader title={`Friend requests · ${incoming.length}`} />
              {incoming.map((r) => (
                <View key={r.id}>
                  <PersonRow
                    name={r.user.displayName}
                    handle={r.user.handle}
                    avatarUrl={r.user.avatarUrl}
                    verified={r.user.isVerified}
                    sub={r.note}
                    state="incoming"
                    busy={!!friends.busy[r.user.id]}
                    onAction={() => void friends.act(r.user.id, "accept", "other")}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Decline ${r.user.displayName}'s request`}
                    disabled={!!friends.busy[r.user.id]}
                    onPress={() => void friends.act(r.user.id, "decline", "other")}
                    style={{ alignSelf: "flex-end", paddingVertical: 4, paddingHorizontal: 8 }}
                  >
                    <AppText variant="caption" tone="secondary">
                      Decline
                    </AppText>
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}

          {home.people.length ? (
            <View>
              <SectionHeader title="People you may know" />
              {home.people.map((p) => (
                <PersonRow
                  key={p.id}
                  name={p.displayName}
                  handle={p.handle}
                  avatarUrl={p.avatarUrl}
                  verified={p.isVerified}
                  sub={p.reason ?? null}
                  state={merged[p.id] ?? "none"}
                  busy={!!friends.busy[p.id]}
                  onAction={(a) => void friends.act(p.id, a, "suggestion")}
                />
              ))}
            </View>
          ) : !incoming.length && !home.error ? (
            <Card>
              <EmptyState icon="people-outline" title="No suggestions yet" body="Search for someone by name or @handle above." tag={null} />
            </Card>
          ) : null}
        </View>
      )}
    </Screen>
  );
}
