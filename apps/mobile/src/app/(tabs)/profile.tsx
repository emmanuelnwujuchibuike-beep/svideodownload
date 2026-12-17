/**
 * Profile, after the website's profile header (design/ProfileHeader.dc.html →
 * features/profile/profile-hero.tsx, 2026-12-16): the cover under the status bar
 * (the member's banner, else the light violet + pink glow), the avatar overlapping
 * it, the name in Sora with the seal and plan, @handle and profile type, bio, one
 * meta row (place · website · joined), the four figures with glyphs and no card,
 * the action row, then the Posts / Reels / Saved grid. Every number is the
 * server's (GET /api/v1/app/profile).
 *
 * Owner, 2026-12-17: Wallpapers sits in the action row where it's clearly visible;
 * Scan & Rewatch and the rest live behind the smaller Tools button.
 */
import type { OwnProfile, ProfileTile } from "@frenzsave/sdk";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  Image,
  Linking,
  Pressable,
  Share,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/auth/AuthProvider";
import { GlassButton } from "@/components/Glass";
import {
  AppText,
  Avatar,
  Badge,
  Button,
  EmptyState,
  Icon,
  Notice,
  Screen,
} from "@/components/ui";
import { useOwnProfile } from "@/features/me/use-profile";
import { env, missingEnv } from "@/lib/env";
import { compactCount } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

const PLAN_LABEL = { free: null, pro: "Pro", business: "Business" } as const;
const TABS = ["Posts", "Reels", "Saved"] as const;
type Tab = (typeof TABS)[number];
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function joinedLabel(iso: string): string | null {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? null
    : `Joined ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** The cover: the member's banner fading into the page, or the light violet + pink glow (never a heavy colour block). */
function Cover({
  bannerUrl,
  children,
}: {
  bannerUrl: string | null;
  children?: React.ReactNode;
}) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ height: 176 + insets.top, overflow: "hidden" }}>
      {bannerUrl ? (
        <>
          <Image
            source={{ uri: bannerUrl }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
            accessibilityIgnoresInvertColors
          />
          <LinearGradient
            colors={[theme.colors.transparent, theme.colors.background]}
            locations={[0.45, 1]}
            style={StyleSheet.absoluteFill}
          />
        </>
      ) : (
        <>
          <LinearGradient
            colors={theme.colors.bandTint}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={StyleSheet.absoluteFill}
          />
          <LinearGradient
            colors={[theme.colors.transparent, theme.colors.background]}
            locations={[0.5, 1]}
            style={StyleSheet.absoluteFill}
          />
        </>
      )}
      <View
        style={{
          paddingTop: insets.top + theme.spacing.sm,
          paddingHorizontal: theme.spacing.lg,
        }}
      >
        {children}
      </View>
    </View>
  );
}

function Stat({
  icon,
  value,
  label,
  first,
  heart,
}: {
  icon: React.ComponentProps<typeof Icon>["name"];
  value: number;
  label: string;
  first?: boolean;
  heart?: boolean;
}) {
  const { theme } = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={`${value} ${label}`}
      style={{ flex: 1, alignItems: "center", gap: 2 }}
    >
      {first ? null : (
        <View
          style={{
            position: "absolute",
            left: 0,
            top: 8,
            bottom: 8,
            width: 1,
            backgroundColor: theme.colors.accentSoft,
          }}
        />
      )}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Icon
          name={icon}
          size={14}
          color={heart ? theme.colors.gradient[2] : theme.colors.accentInk}
        />
        <AppText
          style={{
            fontFamily: theme.typography.largeTitle.fontFamily,
            fontSize: 19,
            lineHeight: 24,
            color: theme.colors.text,
          }}
        >
          {compactCount(value)}
        </AppText>
      </View>
      <AppText variant="caption" tone="secondary">
        {label}
      </AppText>
    </View>
  );
}

function Grid({ tiles }: { tiles: ProfileTile[] }) {
  const { theme } = useTheme();
  const { width } = useWindowDimensions();
  const size = Math.floor((width - 4) / 3);
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 2 }}>
      {tiles.map((t) => {
        const uri =
          t.thumbnailUrl ?? (t.mediaKind === "image" ? t.mediaUrl : null);
        return (
          <View
            key={t.id}
            style={{
              width: size,
              height: size * 1.25,
              backgroundColor: theme.colors.fill,
            }}
          >
            {uri ? (
              <Image
                source={{ uri }}
                style={StyleSheet.absoluteFill}
                resizeMode="cover"
                accessibilityLabel="Post"
              />
            ) : null}
            {t.mediaKind === "video" ? (
              <View style={{ position: "absolute", top: 6, right: 6 }}>
                <Icon name="play" size={16} color={theme.colors.onGradient} />
              </View>
            ) : t.albumCount > 1 ? (
              <View style={{ position: "absolute", top: 6, right: 6 }}>
                <Icon name="copy" size={15} color={theme.colors.onGradient} />
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}

function SignedIn({
  p,
  limited,
  onSettings,
  onTools,
  onEdit,
  onSearch,
}: {
  p: OwnProfile;
  limited: boolean;
  onSettings(): void;
  onTools(): void;
  onEdit(): void;
  onSearch(): void;
}) {
  const { theme } = useTheme();
  const [tab, setTab] = useState<Tab>("Posts");
  // The plan badge, unless the profile type already says the same word (a Business plan on a Business profile).
  const planLabel = PLAN_LABEL[p.plan];
  const plan =
    planLabel && planLabel.toLowerCase() !== p.typeLabel?.toLowerCase()
      ? planLabel
      : null;
  const joined = joinedLabel(p.joinedAt);
  const nameSize =
    p.displayName.length <= 14 ? 26 : p.displayName.length <= 20 ? 23 : 20;
  const tiles =
    tab === "Posts"
      ? p.posts
      : tab === "Reels"
        ? p.posts.filter((t) => t.mediaKind === "video")
        : p.saved;

  return (
    <View>
      <Cover bannerUrl={p.bannerUrl}>
        {/* Like the website: Search on the left, ⋯ (settings) on the right. */}
        <View
          style={{
            flexDirection: "row",
            justifyContent: "space-between",
          }}
        >
          <GlassButton
            icon="search"
            accessibilityLabel="Search"
            onPress={onSearch}
          />
          <GlassButton
            icon="ellipsis-horizontal"
            accessibilityLabel="Settings and more"
            onPress={onSettings}
          />
        </View>
      </Cover>

      <View style={{ paddingHorizontal: 20, gap: 12, marginTop: -44 }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "flex-end",
            justifyContent: "space-between",
          }}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Change profile photo"
            onPress={onEdit}
          >
            <Avatar
              uri={p.avatarUrl}
              size={96}
              label={`${p.displayName}'s photo`}
            />
            <View
              style={{
                position: "absolute",
                right: 0,
                bottom: 2,
                width: 30,
                height: 30,
                borderRadius: 15,
                backgroundColor: theme.colors.text,
                borderWidth: 2,
                borderColor: theme.colors.background,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon
                name="camera-outline"
                size={15}
                color={theme.colors.background}
              />
            </View>
          </Pressable>
          {p.streak ? (
            <View
              accessibilityLabel={`${p.streak}-day streak`}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                paddingHorizontal: 14,
                height: 36,
                borderRadius: 18,
                backgroundColor: theme.colors.accentSoft,
                marginBottom: 6,
              }}
            >
              <Icon name="flame" size={15} color={theme.colors.accentInk} />
              <AppText
                variant="callout"
                style={{
                  color: theme.colors.accentInk,
                  fontFamily: theme.typography.bodyStrong.fontFamily,
                }}
              >
                {p.streak}-day streak
              </AppText>
            </View>
          ) : null}
        </View>

        <View style={{ gap: 4 }}>
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 6,
            }}
          >
            <AppText
              style={{
                fontFamily: theme.typography.largeTitle.fontFamily,
                fontSize: nameSize,
                lineHeight: nameSize + 6,
                letterSpacing: -0.5,
                color: theme.colors.text,
                flexShrink: 1,
              }}
            >
              {p.displayName}
            </AppText>
            {p.isVerified ? (
              <Icon
                name="checkmark-circle"
                size={20}
                color={theme.colors.brand}
              />
            ) : null}
            {plan ? <Badge label={plan} /> : null}
          </View>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 8,
            }}
          >
            <AppText variant="callout" tone="secondary">
              @{p.handle}
            </AppText>
            {p.typeLabel ? <Badge label={p.typeLabel} /> : null}
          </View>
        </View>

        {p.bio ? (
          <AppText variant="callout" style={{ lineHeight: 22 }}>
            {p.bio}
          </AppText>
        ) : null}

        {p.location || p.website || joined ? (
          <View
            style={{
              flexDirection: "row",
              flexWrap: "wrap",
              alignItems: "center",
              columnGap: 14,
              rowGap: 6,
            }}
          >
            {p.location ? (
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 5 }}
                accessibilityLabel={`Location: ${p.location}`}
              >
                <Icon
                  name="location-outline"
                  size={15}
                  color={theme.colors.textSecondary}
                />
                <AppText variant="caption" tone="secondary">
                  {p.location}
                </AppText>
              </View>
            ) : null}
            {p.website ? (
              <Pressable
                accessibilityRole="link"
                onPress={() =>
                  void Linking.openURL(p.website!).catch(() => undefined)
                }
              >
                <AppText
                  variant="caption"
                  style={{
                    color: theme.colors.brand,
                    fontFamily: theme.typography.bodyStrong.fontFamily,
                  }}
                >
                  {p.website.replace(/^https?:\/\//, "")}
                </AppText>
              </Pressable>
            ) : null}
            {joined ? (
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 5 }}
              >
                <Icon
                  name="calendar-outline"
                  size={15}
                  color={theme.colors.textSecondary}
                />
                <AppText variant="caption" tone="secondary">
                  {joined}
                </AppText>
              </View>
            ) : null}
          </View>
        ) : null}

        {limited ? null : (
          <View style={{ flexDirection: "row", marginTop: 4 }}>
            <Stat
              first
              icon="grid-outline"
              value={p.stats.posts}
              label="Posts"
            />
            <Stat
              icon="people-outline"
              value={p.stats.followers}
              label="Followers"
            />
            <Stat
              icon="person-add-outline"
              value={p.stats.following}
              label="Following"
            />
            <Stat heart icon="heart" value={p.stats.likes} label="Likes" />
          </View>
        )}

        {/* The action row: Share, Wallpapers (clearly visible), and the compact Tools button. */}
        <View style={{ flexDirection: "row", gap: 8, marginTop: 4 }}>
          <Button label="Edit profile" variant="ink" flex onPress={onEdit} />
          <Button
            label="Share profile"
            variant="outline"
            icon="share-outline"
            flex
            onPress={() =>
              void Share.share({
                message: `${env.apiBaseUrl}/u/${p.handle}`,
              }).catch(() => undefined)
            }
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Tools"
            onPress={onTools}
            style={({ pressed }) => ({
              width: 54,
              height: 54,
              borderRadius: theme.radius.lg,
              borderWidth: 1,
              borderColor: theme.colors.border,
              backgroundColor: theme.colors.surface,
              alignItems: "center",
              justifyContent: "center",
              transform: [{ scale: pressed ? 0.95 : 1 }],
            })}
          >
            <Icon name="grid-outline" size={22} />
          </Pressable>
        </View>
      </View>

      {limited ? (
        <View style={{ paddingHorizontal: 20, marginTop: theme.spacing.xl }}>
          <Notice>
            Your posts, followers and saved posts will show here after the next
            Frenz website update.
          </Notice>
        </View>
      ) : (
        <>
          <View
            accessibilityRole="tablist"
            style={{
              flexDirection: "row",
              justifyContent: "space-around",
              marginTop: theme.spacing.xl,
              borderBottomWidth: 1,
              borderBottomColor: theme.colors.border,
            }}
          >
            {TABS.map((t) => {
              const on = t === tab;
              return (
                <Pressable
                  key={t}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: on }}
                  onPress={() => setTab(t)}
                  style={{
                    paddingVertical: 12,
                    paddingHorizontal: 18,
                    borderBottomWidth: 2.5,
                    borderBottomColor: on
                      ? theme.colors.accentInk
                      : theme.colors.transparent,
                    marginBottom: -1,
                  }}
                >
                  <AppText
                    variant="bodyStrong"
                    tone={on ? "primary" : "secondary"}
                  >
                    {t}
                  </AppText>
                </Pressable>
              );
            })}
          </View>

          {tiles.length ? (
            <View style={{ marginTop: 2 }}>
              <Grid tiles={tiles} />
            </View>
          ) : (
            <EmptyState
              icon={
                tab === "Posts"
                  ? "grid-outline"
                  : tab === "Reels"
                    ? "film-outline"
                    : "bookmark-outline"
              }
              title={
                tab === "Posts"
                  ? "No posts yet"
                  : tab === "Reels"
                    ? "No reels yet"
                    : "Nothing saved yet"
              }
              body={
                tab === "Saved"
                  ? "Tap the bookmark on any post to keep it here, just for you."
                  : "What you post on Frenz shows up here."
              }
              tag={null}
            />
          )}
        </>
      )}
    </View>
  );
}

export default function ProfileScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const { state, reload } = useOwnProfile(
    auth.session?.user.id ?? null,
    signedIn,
  );

  if (signedIn && state.status === "ready") {
    return (
      <Screen
        edges={[]}
        fullBleed
        contentStyle={{ paddingHorizontal: 0, gap: 0 }}
      >
        <SignedIn
          p={state.profile}
          limited={state.limited ?? false}
          onSettings={() => router.push("/settings")}
          onTools={() => router.push("/tools")}
          onEdit={() => router.push("/edit-profile")}
          onSearch={() => router.push("/explore")}
        />
      </Screen>
    );
  }

  return (
    <Screen
      edges={[]}
      fullBleed
      contentStyle={{ paddingHorizontal: 0, gap: 0 }}
    >
      <Cover bannerUrl={null}>
        <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
          <GlassButton
            icon="settings-outline"
            accessibilityLabel="Settings"
            onPress={() => router.push("/settings")}
          />
        </View>
      </Cover>
      <View
        style={{ paddingHorizontal: 20, marginTop: -44, gap: theme.spacing.lg }}
      >
        <Avatar size={96} label="No profile photo" />

        {auth.status === "unconfigured" ? (
          <Notice tone="error">{`Sign-in isn't set up in this build yet. Missing: ${missingEnv().join(", ")}.`}</Notice>
        ) : null}

        {auth.status === "loading" || (signedIn && state.status !== "error") ? (
          <View
            accessibilityLabel="Loading your profile"
            style={{ paddingVertical: theme.spacing.xl }}
          >
            <ActivityIndicator color={theme.colors.textSecondary} />
          </View>
        ) : null}

        {signedIn && state.status === "error" ? (
          <View style={{ gap: theme.spacing.md }}>
            <Notice tone="error">{state.message}</Notice>
            {state.code === "unauthorized" ? (
              <Button
                label="Sign in again"
                onPress={() =>
                  void auth.signOut().then(() => router.push("/sign-in"))
                }
              />
            ) : (
              <Button
                label="Try again"
                variant="outline"
                icon="refresh"
                onPress={reload}
              />
            )}
          </View>
        ) : null}

        {auth.status === "signed-out" ? (
          <View style={{ gap: theme.spacing.lg }}>
            <View style={{ gap: theme.spacing.xs }}>
              <AppText variant="display">Join Frenz</AppText>
              <AppText variant="body" tone="secondary">
                Sign in with your FrenzSave account to see your profile, friends
                and saved moments.
              </AppText>
            </View>
            <Button
              label="Sign in"
              icon="log-in-outline"
              onPress={() => router.push("/sign-in")}
            />
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Button
                label="Wallpapers"
                icon="images-outline"
                variant="outline"
                flex
                onPress={() => router.push("/wallpapers")}
              />
              <Button
                label="Tools"
                icon="grid-outline"
                variant="outline"
                flex
                onPress={() => router.push("/tools")}
              />
            </View>
          </View>
        ) : null}
      </View>
    </Screen>
  );
}
