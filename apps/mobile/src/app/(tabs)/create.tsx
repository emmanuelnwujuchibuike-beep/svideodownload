/**
 * Create — three groups, in the order people reach for them:
 *  1. Share: Post, Reel and Story, side by side (the website's "+" sheet, features/create/create-action-sheet.tsx).
 *  2. Frenz AI: make videos and audio. These are the website's own AI tools (app/(marketing)/ai/*), opened in the
 *     in-app browser until the app has its own AI screens.
 *  3. Tools: Resave your content (the app's Scan & Rewatch).
 * Go Live is not shown until it exists.
 */
import { useRouter, type Href } from "expo-router";
import { Pressable, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { AppText, Card, IconChip, ListRow, Screen, ScreenHeader } from "@/components/ui";
import { AI_TOOLS, SHARE } from "@/features/create/create-menu";
import { env } from "@/lib/env";
import { useTheme } from "@/theme/ThemeProvider";
import { openExternal } from "@/features/links/leave";

export default function CreateScreen() {
  const { theme } = useTheme();
  const router = useRouter();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const go = (href: Href) => (signedIn ? router.push(href) : router.push("/sign-in"));

  return (
    <Screen>
      <ScreenHeader title="Create" subtitle="What do you want to share today?" />

      <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
        {SHARE.map((it) => (
          <Pressable
            key={it.id}
            accessibilityRole="button"
            accessibilityLabel={`Create ${it.label}`}
            onPress={() => go(it.href)}
            style={({ pressed }) => ({
              flex: 1,
              alignItems: "center",
              gap: theme.spacing.xs,
              // Compact tiles (owner 2026-12-18: smaller card backgrounds).
              paddingVertical: theme.spacing.md,
              borderRadius: theme.radius.md,
              backgroundColor: theme.colors.surface,
              borderWidth: 1,
              borderColor: theme.colors.border,
              transform: [{ scale: pressed ? 0.97 : 1 }],
            })}
          >
            <IconChip name={it.icon} size={36} />
            <AppText variant="callout" style={{ fontFamily: theme.typography.bodyStrong.fontFamily }}>
              {it.label}
            </AppText>
          </Pressable>
        ))}
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <View style={{ gap: 2 }}>
          <AppText variant="title">Frenz AI</AppText>
          <AppText variant="caption" tone="secondary">
            Make AI videos and audio
          </AppText>
        </View>
        <Card>
          {AI_TOOLS.map((t, i) => (
            <ListRow key={t.id} icon={t.icon} title={t.label} detail={t.hint} last={i === AI_TOOLS.length - 1} onPress={() => (t.id === "text-to-video" ? go("/ai-video") : void openExternal(`${env.apiBaseUrl}${t.path}`, { why: `${t.label} runs on the Frenz website.` }))} />
          ))}
        </Card>
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        <AppText variant="title">Tools</AppText>
        <Card>
          <ListRow icon="download-outline" title="Resave your content" detail="Save your videos again from a link" last onPress={() => router.push("/scan-rewatch")} />
        </Card>
      </View>
    </Screen>
  );
}
