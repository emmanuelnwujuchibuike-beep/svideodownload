/**
 * Explore — find people and posts, and manage friend requests.
 *
 * Before typing: your incoming friend requests (Accept / Decline), People you may know (Add friend), and
 * trending posts. Typing searches people and posts (website /api/search). The Add friend button follows the
 * server's answer every time (friend-state.ts); nothing here is sample data.
 */
import {
  FrenzsaveError,
  type FriendRequest,
  type FriendshipState,
  type PersonCard,
  type PostTile,
  type SearchResults,
} from "@frenzsave/sdk";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, TextInput, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { PostGrid } from "@/components/PostGrid";
import {
  AppText,
  Avatar,
  Button,
  Card,
  EmptyState,
  Icon,
  Notice,
  Screen,
  ScreenHeader,
  SectionHeader,
} from "@/components/ui";
import {
  buttonFor,
  statesFrom,
  type FriendStates,
} from "@/features/explore/friend-state";
import { getApi } from "@/lib/api";
import { compactCount } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

type Home = {
  key: string;
  incoming: FriendRequest[];
  people: PersonCard[];
  trending: PostTile[];
  states: FriendStates;
  error: string | null;
};

function messageFor(e: unknown): string {
  return e instanceof FrenzsaveError && e.message
    ? e.message
    : "Something didn't load. Pull down or try again.";
}

function PersonRow({
  name,
  handle,
  avatarUrl,
  verified,
  sub,
  state,
  busy,
  onAction,
}: {
  name: string;
  handle: string;
  avatarUrl: string | null;
  verified: boolean;
  sub?: string | null;
  state: FriendshipState;
  busy: boolean;
  onAction(action: "request" | "cancel" | "accept"): void;
}) {
  const { theme } = useTheme();
  const b = buttonFor(state);
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.md,
        paddingVertical: 10,
      }}
    >
      <Avatar
        uri={avatarUrl}
        size={52}
        ring={false}
        label={`${name}'s photo`}
      />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <AppText
            variant="bodyStrong"
            numberOfLines={1}
            style={{ flexShrink: 1 }}
          >
            {name}
          </AppText>
          {verified ? (
            <Icon
              name="checkmark-circle"
              size={15}
              color={theme.colors.brand}
            />
          ) : null}
        </View>
        <AppText variant="caption" tone="secondary" numberOfLines={1}>
          @{handle}
          {sub ? ` · ${sub}` : ""}
        </AppText>
      </View>
      {b.action || state === "friends" ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${b.label}: ${name}`}
          disabled={!b.action || busy}
          onPress={() => b.action && onAction(b.action)}
          style={({ pressed }) => ({
            minWidth: 104,
            height: 38,
            paddingHorizontal: 14,
            borderRadius: theme.radius.pill,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: b.quiet ? theme.colors.fill : theme.colors.text,
            opacity: busy ? 0.5 : pressed ? 0.8 : 1,
          })}
        >
          {busy ? (
            <ActivityIndicator
              size="small"
              color={b.quiet ? theme.colors.text : theme.colors.background}
            />
          ) : (
            <AppText
              variant="bodyStrong"
              style={{
                fontSize: 14,
                color: b.quiet ? theme.colors.text : theme.colors.background,
              }}
            >
              {b.label}
            </AppText>
          )}
        </Pressable>
      ) : null}
    </View>
  );
}

export default function ExploreScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const params = useLocalSearchParams<{ focus?: string }>();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const selfId = auth.session?.user.id ?? null;
  const sessionKey = `${selfId ?? "anon"}`;

  const [nonce, setNonce] = useState(0);
  const homeKey = `${sessionKey}|${nonce}`;
  const [home, setHome] = useState<Home | null>(null);
  const [states, setStates] = useState<FriendStates>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [actionError, setActionError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{
    q: string;
    data: SearchResults | null;
    error: string | null;
  } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Requests, suggestions and trending posts, together. Signed out: trending only.
  useEffect(() => {
    let live = true;
    const api = getApi();
    Promise.allSettled([
      signedIn
        ? api.friends()
        : Promise.resolve({ friends: [], incoming: [], outgoing: [] }),
      signedIn ? api.peopleSuggestions(20) : Promise.resolve([]),
      api.explore(),
    ]).then(([f, p, t]) => {
      if (!live) return;
      const list =
        f.status === "fulfilled"
          ? f.value
          : { friends: [], incoming: [], outgoing: [] };
      const failed = [f, p, t].find((r) => r.status === "rejected") as
        | PromiseRejectedResult
        | undefined;
      setHome({
        key: homeKey,
        incoming: list.incoming,
        people: p.status === "fulfilled" ? p.value : [],
        trending: t.status === "fulfilled" ? t.value : [],
        states: statesFrom(list, selfId),
        error: failed ? messageFor(failed.reason) : null,
      });
    });
    return () => {
      live = false;
    };
  }, [homeKey, signedIn, selfId]);

  // The server's states, then whatever this screen changed since.
  const merged: FriendStates = { ...(home?.states ?? {}), ...states };

  function onType(text: string) {
    setQuery(text);
    if (timer.current) clearTimeout(timer.current);
    const q = text.trim();
    if (q.length < 2) {
      setResults(null);
      return;
    }
    timer.current = setTimeout(() => {
      getApi()
        .search(q)
        .then(
          (data) => setResults({ q, data, error: null }),
          (e: unknown) => setResults({ q, data: null, error: messageFor(e) }),
        );
    }, 300);
  }

  async function act(
    userId: string,
    action: "request" | "cancel" | "accept" | "decline",
    source: "search" | "suggestion" | "other",
  ) {
    if (!signedIn) {
      router.push("/sign-in");
      return;
    }
    setActionError(null);
    setBusy((b) => ({ ...b, [userId]: true }));
    try {
      const api = getApi();
      const res =
        action === "cancel"
          ? await api.friendRemove(userId)
          : await api.friendAction(userId, action, source);
      setStates((s) => ({ ...s, [userId]: res.state }));
    } catch (e) {
      setActionError(messageFor(e));
    } finally {
      setBusy((b) => ({ ...b, [userId]: false }));
    }
  }

  const searching = query.trim().length >= 2;
  const current = results && results.q === query.trim() ? results : null;
  const incoming = (home?.incoming ?? []).filter(
    (r) => (merged[r.user.id] ?? "incoming") === "incoming",
  );

  return (
    <Screen band>
      <ScreenHeader
        title="Explore"
        subtitle="Find friends and see what everyone's watching."
      />

      <View
        style={[
          {
            flexDirection: "row",
            alignItems: "center",
            gap: theme.spacing.sm,
            minHeight: 52,
            paddingHorizontal: theme.spacing.lg,
            borderRadius: theme.radius.pill,
            backgroundColor: theme.colors.surface,
            borderWidth: 1,
            borderColor: theme.colors.border,
          },
          theme.shadows.card,
        ]}
      >
        <Icon name="search" size={18} color={theme.colors.textSecondary} />
        <TextInput
          accessibilityLabel="Search people and posts"
          placeholder="Search people and posts"
          placeholderTextColor={theme.colors.textSecondary}
          value={query}
          onChangeText={onType}
          autoFocus={params.focus === "1"}
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="search"
          style={{
            flex: 1,
            color: theme.colors.text,
            fontFamily: theme.typography.body.fontFamily,
            fontSize: 16,
            paddingVertical: 12,
          }}
        />
        {query ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            hitSlop={8}
            onPress={() => onType("")}
          >
            <Icon
              name="close-circle"
              size={18}
              color={theme.colors.textSecondary}
            />
          </Pressable>
        ) : null}
      </View>

      {actionError ? <Notice tone="error">{actionError}</Notice> : null}

      {searching ? (
        !current ? (
          <ActivityIndicator
            style={{ marginTop: theme.spacing.lg }}
            color={theme.colors.textSecondary}
          />
        ) : current.error ? (
          <Notice tone="error">{current.error}</Notice>
        ) : current.data &&
          (current.data.people.length || current.data.posts.length) ? (
          <View style={{ gap: theme.spacing.lg }}>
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
                    sub={
                      p.followersCount
                        ? `${compactCount(p.followersCount)} followers`
                        : null
                    }
                    state={merged[p.id] ?? "none"}
                    busy={!!busy[p.id]}
                    onAction={(a) => void act(p.id, a, "search")}
                  />
                ))}
              </View>
            ) : null}
            {current.data.posts.length ? (
              <View
                style={{
                  gap: theme.spacing.sm,
                  marginHorizontal: -theme.spacing.lg,
                }}
              >
                <View style={{ paddingHorizontal: theme.spacing.lg }}>
                  <SectionHeader title="Posts" />
                </View>
                <PostGrid
                  tiles={current.data.posts}
                  onOpen={(id) => router.push(`/post/${id}`)}
                />
              </View>
            ) : null}
          </View>
        ) : (
          <Card>
            <EmptyState
              icon="search-outline"
              title="No matches"
              body={`Nothing on Frenz matches "${current.q}" yet. Try a name or @handle.`}
              tag={null}
            />
          </Card>
        )
      ) : !home || home.key !== homeKey ? (
        <ActivityIndicator
          style={{ marginTop: theme.spacing.lg }}
          color={theme.colors.textSecondary}
        />
      ) : (
        <View style={{ gap: theme.spacing.xl }}>
          {home.error ? (
            <View style={{ gap: theme.spacing.sm }}>
              <Notice tone="error">{home.error}</Notice>
              <Button
                label="Try again"
                variant="outline"
                icon="refresh"
                onPress={() => setNonce((n) => n + 1)}
              />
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
                    busy={!!busy[r.user.id]}
                    onAction={() => void act(r.user.id, "accept", "other")}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Decline ${r.user.displayName}'s request`}
                    disabled={!!busy[r.user.id]}
                    onPress={() => void act(r.user.id, "decline", "other")}
                    style={{
                      alignSelf: "flex-end",
                      paddingVertical: 4,
                      paddingHorizontal: 8,
                    }}
                  >
                    <AppText variant="caption" tone="secondary">
                      Decline
                    </AppText>
                  </Pressable>
                </View>
              ))}
            </View>
          ) : null}

          {signedIn ? (
            home.people.length ? (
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
                    busy={!!busy[p.id]}
                    onAction={(a) => void act(p.id, a, "suggestion")}
                  />
                ))}
              </View>
            ) : null
          ) : (
            <Card>
              <EmptyState
                icon="people-outline"
                title="Find your friends"
                body="Sign in to see people you may know and send friend requests."
                tag={null}
                action={
                  <Button
                    label="Sign in"
                    onPress={() => router.push("/sign-in")}
                  />
                }
              />
            </Card>
          )}

          {home.trending.length ? (
            <View
              style={{
                gap: theme.spacing.sm,
                marginHorizontal: -theme.spacing.lg,
              }}
            >
              <View style={{ paddingHorizontal: theme.spacing.lg }}>
                <SectionHeader title="Trending" />
              </View>
              <PostGrid
                tiles={home.trending}
                onOpen={(id) => router.push(`/post/${id}`)}
              />
            </View>
          ) : null}
        </View>
      )}
    </Screen>
  );
}
