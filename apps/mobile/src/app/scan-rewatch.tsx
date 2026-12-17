import { FrenzsaveError, type AppMediaPreview } from "@frenzsave/sdk";
import * as Clipboard from "expo-clipboard";
import { File, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { Asset, requestPermissionsAsync } from "expo-media-library";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Image, Pressable, TextInput, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { GlassButton } from "@/components/Glass";
import { ProgressBar } from "@/components/ProgressBar";
import {
  AppText,
  Button,
  Card,
  EmptyState,
  Icon,
  Notice,
  Screen,
  SectionHeader,
} from "@/components/ui";
import {
  checkLink,
  MESSAGES,
  type LinkCheck,
} from "@/features/scan-rewatch/link-check";
import {
  fileNameFor,
  pickFormat,
  saveErrorMessage,
  saveProgress,
  type SaveProgress,
} from "@/features/scan-rewatch/save-plan";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

/*
  Saving from another platform's link follows the admin switch `app-media-saving` (GET /api/v1/app/config).
  OFF — the default — keeps the standing sentence from link-check.ts, word for word, and the server refuses too.
  ON — the link is previewed and saved to the phone's Photos, charged to the member's limit like the website.
*/
type LinkSave =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; url: string; preview: AppMediaPreview }
  | {
      status: "saving";
      url: string;
      preview: AppMediaPreview;
      progress: SaveProgress;
    }
  | { status: "saved"; url: string; preview: AppMediaPreview }
  | { status: "error"; message: string };

function fullUrl(raw: string): string {
  const t = raw.trim();
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`;
}

function newSaveId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function ScanRewatchScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const [link, setLink] = useState("");
  const [result, setResult] = useState<LinkCheck>({ kind: "empty" });
  const [picked, setPicked] = useState<ImagePicker.ImagePickerAsset | null>(
    null,
  );
  const [pickError, setPickError] = useState<string | null>(null);
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const [mediaSaving, setMediaSaving] = useState(false);
  const [save, setSave] = useState<LinkSave>({ status: "idle" });

  // The admin switch, read once per sign-in. Until it answers (or if it can't), saving stays OFF.
  const sessionKey = auth.session?.user.id ?? "anon";
  useEffect(() => {
    let live = true;
    getApi()
      .appConfig()
      .then(
        (c) => live && setMediaSaving(c.mediaSaving),
        () => live && setMediaSaving(false),
      );
    return () => {
      live = false;
    };
  }, [sessionKey]);

  function check(text: string) {
    const r = checkLink(text);
    if (r.kind === "third-party" && mediaSaving) {
      setResult({ kind: "empty" });
      if (!signedIn) {
        router.push("/sign-in");
        return;
      }
      const url = fullUrl(text);
      setSave({ status: "loading" });
      getApi()
        .mediaPreview(url)
        .then(
          (preview) => setSave({ status: "ready", url, preview }),
          (e: unknown) => {
            // A 403 means the admin switched saving off since this screen opened: the standing sentence, unchanged.
            if (e instanceof FrenzsaveError && e.code === "forbidden") {
              setMediaSaving(false);
              setSave({ status: "idle" });
              setResult(r);
              return;
            }
            setSave({
              status: "error",
              message:
                e instanceof FrenzsaveError && e.message
                  ? e.message
                  : "Couldn't read that link. Try again.",
            });
          },
        );
      return;
    }
    setSave({ status: "idle" });
    setResult(r);
  }

  async function saveToPhotos(url: string, preview: AppMediaPreview) {
    const format = pickFormat(preview.formats);
    if (!format) {
      setSave({ status: "error", message: "No media found at that link." });
      return;
    }
    setSave({
      status: "saving",
      url,
      preview,
      progress: { fraction: null, label: "Starting…" },
    });
    const saveId = newSaveId();
    let file: File | null = null;
    let lastLabel = "";
    try {
      const permission = await requestPermissionsAsync(true);
      if (!permission.granted) {
        setSave({
          status: "error",
          message:
            "Allow Frenz to add to your Photos in Settings, then try again.",
        });
        return;
      }
      const api = getApi();
      const token = await api.bearerToken();
      file = await File.downloadFileAsync(
        api.mediaFileUrl({
          url,
          formatId: format.formatId,
          kind: format.kind,
          saveId,
        }),
        new File(Paths.cache, fileNameFor(saveId, format)),
        {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          idempotent: true,
          // Real progress from the bytes arriving; the label only changes when the whole percent (or MB) does.
          onProgress: ({ bytesWritten, totalBytes }) => {
            const progress = saveProgress(
              bytesWritten,
              totalBytes,
              format.filesize,
            );
            if (progress.label === lastLabel) return;
            lastLabel = progress.label;
            setSave({ status: "saving", url, preview, progress });
          },
        },
      );
      setSave({
        status: "saving",
        url,
        preview,
        progress: { fraction: 1, label: "Adding to your Photos…" },
      });
      await Asset.create(file.uri);
      setSave({ status: "saved", url, preview });
    } catch (e) {
      const message = saveErrorMessage(e);
      if (message === MESSAGES.thirdParty) {
        setMediaSaving(false);
        setSave({ status: "idle" });
        setResult(checkLink(url));
        return;
      }
      setSave({ status: "error", message });
    } finally {
      try {
        file?.delete();
      } catch {
        /* the cache copy is the system's to clear */
      }
    }
  }

  async function pickMedia() {
    setPickError(null);
    try {
      // The system picker needs no permission prompt: it returns only what the person chooses.
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images", "videos"],
        allowsMultipleSelection: false,
        quality: 1,
      });
      if (!res.canceled && res.assets[0]) setPicked(res.assets[0]);
    } catch {
      setPickError("Your photos couldn't be opened. Try again.");
    }
  }

  async function pasteFromClipboard() {
    try {
      const text = await Clipboard.getStringAsync();
      setLink(text);
      check(text);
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
          Keep your favourite moments close. Save and revisit your media in one
          place.
        </AppText>
      </View>

      <GlassButton
        icon="images-outline"
        label="Wallpaper"
        onPress={() => router.push("/wallpapers")}
      />

      {/* The paste row: the link field (with Paste inside it) and the upload button beside it. */}
      <View style={{ gap: theme.spacing.md }}>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: theme.spacing.sm,
          }}
        >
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
                if (save.status !== "idle") setSave({ status: "idle" });
              }}
              onSubmitEditing={() => check(link)}
              style={{
                flex: 1,
                color: theme.colors.text,
                fontFamily: theme.typography.body.fontFamily,
                fontSize: 16,
                paddingVertical: theme.spacing.md,
              }}
            />
            {link ? (
              // Clears the link and whatever it showed (the message, the preview, or the finished save).
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear link"
                hitSlop={8}
                disabled={save.status === "saving"}
                onPress={() => {
                  setLink("");
                  setResult({ kind: "empty" });
                  setSave({ status: "idle" });
                }}
                style={({ pressed }) => ({
                  width: 44,
                  height: 44,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: save.status === "saving" ? 0.3 : pressed ? 0.6 : 1,
                })}
              >
                <Icon
                  name="close-circle"
                  size={22}
                  color={theme.colors.textSecondary}
                />
              </Pressable>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Paste from clipboard"
                onPress={() => void pasteFromClipboard()}
                style={({ pressed }) => ({
                  backgroundColor: theme.colors.fill,
                  borderRadius: theme.radius.pill,
                  paddingHorizontal: 14,
                  height: 44,
                  justifyContent: "center",
                  opacity: pressed ? 0.7 : 1,
                })}
              >
                <AppText variant="bodyStrong" style={{ fontSize: 14 }}>
                  Paste
                </AppText>
              </Pressable>
            )}
          </View>
          <GlassButton
            icon="cloud-upload-outline"
            accessibilityLabel="Upload your own photo or video"
            size={58}
            onPress={() => void pickMedia()}
          />
        </View>

        {message ? (
          <Notice tone={result.kind === "invalid" ? "error" : "info"}>
            {message}
          </Notice>
        ) : null}
        {pickError ? <Notice tone="error">{pickError}</Notice> : null}
        {save.status === "loading" ? (
          <ProgressBar value={null} label="Reading the link…" />
        ) : null}
        {save.status === "error" ? (
          <Notice tone="error">{save.message}</Notice>
        ) : null}
        {save.status === "ready" ||
        save.status === "saving" ||
        save.status === "saved" ? (
          <Card>
            <View
              style={{
                flexDirection: "row",
                gap: theme.spacing.md,
                alignItems: "center",
              }}
            >
              {save.preview.thumbnail ? (
                <Image
                  source={{ uri: save.preview.thumbnail }}
                  accessibilityIgnoresInvertColors
                  style={{
                    width: 72,
                    height: 96,
                    borderRadius: theme.radius.md,
                    backgroundColor: theme.colors.fill,
                  }}
                />
              ) : (
                <View
                  style={{
                    width: 72,
                    height: 96,
                    borderRadius: theme.radius.md,
                    backgroundColor: theme.colors.fill,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Icon
                    name="film-outline"
                    size={26}
                    color={theme.colors.accentInk}
                  />
                </View>
              )}
              <View style={{ flex: 1, gap: 4 }}>
                <AppText variant="caption" tone="secondary">
                  {save.preview.platformName}
                </AppText>
                <AppText variant="bodyStrong" numberOfLines={3}>
                  {save.preview.title || "Untitled"}
                </AppText>
              </View>
            </View>
            <View style={{ marginTop: theme.spacing.md }}>
              {save.status === "saved" ? (
                <Notice tone="success">Saved to your Photos.</Notice>
              ) : save.status === "saving" ? (
                <ProgressBar
                  value={save.progress.fraction}
                  label={save.progress.label}
                />
              ) : (
                <Button
                  label="Save to Photos"
                  icon="download-outline"
                  onPress={() => void saveToPhotos(save.url, save.preview)}
                />
              )}
            </View>
          </Card>
        ) : null}
      </View>

      {picked ? (
        <View style={{ gap: theme.spacing.md }}>
          {picked.type === "image" ? (
            <Image
              source={{ uri: picked.uri }}
              accessibilityLabel="The photo you chose"
              resizeMode="cover"
              style={{
                width: "100%",
                aspectRatio: 4 / 5,
                borderRadius: theme.radius.xl,
                backgroundColor: theme.colors.fill,
              }}
            />
          ) : (
            <View
              style={{
                width: "100%",
                aspectRatio: 16 / 9,
                borderRadius: theme.radius.xl,
                backgroundColor: theme.colors.fill,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon name="videocam" size={36} color={theme.colors.accentInk} />
            </View>
          )}
          <Notice>
            Chosen from your phone. Keeping it in your library is coming soon —
            nothing has been uploaded.
          </Notice>
        </View>
      ) : null}

      <View style={{ gap: theme.spacing.md }}>
        <SectionHeader title="Your library" />
        <Card>
          <EmptyState
            icon="albums-outline"
            title="Nothing saved yet"
            body="Photos and videos you keep here will be ready to rewatch any time, on any device."
          />
        </Card>
      </View>
    </Screen>
  );
}
