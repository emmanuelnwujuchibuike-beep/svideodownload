/**
 * Explore — discover people and videos (search and Add friends are their own pages: /search, /friends).
 *
 * Top: a glass search field that opens Search. Then a sideways rail of people recommended around you (the
 * website's suggestions with filter=nearby — same country or city); when nobody near you is on Frenz yet the
 * rail shows general recommendations and says so. Below: trending videos in two columns. Nothing is sample data.
 */
import type { PersonCard, PostTile } from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { GlassButton, GlassSurface } from "@/components/Glass";
import { PostGrid } from "@/components/PostGrid";
import { AppText, Avatar, Button, Card, EmptyState, Icon, Notice, Screen, ScreenHeader, SectionHeader } from "@/components/ui";
import { buttonFor, statesFrom, type FriendStates } from "@/features/explore/friend-state";
import { messageFor, SearchField, useFriendActions } from "@/features/explore/PeopleParts";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

type Home = {
  key: string;
  people: PersonCard[];
  /** true when the rail is people near you; false when it fell back to general recommendations. */
  nearby: boolean;
  videos: PostTile[];
  states: FriendStates;
  error: string | null;
};

const CARD = 148;

function PersonCardView({
  p,
  state,
  busy,
  onAction,
}: {
  p: PersonCard;
  state: FriendStates[string];
  busy: boolean;
  onAction(a: "request" | "cancel" | "accept"): void;
}) {
  const { theme } = useTheme();
  const router = useRouter();
  const b = buttonFor(state ?? "none");
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${p.displayName}, @${p.handle}`} onPress={() => router.push({ pathname: "/u/[handle]", params: { handle: p.handle } })}>
    <GlassSurface style={{ width: CARD, borderRadius: theme.radius.lg, padding: theme.spacing.md, alignItems: "center", gap: 6 }}>
      <Avatar uri={p.avatarUrl} size={72} ring={false} label={`${p.displayName}'s photo`} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 3, maxWidth: "100%" }}>
        <AppText variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
          {p.displayName}
        </AppText>
        {p.isVerified ? <Icon name="checkmark-circle" size={14} color={theme.colors.brand} /> : null}
      </View>
      <AppText variant="caption" tone="secondary" numberOfLines={1}>
        {p.reason ?? `@${p.handle}`}
      </AppText>
      {b.action || state === "friends" ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${b.label}: ${p.displayName}`}
          disabled={!b.action || busy}
          onPress={() => b.action && onAction(b.action)}
          style={({ pressed }) => ({
            alignSelf: "stretch",
            height: 34,
            marginTop: 4,
            borderRadius: theme.radius.pill,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: b.quiet ? theme.colors.fill : theme.colors.text,
            opacity: busy ? 0.5 : pressed ? 0.8 : 1,
          })}
        >
          {busy ? (
            <ActivityIndicator size="small" color={b.quiet ? theme.colors.text : theme.colors.background} />
          ) : (
            <AppText variant="bodyStrong" style={{ fontSize: 14, color: b.quiet ? theme.colors.text : theme.colors.background }}>
              {b.label}
            </AppText>
          )}
        </Pressable>
      ) : null}
    </GlassSurface>
    </Pressable>
  );
}

export default function ExploreScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const selfId = auth.session?.user.id ?? null;
  const [nonce, setNonce] = useState(0);
  const homeKey = `${selfId ?? "anon"}|${nonce}`;
  const [home, setHome] = useState<Home | null>(null);
  const friends = useFriendActions();

  useEffect(() => {
    let live = true;
    const api = getApi();
    const empty = { friends: [], incoming: [], outgoing: [] };
    // People near you first; if nobody near you is on Frenz yet, general recommendations (labelled as such).
    const people = signedIn
      ? api.peopleSuggestions(20, undefined, "nearby").then(async (near) => (near.length ? { list: near, nearby: true } : { list: await api.peopleSuggestions(20), nearby: false }))
      : Promise.resolve({ list: [] as PersonCard[], nearby: false });
    Promise.allSettled([people, api.explore(), signedIn ? api.friends() : Promise.resolve(empty)]).then(([p, t, f]) => {
      if (!live) return;
      const posts = t.status === "fulfilled" ? t.value : [];
      const videos = posts.filter((x) => x.mediaKind === "video");
      const failed = [p, t].find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
      setHome({
        key: homeKey,
        people: p.status === "fulfilled" ? p.value.list : [],
        nearby: p.status === "fulfilled" && p.value.nearby,
        // Videos first; if trending has none right now, every trending post rather than an empty page.
        videos: videos.length ? videos : posts,
        states: statesFrom(f.status === "fulfilled" ? f.value : empty, selfId),
        error: failed ? messageFor(failed.reason) : null,
      });
    });
    return () => {
      live = false;
    };
  }, [homeKey, signedIn, selfId]);

  const merged: FriendStates = { ...(home?.states ?? {}), ...friends.states };
  const ready = home && home.key === homeKey;

  return (
    <Screen band>
      <ScreenHeader
        title="Explore"
        right={<GlassButton icon="person-add-outline" accessibilityLabel="Add friends" size={40} onPress={() => router.push("/friends")} />}
      />
      <SearchField placeholder="Search people and videos" onPress={() => router.push("/search")} />
      {friends.error ? <Notice tone="error">{friends.error}</Notice> : null}

      {!ready ? (
        <ActivityIndicator style={{ marginTop: theme.spacing.lg }} color={theme.colors.textSecondary} />
      ) : (
        <View style={{ gap: theme.spacing.xl }}>
          {home.error ? (
            <View style={{ gap: theme.spacing.sm }}>
              <Notice tone="error">{home.error}</Notice>
              <Button label="Try again" variant="outline" icon="refresh" onPress={() => setNonce((n) => n + 1)} />
            </View>
          ) : null}

          {signedIn ? (
            home.people.length ? (
              <View style={{ gap: theme.spacing.sm, marginHorizontal: -theme.spacing.lg }}>
                <View style={{ paddingHorizontal: theme.spacing.lg }}>
                  <SectionHeader title={home.nearby ? "People around you" : "Recommended for you"} />
                  {!home.nearby ? (
                    <AppText variant="caption" tone="secondary">
                      No one near you is on Frenz yet. Setting your city in Edit profile helps find them.
                    </AppText>
                  ) : null}
                </View>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: theme.spacing.md, paddingHorizontal: theme.spacing.lg, paddingVertical: 4 }}
                >
                  {home.people.map((p) => (
                    <PersonCardView
                      key={p.id}
                      p={p}
                      state={merged[p.id] ?? "none"}
                      busy={!!friends.busy[p.id]}
                      onAction={(a) => void friends.act(p.id, a, "suggestion")}
                    />
                  ))}
                </ScrollView>
              </View>
            ) : null
          ) : (
            <Card>
              <EmptyState
                icon="people-outline"
                title="See who's around you"
                body="Sign in to see people near you and add friends."
                tag={null}
                action={<Button label="Sign in" onPress={() => router.push("/sign-in")} />}
              />
            </Card>
          )}

          {home.videos.length ? (
            <View style={{ gap: theme.spacing.sm, marginHorizontal: -theme.spacing.lg }}>
              <View style={{ paddingHorizontal: theme.spacing.lg }}>
                <SectionHeader title="Trending videos" />
              </View>
              <PostGrid tiles={home.videos} columns={2} onOpen={(id) => router.push(`/post/${id}`)} />
            </View>
          ) : !home.error ? (
            <Card>
              <EmptyState icon="videocam-outline" title="Nothing trending yet" body="New videos show up here as people post them." tag={null} />
            </Card>
          ) : null}
        </View>
      )}
    </Screen>
  );
}
