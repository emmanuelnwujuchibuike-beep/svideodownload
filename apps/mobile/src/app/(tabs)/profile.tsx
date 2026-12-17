import { LinearGradient } from "expo-linear-gradient";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Pressable, Share, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/auth/AuthProvider";
import { GlassButton } from "@/components/Glass";
import { AppText, Avatar, Badge, Button, Card, EmptyState, Icon, Notice, Screen } from "@/components/ui";
import { useMe } from "@/features/me/use-me";
import { env, missingEnv } from "@/lib/env";
import { useTheme } from "@/theme/ThemeProvider";

const PLAN_LABEL = { free: "Free", pro: "Pro", business: "Business" } as const;
const TABS = ["Posts", "Reels", "Saved"] as const;

/** The cover: the brand gradient with two soft discs (static, no image, no blur). */
function Cover({ children }: { children?: React.ReactNode }) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <LinearGradient
      colors={theme.colors.gradient}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ height: 170 + insets.top, paddingTop: insets.top + theme.spacing.sm, paddingHorizontal: theme.spacing.lg, overflow: "hidden" }}
    >
      <View style={{ position: "absolute", width: 260, height: 260, borderRadius: 130, right: -90, top: -40, backgroundColor: theme.colors.onGradientFaint }} />
      <View style={{ position: "absolute", width: 160, height: 160, borderRadius: 80, left: -50, bottom: -90, backgroundColor: theme.colors.onGradientFaint }} />
      {children}
    </LinearGradient>
  );
}

/** Wallpapers gets the big, clear banner; everything else sits behind the smaller Tools button (owner, 2026-12-17). */
function ToolsBlock() {
  const router = useRouter();
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.spacing.md }}>
      <Pressable accessibilityRole="button" accessibilityLabel="Wallpapers" onPress={() => router.push("/wallpapers")} style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.98 : 1 }] })}>
        <LinearGradient
          colors={theme.colors.gradientTileB}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ borderRadius: theme.radius.lg, padding: theme.spacing.lg, flexDirection: "row", alignItems: "center", gap: theme.spacing.md, overflow: "hidden" }}
        >
          <View style={{ position: "absolute", width: 150, height: 150, borderRadius: 75, right: -40, top: -60, backgroundColor: theme.colors.onGradientSoft }} />
          <View style={{ width: 48, height: 48, borderRadius: 15, backgroundColor: theme.colors.onGradientSoft, alignItems: "center", justifyContent: "center" }}>
            <Icon name="images" size={24} color={theme.colors.onGradient} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="heading" tone="onGradient" style={{ fontSize: 18, lineHeight: 23 }}>
              Wallpapers
            </AppText>
            <AppText variant="caption" tone="onGradientMuted">
              HD designs for your screen
            </AppText>
          </View>
          <Icon name="chevron-forward" size={20} color={theme.colors.onGradient} />
        </LinearGradient>
      </Pressable>
      <Button label="Tools" icon="grid-outline" variant="outline" onPress={() => router.push("/tools")} />
    </View>
  );
}

export default function ProfileScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const { state, reload } = useMe(auth.session?.user.id ?? null, signedIn);
  const [tab, setTab] = useState<(typeof TABS)[number]>("Posts");

  const coverBar = (
    <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
      <GlassButton icon="settings-outline" accessibilityLabel="Settings" onPress={() => router.push("/settings")} />
    </View>
  );

  const me = state.status === "ready" && state.me.authenticated ? state.me : null;

  return (
    <Screen edges={[]} fullBleed contentStyle={{ paddingHorizontal: 0, gap: 0 }}>
      <Cover>{coverBar}</Cover>

      <View style={{ paddingHorizontal: theme.spacing.lg, marginTop: -48, gap: theme.spacing.lg }}>
        <Avatar uri={me?.profile?.avatarUrl} size={100} label={me ? "Your profile photo" : "No profile photo"} />

        {auth.status === "unconfigured" ? (
          <Notice tone="error">{`Sign-in isn't set up in this build yet. Missing: ${missingEnv().join(", ")}.`}</Notice>
        ) : null}

        {auth.status === "loading" ? <ActivityIndicator color={theme.colors.textSecondary} style={{ alignSelf: "flex-start" }} /> : null}

        {auth.status === "signed-out" ? (
          <View style={{ gap: theme.spacing.lg }}>
            <View style={{ gap: theme.spacing.xs }}>
              <AppText variant="display">Join Frenz</AppText>
              <AppText variant="body" tone="secondary">
                Sign in with your FrenzSave account to see your profile, friends and saved moments.
              </AppText>
            </View>
            <Button label="Sign in" icon="log-in-outline" onPress={() => router.push("/sign-in")} />
            <Button label="Create an account" variant="outline" onPress={() => router.push({ pathname: "/sign-in", params: { mode: "register" } })} />
            <ToolsBlock />
          </View>
        ) : null}

        {signedIn && (state.status === "loading" || state.status === "idle") ? (
          <View accessibilityLabel="Loading your account" style={{ paddingVertical: theme.spacing.xl }}>
            <ActivityIndicator color={theme.colors.textSecondary} />
          </View>
        ) : null}

        {signedIn && state.status === "error" ? (
          <View style={{ gap: theme.spacing.md }}>
            <Notice tone="error">{state.message}</Notice>
            <Button label="Try again" variant="outline" icon="refresh" onPress={reload} />
          </View>
        ) : null}

        {signedIn && state.status === "ready" && !state.me.authenticated ? (
          <View style={{ gap: theme.spacing.md }}>
            <Notice tone="error">{"You've been signed out on this device. Sign in again to continue."}</Notice>
            <Button label="Sign in again" onPress={() => void auth.signOut().then(() => router.push("/sign-in"))} />
          </View>
        ) : null}

        {me ? (
          <View style={{ gap: theme.spacing.lg }}>
            <View style={{ gap: 4 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <AppText variant="largeTitle" numberOfLines={1} style={{ flexShrink: 1 }}>
                  {me.profile?.displayName ?? me.handle ?? "You"}
                </AppText>
                {me.profile?.isVerified ? <Icon name="checkmark-circle" size={22} color={theme.colors.brand} /> : null}
              </View>
              <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
                <AppText variant="callout" tone="secondary">
                  {me.handle ? `@${me.handle}` : "Pick a handle on frenzsave.com"}
                </AppText>
                {me.plan !== "free" ? <Badge label={PLAN_LABEL[me.plan]} /> : null}
              </View>
            </View>

            <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
              <Button label="Settings" variant="ink" flex onPress={() => router.push("/settings")} />
              {me.handle ? (
                <Button
                  label="Share profile"
                  icon="share-outline"
                  variant="outline"
                  flex
                  onPress={() => void Share.share({ message: `${env.apiBaseUrl}/u/${me.handle}` }).catch(() => undefined)}
                />
              ) : null}
            </View>

            <ToolsBlock />

            {/* Tabs like the website's profile; each is honest about what's here yet. */}
            <View style={{ flexDirection: "row", gap: theme.spacing.xl, borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
              {TABS.map((t) => {
                const on = t === tab;
                return (
                  <Pressable key={t} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => setTab(t)} style={{ paddingBottom: 10, borderBottomWidth: 2.5, borderBottomColor: on ? theme.colors.accentInk : theme.colors.transparent, marginBottom: -1 }}>
                    <AppText variant="bodyStrong" tone={on ? "primary" : "secondary"}>
                      {t}
                    </AppText>
                  </Pressable>
                );
              })}
            </View>
            <Card>
              <EmptyState
                icon={tab === "Posts" ? "grid-outline" : tab === "Reels" ? "film-outline" : "bookmark-outline"}
                title={tab === "Posts" ? "Your posts" : tab === "Reels" ? "Your reels" : "Saved posts"}
                body={tab === "Saved" ? "Posts you save will be kept here, just for you." : `Your ${tab.toLowerCase()} from frenzsave.com will show here.`}
              />
            </Card>
          </View>
        ) : null}
      </View>
    </Screen>
  );
}
