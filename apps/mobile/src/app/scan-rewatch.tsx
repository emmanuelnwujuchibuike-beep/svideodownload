import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Image, TextInput, View } from "react-native";

import { GlassButton } from "@/components/Glass";
import { AppText, Icon, Notice, Screen } from "@/components/ui";
import { checkLink, type LinkCheck } from "@/features/scan-rewatch/link-check";
import { useTheme } from "@/theme/ThemeProvider";

export default function ScanRewatchScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const [link, setLink] = useState("");
  const [result, setResult] = useState<LinkCheck>({ kind: "empty" });
  const [picked, setPicked] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);

  async function pickMedia() {
    setPickError(null);
    try {
      // The system picker needs no permission prompt: it returns only what the person chooses.
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images", "videos"], allowsMultipleSelection: false, quality: 1 });
      if (!res.canceled && res.assets[0]) setPicked(res.assets[0]);
    } catch {
      setPickError("Your photo library couldn't be opened. Try again.");
    }
  }

  function submit() {
    setResult(checkLink(link));
  }

  const message = result.kind === "empty" ? null : result.message;

  return (
    <Screen edges={[]}>
      <View style={{ gap: theme.spacing.xs }}>
        <AppText variant="largeTitle" accessibilityRole="header">
          Scan & Rewatch
        </AppText>
        <AppText variant="callout" tone="secondary">
          Keep your favourite moments close. Save and revisit your media in one place.
        </AppText>
      </View>

      <GlassButton icon="image-outline" label="Wallpaper" onPress={() => router.push("/wallpapers")} />

      <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
        <TextInput
          accessibilityLabel="Paste your link"
          placeholder="Paste your link here..."
          placeholderTextColor={theme.colors.textSecondary}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          returnKeyType="go"
          value={link}
          onChangeText={(t) => {
            setLink(t);
            if (result.kind !== "empty") setResult({ kind: "empty" });
          }}
          onSubmitEditing={submit}
          style={{
            flex: 1,
            minHeight: 52,
            backgroundColor: theme.colors.fill,
            color: theme.colors.text,
            borderRadius: theme.radius.pill,
            paddingHorizontal: theme.spacing.lg,
            fontSize: theme.typography.body.fontSize,
          }}
        />
        <GlassButton icon="arrow-up" accessibilityLabel="Upload your own media" size={52} onPress={() => void pickMedia()} />
      </View>

      {message ? <Notice tone={result.kind === "invalid" ? "error" : "info"}>{message}</Notice> : null}
      {pickError ? <Notice tone="error">{pickError}</Notice> : null}

      {picked ? (
        <View style={{ gap: theme.spacing.sm }}>
          {picked.type === "image" ? (
            <Image source={{ uri: picked.uri }} accessibilityLabel="The photo you chose" resizeMode="cover" style={{ width: "100%", aspectRatio: 1, borderRadius: theme.radius.lg, backgroundColor: theme.colors.fill }} />
          ) : (
            <View style={{ width: "100%", aspectRatio: 16 / 9, borderRadius: theme.radius.lg, backgroundColor: theme.colors.fill, alignItems: "center", justifyContent: "center" }}>
              <Icon name="videocam-outline" size={32} color={theme.colors.textSecondary} />
            </View>
          )}
          <Notice>Selected from your device. Keeping it in your Scan & Rewatch library arrives in a later update — nothing has been uploaded.</Notice>
        </View>
      ) : null}
    </Screen>
  );
}
