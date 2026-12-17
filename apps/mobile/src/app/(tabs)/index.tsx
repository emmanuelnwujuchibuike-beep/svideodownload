import { useRouter } from "expo-router";
import { Pressable, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { GlassButton } from "@/components/Glass";
import { AppText, Avatar, Card, EmptyState, FeatureTile, FrenzMark, Icon, Screen, SectionHeader } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

export default function HomeScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";

  return (
    <Screen band>
      {/* Top bar: the Frenz mark and wordmark, Search and Create as glass circles. */}
      <View style={{ flexDirection: "row", alignItems: "center", paddingTop: theme.spacing.sm, gap: theme.spacing.sm }}>
        <FrenzMark size={34} />
        <AppText variant="title" style={{ flex: 1, fontSize: 23 }}>
          Frenz
        </AppText>
        <GlassButton icon="search" accessibilityLabel="Search" onPress={() => router.push("/explore")} />
        <GlassButton icon="add" accessibilityLabel="Create" onPress={() => router.push("/create")} />
      </View>

      {/* Stories: only your own for now — never made-up people. */}
      <View style={{ flexDirection: "row", gap: theme.spacing.lg }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={signedIn ? "Your story" : "Sign in to add a story"}
          onPress={() => router.push(signedIn ? "/create" : "/sign-in")}
          style={{ alignItems: "center", gap: 6, width: 72 }}
        >
          <View>
            <Avatar size={66} label="Your story" />
            <View
              style={{
                position: "absolute",
                right: 0,
                bottom: 0,
                width: 22,
                height: 22,
                borderRadius: 11,
                backgroundColor: theme.colors.accentInk,
                borderWidth: 2,
                borderColor: theme.colors.background,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon name="add" size={14} color={theme.colors.onGradient} />
            </View>
          </View>
          <AppText variant="caption">Your story</AppText>
        </Pressable>
      </View>

      <View style={{ gap: theme.spacing.md }}>
        <SectionHeader title="Tools" />
        <View style={{ flexDirection: "row", gap: theme.spacing.md }}>
          <FeatureTile title="Scan & Rewatch" subtitle="Your moments, kept close" icon="scan" colors={theme.colors.gradientTileA} badge="New" onPress={() => router.push("/scan-rewatch")} />
          <FeatureTile title="Wallpapers" subtitle="HD for your screen" icon="images" colors={theme.colors.gradientTileB} onPress={() => router.push("/wallpapers")} />
        </View>
      </View>

      <View style={{ gap: theme.spacing.md }}>
        <SectionHeader title="For you" />
        <Card>
          <EmptyState
            icon="sparkles-outline"
            title="Your feed is on its way"
            body="Posts and reels from the friends and creators you follow will land right here."
          />
        </Card>
      </View>
    </Screen>
  );
}
