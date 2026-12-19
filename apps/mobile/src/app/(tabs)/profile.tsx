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
 * Scan & Rewatch and the rest live behind the smaller Arcade button (renamed from Tools 2026-12-18).
 */
import { profileShareUrl, type OwnProfile } from "@frenzsave/sdk";
import { LinearGradient } from "expo-linear-gradient";
import { useFocusEffect, useRouter } from "expo-router";
import { createContext, useCallback, useContext, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Animated,
  Image,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/auth/AuthProvider";
import { FloatingTopBar } from "@/components/FloatingTopBar";
import { GlassButton, GlassSurface } from "@/components/Glass";
import { PostGrid } from "@/components/PostGrid";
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
import { HubTiles } from "@/features/hub/HubTiles";
import { PlanSeals } from "@/features/plan/PlanSeals";
import { ReputationPill } from "@/features/profile/ReputationPill";
import { coverStretch } from "@/features/me/cover-stretch";
import { PhotoViewer } from "@/features/me/PhotoViewer";
import { openPhotoMenu } from "@/features/me/profile-photo";
import { WalletCard } from "@/features/wallet/WalletCard";
import { useOwnProfile } from "@/features/me/use-profile";
import { choose } from "@/lib/choose";
import { OwnerExclusive } from "@/features/exclusive/OwnerExclusive";
import { env, missingEnv } from "@/lib/env";
import { compactCount } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";
import { openExternal } from "@/features/links/leave";

const TABS = ["Posts", "Reels", "Saved"] as const;
/** Exclusive joins the tabs when the server sends your Exclusive settings (setup before you're live, then your studio). */
type Tab = (typeof TABS)[number] | "Exclusive";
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
/** The page's scroll, for the cover to stretch with a pull-down (features/me/cover-stretch.ts). */
const PageScroll = createContext<Animated.Value | null>(null);

function Cover({
  bannerUrl,
  children,
  onEditCover,
  onPressCover,
  busy,
}: {
  bannerUrl: string | null;
  children?: React.ReactNode;
  /** Shows the "Add cover" button on your own profile while there is no cover picture yet. */
  onEditCover?: () => void;
  /** Tapping the cover picture (owner 2026-12-18: View and Edit, instead of an always-there Edit cover button). */
  onPressCover?: () => void;
  busy?: boolean;
}) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const scrollY = useContext(PageScroll);
  const height = 176 + insets.top;
  return (
    <View style={{ height }}>
      {/* iOS lets the page be pulled down past its top: with no cover picture, show the cover's tint there too.
          The tint belongs to the cover only (owner 2026-12-18) — with a picture, the page's own ground shows. */}
      {Platform.OS === "ios" && !bannerUrl ? (
        <LinearGradient
          colors={theme.colors.bandTint}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          pointerEvents="none"
          style={{
            position: "absolute",
            top: -1200,
            left: 0,
            right: 0,
            height: 1200,
          }}
        />
      ) : null}
      <Animated.View style={{ height, overflow: "hidden", transform: scrollY ? coverStretch(scrollY, height) : [] }}>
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
            {onPressCover ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cover picture"
                accessibilityHint="Shows View and Edit"
                onPress={onPressCover}
                style={StyleSheet.absoluteFill}
              />
            ) : null}
            {busy ? (
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
                <ActivityIndicator color={theme.colors.text} />
              </View>
            ) : null}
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
      </Animated.View>
      {onEditCover && !bannerUrl ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add a cover"
          onPress={onEditCover}
          disabled={busy}
          hitSlop={8}
          style={({ pressed }) => ({
            position: "absolute",
            right: theme.spacing.lg,
            bottom: 52,
            transform: [{ scale: pressed ? 0.96 : 1 }],
          })}
        >
          <GlassSurface
            interactive
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 6,
              paddingHorizontal: 14,
              height: 36,
              borderRadius: theme.radius.pill,
            }}
          >
            {busy ? (
              <ActivityIndicator size="small" color={theme.colors.text} />
            ) : (
              <Icon name="image-outline" size={16} />
            )}
            <AppText variant="caption" style={{ fontWeight: "600" }}>
              Add cover
            </AppText>
          </GlassSurface>
        </Pressable>
      ) : null}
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

function SignedIn({
  p,
  limited,
  onArcade,
  onExclusive,
  onEdit,
  onOpen,
  onChanged,
}: {
  p: OwnProfile;
  limited: boolean;
  onArcade(): void;
  /** Exclusive: specially made content from creators (app/exclusive.tsx) */
  onExclusive(): void;
  onEdit(): void;
  onOpen(id: string): void;
  /** A picture changed here: reload the profile. */
  onChanged(): void;
}) {
  const { theme } = useTheme();
  const [tab, setTab] = useState<Tab>("Posts");
  const [coverBusy, setCoverBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [viewing, setViewing] = useState<"avatar" | "banner" | null>(null);
  const editCover = () =>
    openPhotoMenu("banner", !!p.bannerUrl, {
      onBusy: setCoverBusy,
      onDone: onChanged,
      onError: (m) => Alert.alert("Cover", m),
    });
  const editPhoto = () =>
    openPhotoMenu("avatar", !!p.avatarUrl, {
      onBusy: setPhotoBusy,
      onDone: onChanged,
      onError: (m) => Alert.alert("Profile photo", m),
    });
  // Tapping a picture offers View and Edit; Edit then asks how to change it (library, camera or remove).
  // The second sheet waits for the first to finish closing: iOS drops a sheet opened while another is leaving.
  const pictureMenu = (kind: "avatar" | "banner") =>
    choose(kind === "avatar" ? "Profile photo" : "Cover", [
      { label: kind === "avatar" ? "View photo" : "View cover", run: () => setViewing(kind) },
      { label: kind === "avatar" ? "Edit photo" : "Edit cover", run: () => setTimeout(kind === "avatar" ? editPhoto : editCover, 350) },
    ]);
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
      {/* The cover's buttons float over the page (ProfileScreen's FloatingTopBar). */}
      <Cover
        bannerUrl={p.bannerUrl}
        onEditCover={limited ? undefined : editCover}
        onPressCover={limited ? () => setViewing("banner") : () => pictureMenu("banner")}
        busy={coverBusy}
      />
      <PhotoViewer
        uri={viewing === "avatar" ? p.avatarUrl : viewing === "banner" ? p.bannerUrl : null}
        round={viewing === "avatar"}
        label={viewing === "avatar" ? `${p.displayName}'s photo` : `${p.displayName}'s cover`}
        onClose={() => setViewing(null)}
      />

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
            accessibilityLabel="Profile photo"
            accessibilityHint={p.avatarUrl ? "Shows View and Edit" : "Add a profile photo"}
            disabled={photoBusy}
            onPress={() => (p.avatarUrl ? (limited ? setViewing("avatar") : pictureMenu("avatar")) : limited ? undefined : editPhoto())}
          >
            <Avatar
              uri={p.avatarUrl}
              size={96}
              label={`${p.displayName}'s photo`}
            />
            {photoBusy ? (
              <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
                <ActivityIndicator color={theme.colors.text} />
              </View>
            ) : null}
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
            {/* The plan seals (a crowned hexagon for Pro, a gold diamond for Business, a sparkle for Frenz AI), not a word. */}
            <PlanSeals plan={p.plan} aiPlan={p.aiPlan} size={20} />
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
            {p.reputation ? <ReputationPill reputation={p.reputation} own /> : null}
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
                onPress={() => void openExternal(p.website!, { system: true })}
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
                message: profileShareUrl(env.apiBaseUrl, p.handle),
              }).catch(() => undefined)
            }
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Arcade"
            onPress={onArcade}
            style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.95 : 1 }] })}
          >
            <GlassSurface interactive style={{ width: 54, height: 54, borderRadius: theme.radius.lg, alignItems: "center", justifyContent: "center" }}>
              <Icon name="grid-outline" size={22} />
            </GlassSurface>
          </Pressable>
        </View>
        <WalletCard />
        <Pressable accessibilityRole="button" accessibilityLabel="Exclusive" onPress={onExclusive} style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.98 : 1 }] })}>
          <GlassSurface interactive style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, padding: theme.spacing.lg, borderRadius: theme.radius.lg }}>
            <Icon name="lock-closed-outline" size={22} />
            <View style={{ flex: 1 }}>
              <AppText variant="bodyStrong">Exclusive</AppText>
              <AppText variant="caption" tone="secondary" numberOfLines={1}>
                Personal content, AI movies, series and more
              </AppText>
            </View>
            <Icon name="chevron-forward" size={18} color={theme.colors.textSecondary} />
          </GlassSurface>
        </Pressable>
      </View>

      {/* Your profile hub (owner 2026-12-19): reputation and its ranks, achievements, health, time capsules and more */}
      {limited ? null : (
        <View style={{ marginTop: theme.spacing.xl }}>
          <HubTiles reputation={p.reputation} />
        </View>
      )}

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
            {(p.exclusive?.owner ? [...TABS, "Exclusive" as const] : TABS).map((t) => {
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

          {tab === "Exclusive" && p.exclusive?.owner ? (
            <View style={{ marginTop: theme.spacing.md }}>
              <OwnerExclusive userId={p.id} handle={p.handle} owner={p.exclusive.owner} />
            </View>
          ) : tiles.length ? (
            <View style={{ marginTop: 2 }}>
              <PostGrid tiles={tiles} onOpen={onOpen} />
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
  const [scrollY] = useState(() => new Animated.Value(0));
  const router = useRouter();
  const { theme } = useTheme();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const { state, reload } = useOwnProfile(
    auth.session?.user.id ?? null,
    signedIn,
  );
  // Coming back from Edit profile (or anywhere): show what changed. The first focus is the first load.
  const seen = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (seen.current) reload();
      seen.current = true;
      // reload is a fresh function each render; the effect only needs to run on focus
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  // Like the website: Search on the left; Add friends and ⋯ (settings) on the right. They float on scroll.
  const bar = (
    <FloatingTopBar
      left={
        <GlassButton
          icon="search"
          accessibilityLabel="Search"
          onPress={() =>
            router.push("/search")
          }
        />
      }
      right={
        <>
          <GlassButton
            icon="person-add-outline"
            accessibilityLabel="Add friends"
            onPress={() => router.push("/friends")}
          />
          <GlassButton
            icon="ellipsis-horizontal"
            accessibilityLabel="Settings and more"
            onPress={() => router.push("/settings")}
          />
        </>
      }
    />
  );

  if (signedIn && state.status === "ready") {
    return (
      <PageScroll.Provider value={scrollY}>
        <View style={{ flex: 1 }}>
        <Screen
          edges={[]}
          fullBleed
          scrollY={scrollY}
          contentStyle={{ paddingHorizontal: 0, gap: 0 }}
        >
          <SignedIn
            p={state.profile}
            limited={state.limited ?? false}
            onArcade={() => router.push("/arcade")}
            onExclusive={() => router.push("/exclusive")}
            onEdit={() => router.push("/edit-profile")}
            onOpen={(id) => router.push(`/post/${id}`)}
            onChanged={reload}
          />
        </Screen>
        {bar}
        </View>
      </PageScroll.Provider>
    );
  }

  return (
    <PageScroll.Provider value={scrollY}>
    <View style={{ flex: 1 }}>
      <Screen
        edges={[]}
        fullBleed
        scrollY={scrollY}
        contentStyle={{ paddingHorizontal: 0, gap: 0 }}
      >
        <Cover bannerUrl={null} />
        <View
          style={{
            paddingHorizontal: 20,
            marginTop: -44,
            gap: theme.spacing.lg,
          }}
        >
          <Avatar size={96} label="No profile photo" />

          {auth.status === "unconfigured" ? (
            <Notice tone="error">{`Sign-in isn't set up in this build yet. Missing: ${missingEnv().join(", ")}.`}</Notice>
          ) : null}

          {auth.status === "loading" ||
          (signedIn && state.status !== "error") ? (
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
                  Sign in with your FrenzSave account to see your profile,
                  friends and saved moments.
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
                  label="Arcade"
                  icon="grid-outline"
                  variant="outline"
                  flex
                  onPress={() => router.push("/arcade")}
                />
              </View>
            </View>
          ) : null}
        </View>
      </Screen>
      {bar}
    </View>
    </PageScroll.Provider>
  );
}
