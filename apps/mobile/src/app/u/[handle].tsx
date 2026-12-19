/**
 * Someone's profile — the website's app/u/[handle] for the app, by its privacy rules (GET /api/v1/app/people/[handle]).
 * Gift, Message and Add friend live here; gifting is how coins go to people (the wallet has no Send).
 * A private account you can't see shows only its card; a blocked, suspended or missing one says so.
 */
import { PlanSeals } from "@/features/plan/PlanSeals";
import { LinearGradient } from "expo-linear-gradient";
import { FrenzsaveError, profileShareUrl, type FriendshipState, type PersonProfile } from "@frenzsave/sdk";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, Share, StyleSheet, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { HeaderGlassButton } from "@/components/Glass";
import { PostGrid } from "@/components/PostGrid";
import { AppText, Avatar, Badge, Button, Card, EmptyState, Icon, Notice } from "@/components/ui";
import { REPORT_REASONS } from "@/features/chat/options-spec";
import { ExclusiveTab } from "@/features/exclusive/ExclusiveTab";
import { buttonFor } from "@/features/explore/friend-state";
import { GiftSheet } from "@/features/gift/GiftSheet";
import { getApi } from "@/lib/api";
import { choose } from "@/lib/choose";
import { env } from "@/lib/env";
import { compactCount } from "@/lib/format";
import { PhotoViewer } from "@/features/me/PhotoViewer";
import { ReputationPill } from "@/features/profile/ReputationPill";
import { joinedLine, relationChips, visitorTabs, type VisitorTab } from "@/features/profile/visitor-profile";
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
  const [following, setFollowing] = useState<boolean | null>(null);
  const [tab, setTab] = useState<VisitorTab>("posts");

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
          setFollowing(v.isFollowing);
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

  const isFollowing = following ?? p.isFollowing;
  const follow = async () => {
    if (!signedIn) return needSignIn();
    const next = !isFollowing;
    setFollowing(next);
    try {
      const r = await getApi().follow(p.id, next);
      setFollowing(r.following);
    } catch (e) {
      setFollowing(!next);
      Alert.alert("Not done", errText(e, "Try again."));
    }
  };
  const share = () => void Share.share({ message: profileShareUrl(env.apiBaseUrl, p.handle) }).catch(() => undefined);
  const tabs = visitorTabs(p);
  const shownTab = tabs.some((t) => t.key === tab) ? tab : "posts";
  const chips = relationChips({ friendship: state, followsYou: !!p.followsYou, isFollowing, mutualFriends: p.mutualFriends ?? 0 });
  const joined = joinedLine(p.joinedAt ?? null);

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
              {/* fades into the page from below, like your own profile's cover */}
              <LinearGradient pointerEvents="none" colors={[theme.colors.transparent, theme.colors.background]} locations={[0.45, 1]} style={StyleSheet.absoluteFill} />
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
              <PlanSeals plan={p.plan} size={18} />
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
              <AppText tone="secondary">@{p.handle}</AppText>
              {p.typeLabel ? <Badge label={p.typeLabel} /> : null}
              {p.reputation ? <ReputationPill reputation={p.reputation} /> : null}
            </View>
            {/* the website's visitor hero line: headline, mood and status */}
            {p.headline || p.mood || p.status ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 8, rowGap: 2, marginTop: 2 }}>
                {p.headline ? (
                  <AppText variant="callout" tone="secondary">
                    {p.headline}
                  </AppText>
                ) : null}
                {p.mood ? (
                  <AppText variant="callout" style={{ color: theme.colors.accent, fontFamily: theme.typography.bodyStrong.fontFamily }}>
                    {p.mood}
                  </AppText>
                ) : null}
                {p.status ? (
                  <AppText variant="callout" tone="secondary">
                    {p.status}
                  </AppText>
                ) : null}
              </View>
            ) : null}
          </View>
          {p.bio ? <AppText>{p.bio}</AppText> : null}
          {p.location || p.website || joined ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", columnGap: 14, rowGap: 6 }}>
              {p.location ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }} accessibilityLabel={`Location: ${p.location}`}>
                  <Icon name="location-outline" size={15} color={theme.colors.textSecondary} />
                  <AppText variant="caption" tone="secondary">
                    {p.location}
                  </AppText>
                </View>
              ) : null}
              {p.website ? (
                <Pressable accessibilityRole="link" onPress={() => void openExternal(p.website!)}>
                  <AppText variant="caption" numberOfLines={1} style={{ color: theme.colors.brand, fontFamily: theme.typography.bodyStrong.fontFamily }}>
                    {p.website.replace(/^https?:\/\//, "")}
                  </AppText>
                </Pressable>
              ) : null}
              {joined ? (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                  <Icon name="calendar-outline" size={15} color={theme.colors.textSecondary} />
                  <AppText variant="caption" tone="secondary">
                    {joined}
                  </AppText>
                </View>
              ) : null}
            </View>
          ) : null}

          <View style={{ flexDirection: "row" }}>
            <Stat value={p.postsCount} label="Posts" />
            <Stat value={p.followersCount} label="Followers" />
            <Stat value={p.followingCount} label="Following" />
            {p.likesCount !== undefined ? <Stat value={p.likesCount} label="Likes" /> : null}
          </View>
          {chips.length ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {chips.map((c) => (
                <View key={c} style={{ borderRadius: theme.radius.pill, backgroundColor: theme.colors.accentSoft, paddingHorizontal: 10, paddingVertical: 4 }}>
                  <AppText variant="caption" style={{ color: theme.colors.accentInk, fontWeight: "600" }}>
                    {c}
                  </AppText>
                </View>
              ))}
            </View>
          ) : null}

          {p.viewerHasBlocked ? (
            <Notice tone="info">You blocked this account. Unblock them in Settings → Privacy to see their posts.</Notice>
          ) : (
            <View style={{ gap: 8 }}>
              {/* like the website: Follow and Message side by side, then Add friend, Gift and Share */}
              <View style={{ flexDirection: "row", gap: 8 }}>
                <Button size="sm" label={isFollowing ? "Following" : p.followsYou ? "Follow back" : "Follow"} variant={isFollowing ? "outline" : "primary"} flex onPress={() => void follow()} />
                <Button size="sm" label="Message" variant="outline" icon="chatbubble-outline" flex onPress={() => void message()} />
              </View>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {b.action || state === "friends" ? <Button size="sm" label={busy ? "…" : b.label} variant={b.quiet ? "outline" : "ink"} flex disabled={!b.action || busy} onPress={() => void act()} /> : null}
                <Button size="sm" label="Gift" variant="outline" icon="gift-outline" flex onPress={() => (signedIn ? setGifting(true) : needSignIn())} />
                <Button size="sm" label="Share" variant="outline" icon="share-outline" flex onPress={share} />
              </View>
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
          ) : (
            <View style={{ gap: theme.spacing.md }}>
              {tabs.length > 1 ? (
                <View accessibilityRole="tablist" style={{ flexDirection: "row", borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
                  {tabs.map((t) => {
                    const on = t.key === shownTab;
                    return (
                      <Pressable key={t.key} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setTab(t.key)} style={{ flex: 1, alignItems: "center", paddingVertical: 12, borderBottomWidth: 2, borderBottomColor: on ? theme.colors.accent : theme.colors.transparent }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                          {t.key === "exclusive" ? <Icon name="lock-closed" size={13} color={on ? theme.colors.text : theme.colors.textSecondary} /> : null}
                          <AppText variant="bodyStrong" style={{ color: on ? theme.colors.text : theme.colors.textSecondary }}>
                            {t.label}
                          </AppText>
                        </View>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
              {shownTab === "exclusive" && p.exclusive ? (
                <ExclusiveTab creator={{ id: p.id, displayName: p.displayName, handle: p.handle, avatarUrl: p.avatarUrl, isVerified: p.isVerified }} ex={p.exclusive} signedIn={signedIn} />
              ) : (shownTab === "reels" ? p.posts.filter((t) => t.mediaKind === "video") : p.posts).length ? (
                <PostGrid tiles={shownTab === "reels" ? p.posts.filter((t) => t.mediaKind === "video") : p.posts} onOpen={(id) => router.push(`/post/${id}`)} />
              ) : (
                <EmptyState icon="images-outline" title={shownTab === "reels" ? "No reels yet" : "No posts yet"} body={`When ${p.displayName} posts, it shows up here.`} tag={null} />
              )}
            </View>
          )}
        </View>
      </ScrollView>

      <GiftSheet visible={gifting} conversationId={null} recipients={[{ userId: p.id, name: p.displayName, avatarUrl: p.avatarUrl }]} onClose={() => setGifting(false)} />
    </View>
  );
}
