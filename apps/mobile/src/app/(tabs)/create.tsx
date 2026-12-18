/**
 * Create — the website's "+" sheet (features/create/create-action-sheet.tsx) as a page: Save Video (the app's Scan &
 * Rewatch), Create Post, Create Reel, Story, and Go Live, which the website also marks as coming soon.
 */
import { useRouter, type Href } from "expo-router";
import { Alert, Pressable, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { AppText, Badge, IconChip, Screen, ScreenHeader, type IconName } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

const ITEMS: { id: string; icon: IconName; label: string; hint: string; href?: Href; needsSignIn?: boolean; soon?: boolean }[] = [
  { id: "download", icon: "download-outline", label: "Save Video", hint: "Save from a social platform link", href: "/scan-rewatch" },
  { id: "post", icon: "create-outline", label: "Create Post", hint: "Share a post with your friends", href: "/create/post", needsSignIn: true },
  { id: "reel", icon: "film-outline", label: "Create Reel", hint: "Record or upload a short video", href: "/create/reel", needsSignIn: true },
  { id: "story", icon: "aperture-outline", label: "Story", hint: "Share a moment that disappears", href: "/create/story", needsSignIn: true },
  { id: "live", icon: "radio-outline", label: "Go Live", hint: "Go live and connect in real-time", soon: true },
];

export default function CreateScreen() {
  const { theme } = useTheme();
  const router = useRouter();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";

  return (
    <Screen band>
      <ScreenHeader title="Create" subtitle="What do you want to share today?" />
      <View style={{ gap: theme.spacing.md }}>
        {ITEMS.map((it) => (
          <Pressable
            key={it.id}
            accessibilityRole="button"
            accessibilityLabel={it.soon ? `${it.label}, coming soon` : it.label}
            onPress={() => {
              if (it.soon) return Alert.alert(it.label, "Go Live is coming soon.");
              if (it.needsSignIn && !signedIn) return router.push("/sign-in");
              if (it.href) router.push(it.href);
            }}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: theme.spacing.md,
              padding: theme.spacing.lg,
              borderRadius: theme.radius.lg,
              backgroundColor: theme.colors.surface,
              borderWidth: 1,
              borderColor: theme.colors.border,
              opacity: pressed ? 0.7 : 1,
            })}
          >
            <IconChip name={it.icon} size={46} />
            <View style={{ flex: 1, gap: 2 }}>
              <AppText variant="heading">{it.label}</AppText>
              <AppText variant="caption" tone="secondary">
                {it.hint}
              </AppText>
            </View>
            {it.soon ? <Badge label="Soon" tone="neutral" /> : null}
          </Pressable>
        ))}
      </View>
    </Screen>
  );
}
