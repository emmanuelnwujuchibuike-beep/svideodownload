import { useRouter } from "expo-router";
import { ActivityIndicator, Image, Pressable, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { AppText, Button, Icon, ListRow, Notice, PlaceholderState, Screen, ScreenHeader } from "@/components/ui";
import { useMe } from "@/features/me/use-me";
import { missingEnv } from "@/lib/env";
import { useTheme } from "@/theme/ThemeProvider";

const PLAN_LABEL = { free: "Free", pro: "Pro", business: "Business" } as const;

export default function ProfileScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const { state, reload } = useMe(auth.session?.user.id ?? null, signedIn);

  const settingsButton = (
    <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={() => router.push("/settings")} hitSlop={12} style={{ padding: theme.spacing.xs }}>
      <Icon name="settings-outline" size={24} />
    </Pressable>
  );

  if (auth.status === "unconfigured") {
    return (
      <Screen>
        <ScreenHeader title="Profile" right={settingsButton} />
        <Notice tone="error">This build has no sign-in settings. Missing: {missingEnv().join(", ")}. See apps/mobile/.env.example.</Notice>
      </Screen>
    );
  }

  if (auth.status === "loading") {
    return (
      <Screen>
        <ScreenHeader title="Profile" right={settingsButton} />
        <ActivityIndicator style={{ marginTop: theme.spacing.xxxl }} color={theme.colors.textSecondary} />
      </Screen>
    );
  }

  if (!signedIn) {
    return (
      <Screen>
        <ScreenHeader title="Profile" right={settingsButton} />
        <PlaceholderState icon="person-circle-outline" title="Sign in to Frenz" body="Use your FrenzSave account — the same one you use on the website." tag="Signed out" />
        <Button label="Sign in" onPress={() => router.push("/sign-in")} />
      </Screen>
    );
  }

  return (
    <Screen>
      <ScreenHeader title="Profile" right={settingsButton} />

      {state.status === "loading" || state.status === "idle" ? (
        <View accessibilityLabel="Loading your account" style={{ alignItems: "center", paddingVertical: theme.spacing.xxxl }}>
          <ActivityIndicator color={theme.colors.textSecondary} />
        </View>
      ) : null}

      {state.status === "error" ? (
        <View style={{ gap: theme.spacing.md }}>
          <Notice tone="error">{state.message}</Notice>
          <Button label="Try again" variant="secondary" onPress={reload} />
        </View>
      ) : null}

      {state.status === "ready" && !state.me.authenticated ? (
        // The server didn't accept the token (expired and couldn't refresh, or revoked elsewhere).
        <View style={{ gap: theme.spacing.md }}>
          <Notice tone="error">{"Your session isn't valid anymore. Sign in again."}</Notice>
          <Button label="Sign in again" onPress={() => void auth.signOut().then(() => router.push("/sign-in"))} />
        </View>
      ) : null}

      {state.status === "ready" && state.me.authenticated ? (
        <View style={{ gap: theme.spacing.lg }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.lg }}>
            {state.me.profile?.avatarUrl ? (
              <Image
                source={{ uri: state.me.profile.avatarUrl }}
                accessibilityLabel="Your profile photo"
                style={{ width: 72, height: 72, borderRadius: theme.radius.pill, backgroundColor: theme.colors.fill }}
              />
            ) : (
              <View style={{ width: 72, height: 72, borderRadius: theme.radius.pill, backgroundColor: theme.colors.fill, alignItems: "center", justifyContent: "center" }}>
                <Icon name="person" size={34} color={theme.colors.textSecondary} />
              </View>
            )}
            <View style={{ flex: 1, gap: theme.spacing.xxs }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.xs }}>
                <AppText variant="title" numberOfLines={1} style={{ flexShrink: 1 }}>
                  {state.me.profile?.displayName ?? state.me.handle ?? "Your account"}
                </AppText>
                {state.me.profile?.isVerified ? <Icon name="checkmark-circle" size={18} color={theme.colors.brand} /> : null}
              </View>
              {state.me.handle ? (
                <AppText variant="callout" tone="secondary">
                  @{state.me.handle}
                </AppText>
              ) : (
                <AppText variant="callout" tone="secondary">
                  No handle set yet
                </AppText>
              )}
            </View>
          </View>

          <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
            <View style={{ backgroundColor: theme.colors.fill, borderRadius: theme.radius.pill, paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.xs }}>
              <AppText variant="caption">{PLAN_LABEL[state.me.plan]} plan</AppText>
            </View>
          </View>

          <View>
            <ListRow icon="settings-outline" title="Settings" detail="Appearance, account and sign-out" onPress={() => router.push("/settings")} last />
          </View>
          <AppText variant="caption" tone="secondary">
            Loaded from /api/v1/app/me with your sign-in token.
          </AppText>
        </View>
      ) : null}
    </Screen>
  );
}
