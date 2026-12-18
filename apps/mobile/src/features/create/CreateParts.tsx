/** Pieces the three Create screens share: the pick buttons, a preview of a picked file, and a progress line. */
import { useVideoPlayer, VideoView } from "expo-video";
import { Image, Pressable, View } from "react-native";

import { AppText, Icon } from "@/components/ui";
import { useTheme } from "@/theme/ThemeProvider";

import type { PickedMedia } from "./upload";

export function PickButtons({ onPick, videoOnly, disabled }: { onPick(source: "library" | "camera"): void; videoOnly?: boolean; disabled?: boolean }) {
  const { theme } = useTheme();
  const btn = (source: "library" | "camera", icon: "images-outline" | "camera-outline", label: string) => (
    <Pressable
      key={source}
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => onPick(source)}
      style={({ pressed }) => ({
        flex: 1,
        minHeight: 96,
        borderRadius: theme.radius.lg,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface,
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        opacity: disabled ? 0.5 : pressed ? 0.7 : 1,
      })}
    >
      <Icon name={icon} size={26} color={theme.colors.accentInk} />
      <AppText variant="bodyStrong">{label}</AppText>
    </Pressable>
  );
  return (
    <View style={{ flexDirection: "row", gap: theme.spacing.md }}>
      {btn("library", "images-outline", "Library")}
      {btn("camera", "camera-outline", videoOnly ? "Record" : "Camera")}
    </View>
  );
}

function VideoPreview({ uri, height }: { uri: string; height: number }) {
  const player = useVideoPlayer({ uri }, (p) => {
    p.loop = true;
    p.muted = true;
    p.play();
  });
  return <VideoView player={player} style={{ width: "100%", height }} contentFit="cover" nativeControls={false} />;
}

/** A picked photo or video, playing muted, as it will look. */
export function MediaPreview({ media, height = 420 }: { media: PickedMedia; height?: number }) {
  const { theme } = useTheme();
  return (
    <View style={{ borderRadius: theme.radius.lg, overflow: "hidden", backgroundColor: theme.colors.fill }}>
      {media.kind === "video" ? (
        <VideoPreview uri={media.uri} height={height} />
      ) : (
        <Image source={{ uri: media.uri }} style={{ width: "100%", height }} resizeMode="cover" accessibilityIgnoresInvertColors />
      )}
    </View>
  );
}

export function ProgressLine({ fraction, label }: { fraction: number; label: string }) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: 6 }} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(fraction * 100) }}>
      <AppText variant="caption" tone="secondary">
        {label}
      </AppText>
      <View style={{ height: 6, borderRadius: 3, backgroundColor: theme.colors.fill, overflow: "hidden" }}>
        <View style={{ width: `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%`, height: 6, backgroundColor: theme.colors.brand }} />
      </View>
    </View>
  );
}
