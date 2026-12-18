/**
 * Your friends — everyone you are friends with, and the requests you sent that are still waiting. Opened from the
 * glass button at the top of Add friends (owner 2026-12-18). Every row is the server's own list; nothing is sample
 * data. Tap a person for their profile, the bubble to message them, or the dots to unfriend.
 */
import { FrenzsaveError, type FriendsList, type FriendUser } from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { GlassButton } from "@/components/Glass";
import { AppText, Avatar, Button, Card, EmptyState, Icon, Notice, Screen, ScreenHeader, SectionHeader } from "@/components/ui";
import { matchFriends } from "@/features/explore/friends-filter";
import { SearchField } from "@/features/explore/PeopleParts";
import { getApi } from "@/lib/api";
import { choose } from "@/lib/choose";
import { useTheme } from "@/theme/ThemeProvider";

const errText = (e: unknown, fallback: string) => (e instanceof FrenzsaveError && e.message ? e.message : fallback);

function FriendRow({ u, busy, trailing }: { u: FriendUser; busy: boolean; trailing: React.ReactNode }) {
  const { theme } = useTheme();
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${u.displayName}, @${u.handle}`}
      onPress={() => router.push({ pathname: "/u/[handle]", params: { handle: u.handle } })}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingVertical: 10, opacity: pressed ? 0.7 : 1 })}
    >
      <Avatar uri={u.avatarUrl} handle={u.handle} size={52} ring={false} label={`${u.displayName}'s photo`} />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <AppText variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
            {u.displayName}
          </AppText>
          {u.isVerified ? <Icon name="checkmark-circle" size={15} color={theme.colors.brand} /> : null}
        </View>
        <AppText variant="caption" tone="secondary" numberOfLines={1}>
          @{u.handle}
        </AppText>
      </View>
      {busy ? <ActivityIndicator color={theme.colors.textSecondary} /> : trailing}
    </Pressable>
  );
}

export default function FriendsListScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const [list, setList] = useState<FriendsList | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!signedIn) return;
    const ctl = new AbortController();
    getApi()
      .friends(ctl.signal)
      .then(
        (v) => {
          if (ctl.signal.aborted) return;
          setList(v);
          setError(null);
        },
        (e: unknown) => !ctl.signal.aborted && setError(errText(e, "Your friends didn't load. Try again.")),
      );
    return () => ctl.abort();
  }, [signedIn, nonce]);

  const drop = (u: FriendUser) => setList((l) => (l ? { ...l, friends: l.friends.filter((f) => f.user.id !== u.id), outgoing: l.outgoing.filter((r) => r.user.id !== u.id) } : l));

  const remove = async (u: FriendUser, fallback: string) => {
    setBusy((b) => ({ ...b, [u.id]: true }));
    try {
      await getApi().friendRemove(u.id);
      drop(u);
    } catch (e) {
      Alert.alert("Not done", errText(e, fallback));
    } finally {
      setBusy((b) => ({ ...b, [u.id]: false }));
    }
  };

  const message = async (u: FriendUser) => {
    try {
      const { id } = await getApi().startDirectChat(u.id);
      router.push({ pathname: "/chat/[id]", params: { id, title: u.displayName, avatar: u.avatarUrl ?? "", verified: u.isVerified ? "1" : "", handle: u.handle, other: u.id } });
    } catch (e) {
      Alert.alert("Can't message", errText(e, "You can't message this person right now."));
    }
  };

  const more = (u: FriendUser) =>
    choose(u.displayName, [
      {
        label: "Unfriend",
        destructive: true,
        run: () =>
          Alert.alert(`Unfriend ${u.displayName}?`, "You can send a new friend request later.", [
            { text: "Cancel", style: "cancel" },
            { text: "Unfriend", style: "destructive", onPress: () => void remove(u, "You're still friends. Try again.") },
          ]),
      },
    ]);

  const friends = matchFriends(list?.friends ?? [], query);
  const sent = matchFriends(list?.outgoing ?? [], query);

  return (
    <Screen edges={[]}>
      <ScreenHeader title="Your friends" subtitle={list ? (list.friends.length === 1 ? "1 friend" : `${list.friends.length} friends`) : undefined} />

      {!signedIn ? (
        <Card>
          <EmptyState icon="people-outline" title="See your friends" body="Sign in to see the people you're friends with." tag={null} action={<Button label="Sign in" onPress={() => router.push("/sign-in")} />} />
        </Card>
      ) : error && !list ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Notice tone="error">{error}</Notice>
          <Button label="Try again" variant="outline" icon="refresh" onPress={() => setNonce((n) => n + 1)} />
        </View>
      ) : !list ? (
        <ActivityIndicator style={{ marginTop: theme.spacing.lg }} color={theme.colors.textSecondary} />
      ) : !list.friends.length && !list.outgoing.length ? (
        <Card>
          <EmptyState icon="people-outline" title="No friends yet" body="Find people you know and send them a friend request." tag={null} action={<Button label="Add friends" onPress={() => router.back()} />} />
        </Card>
      ) : (
        <View style={{ gap: theme.spacing.xl }}>
          <SearchField placeholder="Search your friends" value={query} onChangeText={setQuery} />
          {friends.length ? (
            <View>
              {friends.map((f) => (
                <FriendRow
                  key={f.user.id}
                  u={f.user}
                  busy={!!busy[f.user.id]}
                  trailing={
                    <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
                      <GlassButton icon="chatbubble-outline" size={38} accessibilityLabel={`Message ${f.user.displayName}`} onPress={() => void message(f.user)} />
                      <GlassButton icon="ellipsis-horizontal" size={38} accessibilityLabel={`More for ${f.user.displayName}`} onPress={() => more(f.user)} />
                    </View>
                  }
                />
              ))}
            </View>
          ) : query.trim() && !sent.length ? (
            <AppText tone="secondary" style={{ textAlign: "center" }}>
              No friends match “{query.trim()}”.
            </AppText>
          ) : null}

          {sent.length ? (
            <View>
              <SectionHeader title={`Sent requests · ${sent.length}`} />
              {sent.map((r) => (
                <FriendRow key={r.user.id} u={r.user} busy={!!busy[r.user.id]} trailing={<GlassButton icon="close" label="Cancel" size={38} accessibilityLabel={`Cancel your request to ${r.user.displayName}`} onPress={() => void remove(r.user, "Your request is still waiting. Try again.")} />} />
              ))}
            </View>
          ) : null}
        </View>
      )}
    </Screen>
  );
}
