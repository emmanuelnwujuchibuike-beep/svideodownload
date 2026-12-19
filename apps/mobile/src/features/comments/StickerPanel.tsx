/**
 * The sticker panel under the comment box (the website's sticker picker): the emoji stickers by group, your own
 * video stickers (your library, GET /api/stickers), and Make a sticker (a 3-second clip, make-sticker.ts). Tapping a
 * sticker sends it as its own comment.
 */
import type { VideoStickerClip } from "@frenzsave/sdk";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Image, Pressable, ScrollView, View } from "react-native";

import { AppText, Icon } from "@/components/ui";
import { getApi } from "@/lib/api";
import { choose } from "@/lib/choose";
import { useTheme } from "@/theme/ThemeProvider";

import { STICKER_GROUPS, STICKERS, type CommentSticker } from "./comment-stickers";
import { makeVideoSticker } from "./make-sticker";

type Tab = CommentSticker["group"] | "mine";

export function StickerPanel({ onPick, signedIn }: { onPick(id: string): void; signedIn: boolean }) {
  const { theme } = useTheme();
  // opens on your own stickers, where Make a sticker is, as the website does (sticker-picker.tsx: "library" first)
  const [tab, setTab] = useState<Tab>(signedIn ? "mine" : "reactions");
  const [mine, setMine] = useState<VideoStickerClip[] | null>(null);
  const [making, setMaking] = useState(false);

  useEffect(() => {
    if (!signedIn) return;
    const ctl = new AbortController();
    getApi()
      .myStickers(ctl.signal)
      .then((s) => !ctl.signal.aborted && setMine(s.video), () => !ctl.signal.aborted && setMine([]));
    return () => ctl.abort();
  }, [signedIn]);

  const make = () =>
    choose("Make a sticker", [
      { label: "Record a 3-second clip", run: () => void run("camera") },
      { label: "Choose from your videos", run: () => void run("library") },
    ]);
  const run = async (source: "camera" | "library") => {
    setMaking(true);
    try {
      const clip = await makeVideoSticker(source);
      if (clip) {
        setMine((m) => [clip, ...(m ?? [])]);
        setTab("mine");
      }
    } catch (e) {
      Alert.alert("Sticker not made", e instanceof Error && e.message ? e.message : "Try again.");
    } finally {
      setMaking(false);
    }
  };

  const tabs: { key: Tab; label: string }[] = [...(signedIn ? [{ key: "mine" as const, label: "Mine" }] : []), ...STICKER_GROUPS];
  return (
    <View style={{ gap: theme.spacing.sm, paddingVertical: theme.spacing.xs }}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {tabs.map((t) => (
          <Pressable
            key={t.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: tab === t.key }}
            onPress={() => setTab(t.key)}
            style={{ paddingHorizontal: 12, height: 30, borderRadius: 15, justifyContent: "center", backgroundColor: tab === t.key ? theme.colors.accent : theme.colors.fill }}
          >
            <AppText variant="label" style={{ color: tab === t.key ? theme.colors.onGradient : theme.colors.text }}>
              {t.label}
            </AppText>
          </Pressable>
        ))}
      </ScrollView>
      {tab === "mine" ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Make a sticker"
            disabled={making}
            onPress={make}
            style={({ pressed }) => ({ width: 64, height: 64, borderRadius: theme.radius.md, borderWidth: 1, borderStyle: "dashed", borderColor: theme.colors.border, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.7 : 1 })}
          >
            {making ? <ActivityIndicator color={theme.colors.accentInk} /> : <Icon name="videocam-outline" size={22} color={theme.colors.accentInk} />}
            <AppText variant="caption" tone="accent" style={{ fontSize: 10 }}>
              {making ? "Making…" : "Make"}
            </AppText>
          </Pressable>
          {mine === null ? <ActivityIndicator color={theme.colors.textSecondary} /> : null}
          {(mine ?? []).map((v) => (
            <Pressable key={v.id} accessibilityRole="button" accessibilityLabel="Send this sticker" onPress={() => onPick(v.id)} style={({ pressed }) => ({ width: 64, height: 64, borderRadius: theme.radius.md, overflow: "hidden", backgroundColor: theme.colors.fill, transform: [{ scale: pressed ? 0.92 : 1 }] })}>
              <Image source={{ uri: v.posterUrl }} style={{ width: "100%", height: "100%" }} resizeMode="cover" accessibilityIgnoresInvertColors />
            </Pressable>
          ))}
        </View>
      ) : (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
          {STICKERS.filter((s) => s.group === tab).map((s) => (
            <Pressable key={s.id} accessibilityRole="button" accessibilityLabel={`Send ${s.label} sticker`} onPress={() => onPick(s.id)} style={({ pressed }) => ({ width: 56, height: 56, alignItems: "center", justifyContent: "center", transform: [{ scale: pressed ? 1.2 : 1 }] })}>
              <AppText style={{ fontSize: 36, lineHeight: 44 }}>{s.glyph}</AppText>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}
