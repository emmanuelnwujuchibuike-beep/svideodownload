import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Image, Pressable, TextInput, View } from "react-native";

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
    <Screen edges={["bottom"]}>
      <View style={{ gap: theme.spacing.xs }}>
        <AppText variant="largeTitle" accessibilityRole="header">
          Scan & Rewatch
        </AppText>
        <AppText variant="callout" tone="secondary">
          Keep your favourite moments close. Save and revisit your media in one place.
        </AppText>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Wallpaper"
        onPress={() => router.push("/wallpapers")}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          alignSelf: "flex-start",
          gap: theme.spacing.sm,
          paddingHorizontal: theme.spacing.lg,
          minHeight: 44,
          borderRadius: theme.radius.pill,
          borderWidth: 1,
          borderColor: theme.colors.border,
          opacity: pressed ? 0.7 : 1,
        })}
      >
        <Icon name="image-outline" size={18} />
        <AppText variant="heading">Wallpaper</AppText>
      </Pressable>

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
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Upload your own media"
          onPress={() => void pickMedia()}
          style={({ pressed }) => ({
            width: 52,
            height: 52,
            borderRadius: theme.radius.pill,
            backgroundColor: theme.colors.text,
            alignItems: "center",
            justifyContent: "center",
            opacity: pressed ? 0.8 : 1,
          })}
        >
          <Icon name="arrow-up" size={22} color={theme.colors.background} />
        </Pressable>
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
