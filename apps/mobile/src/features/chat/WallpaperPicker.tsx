/**
 * A chat's wallpaper, as on the website (thread-options-sheet.tsx): two pictures chosen by who sees them — "Both of
 * you" (the chat's shared wallpaper) or "Only you" (yours, shown instead of the shared one). Pick a photo; it is
 * uploaded to Frenz storage, then saved. Remove clears the one in the chosen scope.
 */
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Image, Pressable, View } from "react-native";

import { AppText, Icon } from "@/components/ui";
import { pickMedia, uploadFile } from "@/features/create/upload";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

import { attachProblem } from "./attach-rules";

export type WallpaperScope = "both" | "mine";
export const SCOPE_LABEL: Record<WallpaperScope, string> = { both: "Both of you", mine: "Only you" };
export const SCOPE_HINT: Record<WallpaperScope, string> = {
  both: "Everyone in this chat sees this picture behind the messages.",
  mine: "Only you see this picture. It shows instead of the shared one.",
};

export function WallpaperPicker({ conversationId, shared, mine, onChange }: { conversationId: string; shared: string | null; mine: string | null; onChange(next: { shared: string | null; mine: string | null }): void }) {
  const { theme } = useTheme();
  const [scope, setScope] = useState<WallpaperScope>(mine ? "mine" : "both");
  const [busy, setBusy] = useState(false);
  const current = scope === "both" ? shared : mine;

  const save = async (url: string | null) => {
    if (scope === "both") await getApi().saveChatSettings(conversationId, { wallpaperUrl: url });
    else await getApi().saveChatAppearance(conversationId, { wallpaperUrl: url });
    onChange(scope === "both" ? { shared: url, mine } : { shared, mine: url });
  };

  const pick = async () => {
    try {
      const picked = await pickMedia({ source: "library", filter: "image", max: 1 });
      const f = picked?.[0];
      if (!f) return;
      const problem = attachProblem(f.mime, f.sizeBytes);
      if (problem) return Alert.alert("Can't use this picture", problem);
      setBusy(true);
      const url = await uploadFile(f.uri, f.mime, "image", undefined, f.sizeBytes);
      await save(url);
    } catch (e) {
      Alert.alert("Wallpaper not saved", e instanceof Error && e.message ? e.message : "Try again.");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await save(null);
    } catch {
      Alert.alert("Not removed", "Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.md }}>
      <AppText variant="caption" tone="secondary">
        Wallpaper
      </AppText>
      <View accessibilityRole="radiogroup" style={{ flexDirection: "row", gap: 2, marginVertical: theme.spacing.sm, padding: 3, borderRadius: 12, backgroundColor: theme.colors.fill }}>
        {(["both", "mine"] as const).map((sc) => (
          <Pressable
            key={sc}
            accessibilityRole="radio"
            accessibilityState={{ checked: scope === sc }}
            onPress={() => setScope(sc)}
            style={{ flex: 1, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: scope === sc ? theme.colors.background : theme.colors.transparent }}
          >
            <AppText variant="bodyStrong" style={{ fontSize: 14 }}>
              {SCOPE_LABEL[sc]}
            </AppText>
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={current ? "Change wallpaper" : "Choose a wallpaper"} disabled={busy} onPress={() => void pick()} style={{ width: 64, height: 88, borderRadius: 16, borderWidth: 1, borderStyle: "dashed", borderColor: theme.colors.border, backgroundColor: theme.colors.fill, alignItems: "center", justifyContent: "center", opacity: busy ? 0.5 : 1 }}>
          {busy ? <ActivityIndicator color={theme.colors.accentInk} /> : <Icon name="add" size={22} color={theme.colors.accentInk} />}
        </Pressable>
        {current ? (
          <View style={{ width: 64, height: 88, borderRadius: 16, overflow: "hidden", borderWidth: 2, borderColor: theme.colors.accentInk }}>
            <Image source={{ uri: current }} style={{ width: "100%", height: "100%" }} resizeMode="cover" accessibilityLabel="Current wallpaper" />
          </View>
        ) : null}
        <View style={{ flex: 1 }}>
          <AppText variant="caption" tone="secondary">
            {SCOPE_HINT[scope]}
            {scope === "both" && mine ? " Your own picture is showing instead." : ""}
          </AppText>
          {current ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Remove wallpaper" disabled={busy} onPress={() => void remove()} hitSlop={8} style={{ marginTop: 4 }}>
              <AppText variant="bodyStrong" tone="danger" style={{ fontSize: 14 }}>
                Remove
              </AppText>
            </Pressable>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/** Your own wallpaper for a chat, read once (fails open to none). */
export function useMyWallpaper(conversationId: string): [string | null, (url: string | null) => void] {
  const [mine, setMine] = useState<{ id: string; url: string | null } | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    getApi()
      .chatAppearance(conversationId, ctl.signal)
      .then(
        (a) => setMine({ id: conversationId, url: a.wallpaperUrl }),
        () => undefined,
      );
    return () => ctl.abort();
  }, [conversationId]);
  return [mine?.id === conversationId ? mine.url : null, (url) => setMine({ id: conversationId, url })];
}
