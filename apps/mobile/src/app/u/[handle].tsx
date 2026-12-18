/**
 * Someone's profile — the website's app/u/[handle] for the app, by its privacy rules (GET /api/v1/app/people/[handle]).
 * Gift, Message and Add friend live here; gifting is how coins go to people (the wallet has no Send).
 * A private account you can't see shows only its card; a blocked, suspended or missing one says so.
 */
import { LinearGradient } from "expo-linear-gradient";
import { FrenzsaveError, type FriendshipState, type PersonProfile } from "@frenzsave/sdk";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, StyleSheet, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { HeaderGlassButton } from "@/components/Glass";
import { PostGrid } from "@/components/PostGrid";
import { AppText, Avatar, Button, Card, EmptyState, Icon, Notice } from "@/components/ui";
import { REPORT_REASONS } from "@/features/chat/options-spec";
import { buttonFor } from "@/features/explore/friend-state";
import { GiftSheet } from "@/features/gift/GiftSheet";
import { getApi } from "@/lib/api";
import { choose } from "@/lib/choose";
import { compactCount } from "@/lib/format";
import { PhotoViewer } from "@/features/me/PhotoViewer";
import { useTheme } from "@/theme/ThemeProvider";
import { openExternal } from "@/features/links/leave";

function errText(e: unknown, fallback: string) {
  return e instanceof FrenzsaveError && e.message ? e.message : fallback;
}

function Stat({ value, label }: { value: number | null; label: string }) {
  return (
    <View style={{ flex: 1, alignItems: "center" }}>
      <AppText variant="heading">{value === null ? "—" : compactCount(value)}</AppText>
      <AppText variant="caption" tone="secondary">
        {label}
      </AppText>
    </View>
  );
}

export default function PersonScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const { handle } = useLocalSearchParams<{ handle: string }>();
  const [p, setP] = useState<PersonProfile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [friend, setFriend] = useState<FriendshipState | null>(null);
  const [busy, setBusy] = useState(false);
  const [gifting, setGifting] = useState(false);
  const [viewing, setViewing] = useState<"avatar" | "banner" | null>(null);

  useEffect(() => {
    const ctl = new AbortController();
    getApi()
      .personProfile(String(handle), ctl.signal)
      .then(
        (v) => {
          if (ctl.signal.aborted) return;
          if (v.isOwner) return router.replace("/(tabs)/profile");
          setP(v);
          setFriend(v.friendship);
          setError(null);
        },
        (e: unknown) => !ctl.signal.aborted && setError(errText(e, "This profile couldn't load.")),
      );
    return () => ctl.abort();
  }, [handle, nonce, router]);

  if (!p) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.background, padding: theme.spacing.lg, paddingTop: 120, gap: theme.spacing.md }}>
        <Stack.Screen options={{ title: "", headerTransparent: true }} />
        {error ? (
          <>
            <Card>
              <EmptyState icon="person-circle-outline" title="Not available" body={error} tag={null} />
            </Card>
            <Button label="Try again" variant="outline" icon="refresh" onPress={() => setNonce((n) => n + 1)} />
          </>
        ) : (
          <ActivityIndicator color={theme.colors.textSecondary} />
        )}
      </View>
    );
  }

  const state = friend ?? "none";
  const b = buttonFor(state);
  const needSignIn = () => router.push("/sign-in");

  const act = async () => {
    if (!signedIn) return needSignIn();
    if (!b.action || busy) return;
    setBusy(true);
    try {
      const api = getApi();
      const res = b.action === "cancel" ? await api.friendRemove(p.id) : await api.friendAction(p.id, b.action, "other");
      setFriend(res.state);
    } catch (e) {
      Alert.alert("Not done", errText(e, "Try again."));
    } finally {
      setBusy(false);
    }
  };

  const message = async () => {
    if (!signedIn) return needSignIn();
    try {
      const { id } = await getApi().startDirectChat(p.id);
      router.push({ pathname: "/chat/[id]", params: { id, title: p.displayName, avatar: p.avatarUrl ?? "", verified: p.isVerified ? "1" : "", handle: p.handle, other: p.id } });
    } catch (e) {
      Alert.alert("Can't message", errText(e, "You can't message this person right now."));
    }
  };

  const more = () =>
    choose(p.displayName, [
      {
        label: "Block",
        destructive: true,
        run: () =>
          Alert.alert(`Block ${p.displayName}?`, "They won't be able to message you or see your profile.", [
            { text: "Cancel", style: "cancel" },
            {
              text: "Block",
              style: "destructive",
              onPress: () =>
                void getApi()
                  .block(p.id)
                  .then(
                    () => router.back(),
                    (e: unknown) => Alert.alert("Not blocked", errText(e, "Try again.")),
                  ),
            },
          ]),
      },
      {
        label: "Report",
        destructive: true,
        run: () =>
          choose(
            `Report ${p.displayName}`,
            REPORT_REASONS.map((reason) => ({
              label: reason,
              run: () =>
                void getApi()
                  .report("user", p.id, reason)
                  .then(
                    () => Alert.alert("Reported", "Thanks — our team will review it."),
                    (e: unknown) => Alert.alert("Not sent", errText(e, "Try again.")),
                  ),
            })),
          ),
      },
    ]);

  const hidden = p.restricted || p.viewerHasBlocked;

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <Stack.Screen
        options={{
          title: "",
          headerTransparent: true,
          headerRight: () => (signedIn ? <HeaderGlassButton icon="ellipsis-horizontal" accessibilityLabel="More" onPress={more} /> : null),
        }}
      />
      <ScrollView contentInsetAdjustmentBehavior="never" contentContainerStyle={{ paddingBottom: theme.spacing.xxxl }}>
        {/* The cover: the member's picture, or — with none — the cover tint, the only place the tint is used (owner 2026-12-18). */}
        <View style={{ height: 200 }}>
          {p.bannerUrl ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`View ${p.displayName}'s cover`} onPress={() => setViewing("banner")} style={StyleSheet.absoluteFill}>
              <Image source={{ uri: p.bannerUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
            </Pressable>
          ) : (
            <>
              <LinearGradient colors={theme.colors.bandTint} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
              <LinearGradient colors={[theme.colors.transparent, theme.colors.background]} locations={[0.5, 1]} style={StyleSheet.absoluteFill} />
            </>
          )}
        </View>
        <View style={{ paddingHorizontal: theme.spacing.lg, marginTop: -44, gap: theme.spacing.md }}>
          <Pressable accessibilityRole="button" accessibilityLabel={`View ${p.displayName}'s photo`} disabled={!p.avatarUrl} onPress={() => setViewing("avatar")} style={{ alignSelf: "flex-start" }}>
            <Avatar uri={p.avatarUrl} size={88} ring={false} label={`${p.displayName}'s photo`} />
          </Pressable>
          <PhotoViewer
            uri={viewing === "avatar" ? p.avatarUrl : viewing === "banner" ? p.bannerUrl : null}
            round={viewing === "avatar"}
            label={viewing === "avatar" ? `${p.displayName}'s photo` : `${p.displayName}'s cover`}
            onClose={() => setViewing(null)}
          />
          <View style={{ gap: 2 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <AppText variant="title" numberOfLines={1} style={{ flexShrink: 1 }}>
                {p.displayName}
              </AppText>
              {p.isVerified ? <Icon name="checkmark-circle" size={18} color={theme.colors.brand} /> : null}
            </View>
            <AppText tone="secondary">@{p.handle}</AppText>
          </View>
          {p.bio ? <AppText>{p.bio}</AppText> : null}
          {p.website ? (
            <Pressable accessibilityRole="link" onPress={() => void openExternal(p.website!)}>
              <AppText tone="accent" numberOfLines={1}>
                {p.website.replace(/^https?:\/\//, "")}
              </AppText>
            </Pressable>
          ) : null}

          <View style={{ flexDirection: "row" }}>
            <Stat value={p.postsCount} label="Posts" />
            <Stat value={p.followersCount} label="Followers" />
            <Stat value={p.followingCount} label="Following" />
          </View>

          {p.viewerHasBlocked ? (
            <Notice tone="info">You blocked this account. Unblock them in Settings → Privacy to see their posts.</Notice>
          ) : (
            <View style={{ flexDirection: "row", gap: 8 }}>
              {b.action || state === "friends" ? <Button label={busy ? "…" : b.label} variant={b.quiet ? "outline" : "ink"} flex disabled={!b.action || busy} onPress={() => void act()} /> : null}
              <Button label="Message" variant="outline" icon="chatbubble-outline" flex onPress={() => void message()} />
              <Button label="Gift" variant="outline" icon="gift-outline" flex onPress={() => (signedIn ? setGifting(true) : needSignIn())} />
            </View>
          )}
        </View>

        <View style={{ marginTop: theme.spacing.xl }}>
          {hidden ? (
            p.restricted ? (
              <View style={{ paddingHorizontal: theme.spacing.lg }}>
                <Card>
                  <EmptyState icon="lock-closed-outline" title="This account is private" body={signedIn ? "Follow to request access to their activity." : "Sign in and follow to see more."} tag={null} />
                </Card>
              </View>
            ) : null
          ) : p.posts.length ? (
            <PostGrid tiles={p.posts} onOpen={(id) => router.push(`/post/${id}`)} />
          ) : (
            <EmptyState icon="images-outline" title="No posts yet" body={`When ${p.displayName} posts, it shows up here.`} tag={null} />
          )}
        </View>
      </ScrollView>

      <GiftSheet visible={gifting} conversationId={null} recipients={[{ userId: p.id, name: p.displayName, avatarUrl: p.avatarUrl }]} onClose={() => setGifting(false)} />
    </View>
  );
}
