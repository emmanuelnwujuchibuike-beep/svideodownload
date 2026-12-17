import * as Clipboard from "expo-clipboard";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Image, Pressable, TextInput, View } from "react-native";

import { GlassButton } from "@/components/Glass";
import { AppText, Card, EmptyState, Icon, Notice, Screen, SectionHeader } from "@/components/ui";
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
      setPickError("Your photos couldn't be opened. Try again.");
    }
  }

  async function pasteFromClipboard() {
    try {
      const text = await Clipboard.getStringAsync();
      setLink(text);
      setResult(checkLink(text));
    } catch {
      /* clipboard refused — the person can still type or long-press to paste */
    }
  }

  const message = result.kind === "empty" ? null : result.message;

  return (
    <Screen edges={[]} band>
      <View style={{ gap: theme.spacing.sm, paddingTop: theme.spacing.sm }}>
        <AppText variant="display" accessibilityRole="header">
          Scan & Rewatch
        </AppText>
        <AppText variant="body" tone="secondary">
          Keep your favourite moments close. Save and revisit your media in one place.
        </AppText>
      </View>

      <GlassButton icon="images-outline" label="Wallpaper" onPress={() => router.push("/wallpapers")} />

      {/* The paste row: the link field (with Paste inside it) and the upload button beside it. */}
      <View style={{ gap: theme.spacing.md }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
          <View
            style={[
              {
                flex: 1,
                flexDirection: "row",
                alignItems: "center",
                minHeight: 58,
                backgroundColor: theme.colors.surface,
                borderRadius: theme.radius.pill,
                borderWidth: 1,
                borderColor: theme.colors.border,
                paddingLeft: theme.spacing.lg,
                paddingRight: 6,
                gap: theme.spacing.sm,
              },
              theme.shadows.card,
            ]}
          >
            <Icon name="link" size={19} color={theme.colors.textSecondary} />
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
              onSubmitEditing={() => setResult(checkLink(link))}
              style={{ flex: 1, color: theme.colors.text, fontFamily: theme.typography.body.fontFamily, fontSize: 16, paddingVertical: theme.spacing.md }}
            />
            {link ? null : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Paste from clipboard"
                onPress={() => void pasteFromClipboard()}
                style={({ pressed }) => ({ backgroundColor: theme.colors.fill, borderRadius: theme.radius.pill, paddingHorizontal: 14, height: 44, justifyContent: "center", opacity: pressed ? 0.7 : 1 })}
              >
                <AppText variant="bodyStrong" style={{ fontSize: 14 }}>
                  Paste
                </AppText>
              </Pressable>
            )}
          </View>
          <GlassButton icon="cloud-upload-outline" accessibilityLabel="Upload your own photo or video" size={58} onPress={() => void pickMedia()} />
        </View>

        {message ? <Notice tone={result.kind === "invalid" ? "error" : "info"}>{message}</Notice> : null}
        {pickError ? <Notice tone="error">{pickError}</Notice> : null}
      </View>

      {picked ? (
        <View style={{ gap: theme.spacing.md }}>
          {picked.type === "image" ? (
            <Image
              source={{ uri: picked.uri }}
              accessibilityLabel="The photo you chose"
              resizeMode="cover"
              style={{ width: "100%", aspectRatio: 4 / 5, borderRadius: theme.radius.xl, backgroundColor: theme.colors.fill }}
            />
          ) : (
            <View style={{ width: "100%", aspectRatio: 16 / 9, borderRadius: theme.radius.xl, backgroundColor: theme.colors.fill, alignItems: "center", justifyContent: "center" }}>
              <Icon name="videocam" size={36} color={theme.colors.accentInk} />
            </View>
          )}
          <Notice>Chosen from your phone. Keeping it in your library is coming soon — nothing has been uploaded.</Notice>
        </View>
      ) : null}

      <View style={{ gap: theme.spacing.md }}>
        <SectionHeader title="Your library" />
        <Card>
          <EmptyState icon="albums-outline" title="Nothing saved yet" body="Photos and videos you keep here will be ready to rewatch any time, on any device." />
        </Card>
      </View>
    </Screen>
  );
}
