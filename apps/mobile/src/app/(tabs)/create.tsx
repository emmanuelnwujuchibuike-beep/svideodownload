/**
 * Create — the owner's design (Frenz Create screen redesign, 2026-12-19), light and dark:
 *  1. "Create" and three tall tiles with drawn art: Post, Reel, Story.
 *  2. Frenz AI: a deep violet panel with four modes (Text to video, Image to video, Text to audio, Lip sync), the
 *     prompt (or the files a mode needs) and its button. Text to video runs here (app/ai-video.tsx); the other
 *     three are the website's own tools (app/(marketing)/ai/*), opened in the browser until the app has them.
 *  3. Resave your content, with Paste: a link on the clipboard goes straight to Scan & Rewatch.
 * On iPhone the panel adds Image to video (app/ai-video.tsx?mode=image); its photo is picked on that screen.
 * Go Live is not shown until it exists.
 */
import * as Clipboard from "expo-clipboard";
import { useRouter, type Href } from "expo-router";
import { useState } from "react";
import { Image, Platform, Pressable, ScrollView, TextInput, View, type ImageSourcePropType } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { AppText, Icon, Screen } from "@/components/ui";
import { AiHero } from "@/features/ai/AiHero";
import { aiPanelTools, FREE_AI_TOOLS, SHARE, type PanelTool } from "@/features/create/create-menu";
import { openExternal } from "@/features/links/leave";
import { env } from "@/lib/env";
import { useTheme } from "@/theme/ThemeProvider";

/** The design's tile art, drawn once at 2× and 3× (assets/create). */
const ART: Record<string, { light: ImageSourcePropType; dark: ImageSourcePropType }> = {
  post: { light: require("../../../assets/create/post-light.png"), dark: require("../../../assets/create/post-dark.png") },
  reel: { light: require("../../../assets/create/reel-light.png"), dark: require("../../../assets/create/reel-dark.png") },
  story: { light: require("../../../assets/create/story-light.png"), dark: require("../../../assets/create/story-dark.png") },
};

export default function CreateScreen() {
  const { theme } = useTheme();
  const router = useRouter();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const go = (href: Href) => (signedIn ? router.push(href) : router.push("/sign-in"));
  const ios = Platform.OS === "ios";
  const tools = aiPanelTools(Platform.OS);
  const [mode, setMode] = useState(tools[0]!.id);
  const [prompt, setPrompt] = useState("");
  const tool = tools.find((t) => t.id === mode) ?? tools[0]!;
  const c = theme.colors;
  const scheme = theme.scheme === "dark" ? "dark" : "light";

  // an in-app tool opens its screen (the typed prompt rides along); only Android and the web open a website tool
  const open = (t: PanelTool) => {
    if (t.route) {
      const said = prompt.trim();
      return go((t.slots.length || !said ? t.route : `${t.route}?prompt=${encodeURIComponent(said)}`) as Href);
    }
    if (t.path && !ios) void openExternal(`${env.apiBaseUrl}${t.path}`, { why: `${t.label} runs on the Frenz website.` });
  };
  const make = () => open(tool);
  const paste = () => {
    void Clipboard.getStringAsync()
      .catch(() => "")
      .then((text) => {
        const link = /^https?:\/\/\S+$/i.test(text.trim()) ? text.trim() : "";
        router.push(link ? { pathname: "/scan-rewatch", params: { link } } : "/scan-rewatch");
      });
  };

  return (
    <Screen contentStyle={{ gap: 0 }}>
      <View style={{ paddingHorizontal: 4, paddingTop: theme.spacing.sm }}>
        <AppText style={{ fontFamily: theme.typography.largeTitle.fontFamily, fontSize: 34, lineHeight: 40, letterSpacing: -0.9 }}>Create</AppText>
        <AppText tone="secondary" style={{ marginTop: 2 }}>
          What do you want to share today?
        </AppText>
      </View>

      <View style={{ flexDirection: "row", gap: 10, marginTop: 18 }}>
        {SHARE.map((it) => (
          <Pressable
            key={it.id}
            accessibilityRole="button"
            accessibilityLabel={`Create ${it.label}`}
            onPress={() => go(it.href)}
            style={({ pressed }) => ({ flex: 1, height: 128, paddingTop: 14, paddingBottom: 12, alignItems: "center", justifyContent: "space-between", borderRadius: 24, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, transform: [{ scale: pressed ? 0.97 : 1 }] })}
          >
            <Image source={ART[it.id]![scheme]} style={{ width: 76, height: 72 }} accessibilityIgnoresInvertColors />
            <AppText variant="bodyStrong">{it.label}</AppText>
          </Pressable>
        ))}
      </View>

      <AiHero />

      <View accessibilityLabel="Frenz AI" style={{ marginTop: 12, padding: 10, gap: 8, borderRadius: 30, backgroundColor: c.aiPanel }}>
        {/* the tools scroll sideways when there are more than fit (the iPhone has the free tools too) */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityRole="tablist" contentContainerStyle={{ gap: 4, flexGrow: 1 }}>
          {tools.map((t) => {
            const on = t.id === mode;
            return (
              <Pressable key={t.id} accessibilityRole="tab" accessibilityLabel={t.label} accessibilityState={{ selected: on }} onPress={() => setMode(t.id)} style={{ flexGrow: 1, minWidth: tools.length > 4 ? 78 : undefined, flexBasis: tools.length > 4 ? 78 : 0, height: 76, borderRadius: 20, alignItems: "center", justifyContent: "center", gap: 5, backgroundColor: on ? c.onGradient : c.transparent }}>
                <Icon name={t.icon} size={24} color={on ? c.aiInk : c.onGradient} />
                <AppText variant="caption" style={{ color: on ? c.aiInk : c.onGradient, textAlign: "center", fontSize: 13, lineHeight: 15, fontFamily: theme.typography.bodyStrong.fontFamily }}>
                  {t.tab}
                </AppText>
              </Pressable>
            );
          })}
        </ScrollView>
        <View style={{ paddingTop: 14, paddingRight: 10, paddingBottom: 10, paddingLeft: 14, gap: 8, borderRadius: 22, backgroundColor: c.aiWell }}>
          {tool.slots.length ? (
            <>
              <AppText style={{ color: c.onGradientMuted }}>{tool.hint}</AppText>
              <View style={{ flexDirection: "row", gap: 8, height: 64 }}>
                {tool.slots.map((label) => (
                  <Pressable key={label} accessibilityRole="button" onPress={make} style={{ flex: 1, borderRadius: 16, borderWidth: 1.5, borderStyle: "dashed", borderColor: c.onGradientSoft, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6 }}>
                    <Icon name="add" size={18} color={c.onGradient} />
                    <AppText variant="bodyStrong" style={{ color: c.onGradient, fontSize: 15 }}>
                      {label}
                    </AppText>
                  </Pressable>
                ))}
              </View>
            </>
          ) : (
            <TextInput
              accessibilityLabel={tool.hint}
              placeholder={tool.hint}
              placeholderTextColor={c.onGradientMuted}
              value={prompt}
              onChangeText={setPrompt}
              multiline
              maxLength={2000}
              style={{ height: 88, padding: 0, color: c.onGradient, fontSize: 16, lineHeight: 24, fontFamily: theme.typography.bodyStrong.fontFamily, textAlignVertical: "top" }}
            />
          )}
          <View style={{ flexDirection: "row", justifyContent: "flex-end" }}>
            <Pressable accessibilityRole="button" onPress={make} style={({ pressed }) => ({ height: 44, paddingLeft: 18, paddingRight: 16, borderRadius: 22, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: c.onGradient, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
              <AppText variant="button" style={{ color: c.aiInk }}>
                {tool.cta}
              </AppText>
              <Icon name="arrow-up" size={18} color={c.aiInk} />
            </Pressable>
          </View>
        </View>
      </View>

      {!ios ? (
        // the free Frenz AI tools, built into the app (on iPhone they're in the panel itself)
        <View style={{ flexDirection: "row", gap: 8, marginTop: 10 }}>
          {FREE_AI_TOOLS.map((t) => (
            <Pressable key={t.id} accessibilityRole="button" accessibilityLabel={t.label} onPress={() => open(t)} style={({ pressed }) => ({ flex: 1, height: 44, borderRadius: 22, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, backgroundColor: c.accentSoft, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
              <Icon name={t.icon} size={16} color={c.accentInk} />
              <AppText variant="caption" numberOfLines={1} style={{ color: c.accentInk, fontFamily: theme.typography.bodyStrong.fontFamily }}>
                {t.label}
              </AppText>
            </Pressable>
          ))}
        </View>
      ) : null}

      <View style={{ marginTop: 14, height: 72, paddingLeft: 18, paddingRight: 14, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 24, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppText variant="bodyStrong" numberOfLines={1}>
            Resave your content
          </AppText>
          <AppText variant="callout" tone="secondary" numberOfLines={1} style={{ fontSize: 14 }}>
            Save your videos again from a link
          </AppText>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Paste a link" onPress={paste} style={({ pressed }) => ({ height: 44, paddingHorizontal: 14, borderRadius: 22, flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: c.accentSoft, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
          <Icon name="link" size={18} color={c.accentInk} />
          <AppText variant="bodyStrong" style={{ color: c.accentInk, fontSize: 15 }}>
            Paste
          </AppText>
        </Pressable>
      </View>
    </Screen>
  );
}
