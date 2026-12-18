/**
 * The rich parts of a chat bubble, as on the website's chat room: photos and videos (tap for full screen, swipe
 * between them), a voice note that plays with its bars filling in, a file card, a shared place and a friend's card.
 */
import { useAudioPlayer, useAudioPlayerStatus } from "expo-audio";
import { useRouter } from "expo-router";
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useState } from "react";
import { FlatList, Image, Modal, Platform, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { GlassButton } from "@/components/Glass";
import { AppText, Avatar, Icon } from "@/components/ui";
import { openExternal, openInMaps } from "@/features/links/leave";
import { useTheme } from "@/theme/ThemeProvider";

import { clock, formatBytes } from "./attach-rules";
import { mapsLink, voiceBars, type MediaTile } from "./chat-state";

/** Photos and videos in a message: one large, or a grid of up to four (+N on the last). */
export function MediaGrid({ items }: { items: MediaTile[] }) {
  const { theme } = useTheme();
  const [open, setOpen] = useState<number | null>(null);
  const shown = items.slice(0, 4);
  const one = items.length === 1;
  const first = items[0]!;
  // a single photo keeps its shape (between tall and wide limits)
  const ratio = one && first.width && first.height ? Math.min(1.6, Math.max(0.62, first.width / first.height)) : 1;
  return (
    <>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4, width: one ? 230 : 224 }}>
        {shown.map((t, i) => (
          <Pressable
            key={`${i}:${t.url}`}
            accessibilityRole="imagebutton"
            accessibilityLabel={`${t.kind === "video" ? "Video" : "Photo"} ${i + 1} of ${items.length}. Opens full screen.`}
            onPress={() => setOpen(i)}
            style={{ width: one ? 230 : 110, height: one ? 230 / ratio : 110, borderRadius: 14, overflow: "hidden", backgroundColor: theme.colors.fill }}
          >
            {t.kind === "image" || t.thumb ? <Image source={{ uri: t.kind === "image" ? t.url : t.thumb! }} style={{ width: "100%", height: "100%" }} resizeMode="cover" /> : null}
            {t.kind === "video" ? (
              <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center", backgroundColor: t.thumb ? undefined : theme.colors.mediaInk }]}>
                <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: theme.colors.mediaScrim, alignItems: "center", justifyContent: "center" }}>
                  <Icon name="play" size={22} color={theme.colors.onMedia} />
                </View>
                {t.durationMs ? (
                  <AppText variant="caption" style={{ position: "absolute", right: 8, bottom: 6, color: theme.colors.onMedia, fontWeight: "700" }}>
                    {clock(t.durationMs)}
                  </AppText>
                ) : null}
              </View>
            ) : null}
            {i === 3 && items.length > 4 ? (
              <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.colors.mediaScrim, alignItems: "center", justifyContent: "center" }]}>
                <AppText variant="title" style={{ color: theme.colors.onMedia }}>
                  +{items.length - 4}
                </AppText>
              </View>
            ) : null}
          </Pressable>
        ))}
      </View>
      <MediaViewer items={items} start={open} onClose={() => setOpen(null)} />
    </>
  );
}

/** Full screen: swipe between the message's photos and videos; the video in view plays. */
export function MediaViewer({ items, start, onClose }: { items: MediaTile[]; start: number | null; onClose(): void }) {
  const { theme } = useTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(start ?? 0);
  const [opened, setOpened] = useState(start);
  if (start !== opened) {
    setOpened(start);
    if (start !== null) setIndex(start);
  }
  return (
    <Modal visible={start !== null} animationType="fade" onRequestClose={onClose} supportedOrientations={["portrait", "landscape"]} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: theme.colors.mediaInk }}>
        {start !== null ? (
          <FlatList
            data={items}
            horizontal
            pagingEnabled
            initialScrollIndex={start}
            getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
            showsHorizontalScrollIndicator={false}
            keyExtractor={(t, i) => `${i}:${t.url}`}
            onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width)))}
            renderItem={({ item, index: i }) => (
              <View style={{ width, height, alignItems: "center", justifyContent: "center" }}>
                {item.kind === "image" ? (
                  <Image source={{ uri: item.url }} style={{ width, height }} resizeMode="contain" accessibilityLabel={`Photo ${i + 1} of ${items.length}`} />
                ) : (
                  <ViewerVideo url={item.url} active={i === index} width={width} height={height} />
                )}
              </View>
            )}
          />
        ) : null}
        <View style={{ position: "absolute", top: insets.top + 8, left: 12, right: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <GlassButton icon="close" dark accessibilityLabel="Close" onPress={onClose} />
          {items.length > 1 ? (
            <AppText variant="bodyStrong" style={{ color: theme.colors.onMedia }}>
              {index + 1} / {items.length}
            </AppText>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

function ViewerVideo({ url, active, width, height }: { url: string; active: boolean; width: number; height: number }) {
  const player = useVideoPlayer(url, (p) => {
    p.loop = false;
  });
  useEffect(() => {
    if (active) player.play();
    else player.pause();
  }, [player, active]);
  return <VideoView player={player} style={{ width, height }} contentFit="contain" nativeControls allowsPictureInPicture={false} />;
}

const BARS = 32;

/** A voice note: play/pause, its bars filling in as it plays, and the time. */
export function VoiceBubble({ url, durationMs, waveform, mine }: { url: string; durationMs: number | null; waveform: number[] | null; mine: boolean }) {
  const { theme } = useTheme();
  const player = useAudioPlayer(url, { updateInterval: 100 });
  const status = useAudioPlayerStatus(player);
  const total = status.duration > 0 ? status.duration * 1000 : (durationMs ?? 0);
  const at = status.currentTime * 1000;
  const done = total > 0 ? Math.min(1, at / total) : 0;
  useEffect(() => {
    if (status.didJustFinish) {
      player.pause();
      void player.seekTo(0);
    }
  }, [status.didJustFinish, player]);
  const ink = mine ? theme.colors.onGradient : theme.colors.accentInk;
  const rest = mine ? theme.colors.onGradientMuted : theme.colors.border;
  const bars = voiceBars(waveform, BARS);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10, minWidth: 210 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={status.playing ? "Pause voice message" : "Play voice message"}
        onPress={() => (status.playing ? player.pause() : player.play())}
        hitSlop={8}
        style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: mine ? theme.colors.onGradientSoft : theme.colors.accentSoft, alignItems: "center", justifyContent: "center" }}
      >
        <Icon name={status.playing ? "pause" : "play"} size={20} color={ink} />
      </Pressable>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 2, height: 28 }}>
          {bars.map((v, i) => (
            <View key={i} style={{ flex: 1, borderRadius: 2, height: Math.max(3, (v / 100) * 26), backgroundColor: i / BARS < done ? ink : rest }} />
          ))}
        </View>
        <AppText variant="caption" style={{ color: mine ? theme.colors.onGradientMuted : theme.colors.textSecondary, fontVariant: ["tabular-nums"] }}>
          {clock(status.playing || at > 0 ? at : total)}
        </AppText>
      </View>
    </View>
  );
}

/** A file: its type, name and size; tap to open it. */
export function FileCard({ url, name, sizeBytes, mime, mine }: { url: string; name: string; sizeBytes: number | null; mime: string | null; mine: boolean }) {
  const { theme } = useTheme();
  const ext = (name.split(".").pop() ?? "").toUpperCase().slice(0, 4);
  const color = mine ? theme.colors.onGradient : theme.colors.text;
  const muted = mine ? theme.colors.onGradientMuted : theme.colors.textSecondary;
  const icon = mime?.includes("pdf") ? "document-text" : mime?.includes("zip") || mime?.includes("rar") ? "archive" : mime?.startsWith("audio/") ? "musical-notes" : "document";
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${name}${sizeBytes ? `, ${formatBytes(sizeBytes)}` : ""}. Opens the file.`} onPress={() => void openExternal(url, { why: "to open this file" })} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, minWidth: 210, opacity: pressed ? 0.7 : 1 })}>
      <View style={{ width: 42, height: 48, borderRadius: 10, backgroundColor: mine ? theme.colors.onGradientSoft : theme.colors.accentSoft, alignItems: "center", justifyContent: "center" }}>
        <Icon name={icon} size={20} color={mine ? theme.colors.onGradient : theme.colors.accentInk} />
        {ext ? (
          <AppText variant="caption" style={{ fontSize: 9, lineHeight: 11, color: mine ? theme.colors.onGradient : theme.colors.accentInk, fontWeight: "800" }}>
            {ext}
          </AppText>
        ) : null}
      </View>
      <View style={{ flex: 1 }}>
        <AppText variant="bodyStrong" numberOfLines={2} style={{ color }}>
          {name}
        </AppText>
        <AppText variant="caption" style={{ color: muted }}>
          {sizeBytes ? `${formatBytes(sizeBytes)} · Tap to open` : "Tap to open"}
        </AppText>
      </View>
    </Pressable>
  );
}

/** A shared place: its name and a button to open it in the phone's maps app. */
export function LocationCard({ lat, lng, label, mine }: { lat: number; lng: number; label: string | null; mine: boolean }) {
  const { theme } = useTheme();
  const color = mine ? theme.colors.onGradient : theme.colors.text;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Location: ${label ?? `${lat}, ${lng}`}. Opens in Maps.`} onPress={() => void openInMaps(mapsLink(lat, lng, label, Platform.OS === "ios"))} style={({ pressed }) => ({ gap: 8, minWidth: 210, opacity: pressed ? 0.7 : 1 })}>
      <View style={{ height: 96, borderRadius: 14, backgroundColor: mine ? theme.colors.onGradientSoft : theme.colors.accentSoft, alignItems: "center", justifyContent: "center" }}>
        <Icon name="location" size={36} color={mine ? theme.colors.onGradient : theme.colors.accentInk} />
      </View>
      <View>
        <AppText variant="bodyStrong" numberOfLines={2} style={{ color }}>
          {label ?? "Shared location"}
        </AppText>
        <AppText variant="caption" style={{ color: mine ? theme.colors.onGradientMuted : theme.colors.textSecondary }}>
          Open in Maps
        </AppText>
      </View>
    </Pressable>
  );
}

/** A friend someone shared: their picture, name and handle; tap for their profile. */
export function ContactCard({ displayName, handle, avatarUrl, mine }: { displayName: string; handle: string; avatarUrl: string | null; mine: boolean }) {
  const { theme } = useTheme();
  const router = useRouter();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`Contact: ${displayName}, @${handle}. Opens their profile.`} onPress={() => router.push({ pathname: "/u/[handle]", params: { handle } })} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, minWidth: 200, opacity: pressed ? 0.7 : 1 })}>
      <Avatar uri={avatarUrl} handle={handle} size={44} ring={false} label={`${displayName}'s photo`} />
      <View style={{ flex: 1 }}>
        <AppText variant="bodyStrong" numberOfLines={1} style={{ color: mine ? theme.colors.onGradient : theme.colors.text }}>
          {displayName}
        </AppText>
        <AppText variant="caption" numberOfLines={1} style={{ color: mine ? theme.colors.onGradientMuted : theme.colors.textSecondary }}>
          @{handle} · View profile
        </AppText>
      </View>
    </Pressable>
  );
}
