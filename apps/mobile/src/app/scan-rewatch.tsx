import { FrenzsaveError, type AppMediaPreview, type FeedItem } from "@frenzsave/sdk";
import * as Clipboard from "expo-clipboard";
import { File, Paths } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { Asset, requestPermissionsAsync } from "expo-media-library";
import { useLocalSearchParams, useRouter } from "expo-router";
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
  batchLabel,
  fileNameFor,
  pickItems,
  type SaveFormat,
  saveErrorMessage,
  saveProgress,
  type SaveProgress,
  allowanceView,
  type SaveAllowance,
} from "@/features/scan-rewatch/save-plan";
import { HistoryGrid } from "@/features/history/HistoryTile";
import { useHistoryLayout } from "@/features/history/layout-pref";
import { history, useHistory } from "@/features/history/store";
import type { HistoryRecord } from "@/features/history/history-state";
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
  | { status: "saved"; url: string; preview: AppMediaPreview; count: number }
  | { status: "error"; message: string };

/** A Frenz post pasted in the box: opened from the website's route, kept in the member's Saved with one tap. */
type FrenzPost =
  | { status: "idle" }
  | { status: "loading"; postId: string }
  | { status: "ready"; post: FeedItem; busy: boolean; error: string | null }
  | { status: "error"; message: string };

function fullUrl(raw: string): string {
  const t = raw.trim();
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`;
}

function historyRecord(
  url: string,
  preview: AppMediaPreview,
  format: {
    formatId: string;
    kind: "video" | "audio" | "image";
    label: string;
  },
  status: "saved" | "failed",
  error: string | null = null,
  saved: { saveId: string; assetId: string | null } | null = null,
): HistoryRecord {
  return {
    id: saved?.saveId ?? newSaveId(),
    saveId: saved?.saveId ?? null,
    assetId: saved?.assetId ?? null,
    creatorName: preview.creator ?? null,
    creatorHandle: preview.creatorHandle ?? null,
    creatorAvatar: preview.creatorAvatar ?? null,
    url,
    formatId: format.formatId,
    kind: format.kind,
    title: preview.title,
    platformName: preview.platformName,
    thumbnail: preview.thumbnail,
    label: format.label,
    savedAt: new Date().toISOString(),
    status,
    error,
    favorite: false,
    private: false,
  };
}

function newSaveId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function ScanRewatchScreen() {
  const router = useRouter();
  // "Save again" from History opens this screen with the link already in the box.
  const params = useLocalSearchParams<{ link?: string }>();
  const { theme } = useTheme();
  const [link, setLink] = useState(params.link ?? "");
  const [result, setResult] = useState<LinkCheck>({ kind: "empty" });
  const [picked, setPicked] = useState<ImagePicker.ImagePickerAsset | null>(
    null,
  );
  const [pickError, setPickError] = useState<string | null>(null);
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const [mediaSaving, setMediaSaving] = useState(false);
  const [save, setSave] = useState<LinkSave>({ status: "idle" });
  // a link with several posts (a carousel, a story): which of its items to save — all of them until untoggled
  const [unpicked, setUnpicked] = useState<ReadonlySet<string>>(new Set());
  const [frenz, setFrenz] = useState<FrenzPost>({ status: "idle" });
  // 0359: Pro, or how many free saves this account and phone have left (the server enforces it)
  const [allowance, setAllowance] = useState<SaveAllowance>(null);
  const allow = allowanceView(allowance);
  // The latest saves from History (Private stays out), newest first.
  const recent = useHistory()
    .items.filter((r) => !r.private)
    .slice(0, 4);
  // the same grid or list as History (owner 2026-12-19: grid by default)
  const libraryLayout = useHistoryLayout();

  // The admin switch, read once per sign-in. Until it answers (or if it can't), saving stays OFF.
  const sessionKey = auth.session?.user.id ?? "anon";
  useEffect(() => {
    let live = true;
    getApi()
      .appConfig()
      .then(
        (c) => {
          if (!live) return;
          setMediaSaving(c.mediaSaving);
          setAllowance(c.saves);
          if (params.link) check(params.link, c.mediaSaving);
        },
        () => live && setMediaSaving(false),
      );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read the switch once per sign-in; the link only seeds it
  }, [sessionKey]);

  function openFrenzPost(postId: string) {
    setFrenz({ status: "loading", postId });
    getApi()
      .postItem(postId)
      .then(
        (post) => setFrenz((f) => (f.status === "loading" && f.postId === postId ? { status: "ready", post, busy: false, error: null } : f)),
        (e: unknown) =>
          setFrenz((f) =>
            f.status === "loading" && f.postId === postId
              ? { status: "error", message: e instanceof FrenzsaveError && e.message ? e.message : "That post isn't available. It may be private or removed." }
              : f,
          ),
      );
  }

  async function toggleFrenzSave(post: FeedItem) {
    if (!signedIn) {
      router.push("/sign-in");
      return;
    }
    const on = !post.viewerSaved;
    setFrenz({ status: "ready", post, busy: true, error: null });
    try {
      await getApi().save(post.id, on);
      setFrenz({ status: "ready", post: { ...post, viewerSaved: on, savesCount: Math.max(0, post.savesCount + (on ? 1 : -1)) }, busy: false, error: null });
    } catch (e) {
      setFrenz({ status: "ready", post, busy: false, error: e instanceof FrenzsaveError && e.message ? e.message : "Couldn't save it. Try again." });
    }
  }

  function check(text: string, savingOn: boolean = mediaSaving) {
    const r = checkLink(text);
    setFrenz({ status: "idle" });
    if (r.kind === "frenz-post") {
      setSave({ status: "idle" });
      setResult(r);
      openFrenzPost(r.postId);
      return;
    }
    if (r.kind === "third-party" && savingOn) {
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
          (preview) => {
            setUnpicked(new Set());
            setSave({ status: "ready", url, preview });
          },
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

  /** Saves each chosen item of the link to Photos, one after another; a refusal stops the rest. */
  async function saveToPhotos(url: string, preview: AppMediaPreview, items: SaveFormat[]) {
    if (items.length === 0) {
      setSave({ status: "error", message: "No media found at that link." });
      return;
    }
    const show = (progress: SaveProgress) => setSave({ status: "saving", url, preview, progress });
    show({ fraction: null, label: batchLabel(0, items.length, "Starting…") });
    const permission = await requestPermissionsAsync(true).catch(() => null);
    if (!permission?.granted) {
      setSave({ status: "error", message: "Allow Frenz to add to your Photos in Settings, then try again." });
      return;
    }
    const api = getApi();
    const [token, device] = await Promise.all([api.bearerToken(), api.deviceId()]);
    let saved = 0;
    for (const [i, format] of items.entries()) {
      const saveId = newSaveId();
      const itemPreview = items.length > 1 ? { ...preview, title: `${preview.title || "Untitled"} · ${i + 1}`, thumbnail: format.thumbnail ?? preview.thumbnail } : preview;
      let file: File | null = null;
      let lastLabel = "";
      try {
        file = await File.downloadFileAsync(
          api.mediaFileUrl({ url, formatId: format.formatId, kind: format.kind, saveId }),
          new File(Paths.cache, fileNameFor(saveId, format)),
          {
            headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(device ? { "X-Frenz-Device": device } : {}) },
            idempotent: true,
            // Real progress from the bytes arriving; the label only changes when the whole percent (or MB) does.
            onProgress: ({ bytesWritten, totalBytes }) => {
              const p = saveProgress(bytesWritten, totalBytes, format.filesize);
              const label = batchLabel(i, items.length, p.label);
              if (label === lastLabel) return;
              lastLabel = label;
              // the bar covers the whole batch: finished items plus this one's share
              show({ fraction: p.fraction === null ? null : (i + p.fraction) / items.length, label });
            },
          },
        );
        show({ fraction: (i + 1) / items.length, label: batchLabel(i, items.length, "Adding to your Photos…") });
        const asset = await Asset.create(file.uri);
        saved += 1;
        // History keeps the Photos copy's id so it can play it (owner 2026-12-18), never a second copy of the file.
        history.add(historyRecord(url, itemPreview, format, "saved", null, { saveId, assetId: asset.id }));
      } catch (e) {
        const message = saveErrorMessage(e);
        if (message === MESSAGES.thirdParty) {
          setMediaSaving(false);
          setSave({ status: "idle" });
          setResult(checkLink(url));
          return;
        }
        if (/\b402\b/.test(e instanceof Error ? e.message : "")) setAllowance((a) => (a ? { ...a, freeUsed: a.freeLimit } : a));
        history.add(historyRecord(url, itemPreview, format, "failed", message));
        setSave({ status: "error", message: saved > 0 ? `${saved} of ${items.length} saved to your Photos. ${message}` : message });
        refreshAllowance();
        return;
      } finally {
        try {
          file?.delete();
        } catch {
          /* the cache copy is the system's to clear */
        }
      }
    }
    setSave({ status: "saved", url, preview, count: saved });
    refreshAllowance();
  }

  // the count moved on the server: read it again
  function refreshAllowance() {
    getApi()
      .appConfig()
      .then(
        (c) => setAllowance(c.saves),
        () => undefined,
      );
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
  const items = save.status === "ready" || save.status === "saving" || save.status === "saved" ? pickItems(save.preview.formats) : [];
  const chosen = items.filter((f) => !unpicked.has(f.formatId));

  return (
    <Screen edges={[]}>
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
                if (frenz.status !== "idle") setFrenz({ status: "idle" });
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
                  setFrenz({ status: "idle" });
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
        {frenz.status === "loading" ? <ProgressBar value={null} label="Opening the post…" /> : null}
        {frenz.status === "error" ? <Notice tone="error">{frenz.message}</Notice> : null}
        {frenz.status === "ready" ? (
          <FrenzPostCard
            post={frenz.post}
            busy={frenz.busy}
            error={frenz.error}
            onSave={() => void toggleFrenzSave(frenz.post)}
            onOpen={() => router.push(`/post/${frenz.post.id}`)}
          />
        ) : null}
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
                {items.length > 1 ? (
                  <AppText variant="caption" tone="secondary">
                    {`${items.length} items · ${chosen.length} chosen`}
                  </AppText>
                ) : null}
              </View>
            </View>
            {items.length > 1 ? (
              <ItemGrid
                items={items}
                unpicked={unpicked}
                disabled={save.status !== "ready"}
                onToggle={(id) =>
                  setUnpicked((u) => {
                    const next = new Set(u);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    return next;
                  })
                }
              />
            ) : null}
            <View style={{ marginTop: theme.spacing.md }}>
              {save.status === "saved" ? (
                <Notice tone="success">{save.count > 1 ? `All ${save.count} saved to your Photos.` : "Saved to your Photos."}</Notice>
              ) : save.status === "saving" ? (
                <ProgressBar
                  value={save.progress.fraction}
                  label={save.progress.label}
                />
              ) : (
                <View style={{ gap: theme.spacing.sm }}>
                  <Button
                    label={chosen.length > 1 ? `Save ${chosen.length} to Photos` : "Save to Photos"}
                    icon="download-outline"
                    disabled={!allow.canSave || chosen.length === 0}
                    onPress={() => void saveToPhotos(save.url, save.preview, chosen)}
                  />
                  {allow.line ? (
                    <AppText variant="caption" tone="secondary">
                      {allow.line}
                    </AppText>
                  ) : null}
                </View>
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
        <SectionHeader
          title="Your library"
          action={{ label: "See all", onPress: () => router.push("/history") }}
        />
        {recent.length && libraryLayout === "grid" ? (
          <HistoryGrid items={recent} onPress={() => router.push("/history")} />
        ) : recent.length ? (
          <Card>
            {recent.map((r) => (
              <Pressable
                key={r.id}
                accessibilityRole="button"
                accessibilityLabel={`${r.title || "Untitled"} in History`}
                onPress={() => router.push("/history")}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: theme.spacing.md,
                  paddingVertical: 8,
                }}
              >
                <View
                  style={{
                    width: 44,
                    height: 56,
                    borderRadius: theme.radius.sm,
                    backgroundColor: theme.colors.fill,
                    overflow: "hidden",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  {r.thumbnail ? (
                    <Image
                      source={{ uri: r.thumbnail }}
                      style={{ width: "100%", height: "100%" }}
                      accessibilityIgnoresInvertColors
                    />
                  ) : (
                    <Icon
                      name="film-outline"
                      size={18}
                      color={theme.colors.accentInk}
                    />
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <AppText variant="bodyStrong" numberOfLines={1}>
                    {r.title || "Untitled"}
                  </AppText>
                  <AppText variant="caption" tone="secondary" numberOfLines={1}>
                    {r.status === "failed"
                      ? "Didn't save"
                      : `${r.platformName} · ${r.label}`}
                  </AppText>
                </View>
              </Pressable>
            ))}
          </Card>
        ) : (
          <Card>
            <EmptyState
              icon="albums-outline"
              title="Nothing saved yet"
              body="Photos and videos you save here stay in your History on this phone."
              tag={null}
            />
          </Card>
        )}
      </View>
    </Screen>
  );
}

/** The Frenz post from a pasted link: who posted it, its picture, Save (to your Saved, on Profile) and Open. */
function FrenzPostCard({ post, busy, error, onSave, onOpen }: { post: FeedItem; busy: boolean; error: string | null; onSave(): void; onOpen(): void }) {
  const { theme } = useTheme();
  const picture = post.covered ? null : post.thumbnailUrl;
  const title = post.title || post.description;
  return (
    <Card style={{ gap: theme.spacing.md }}>
      <View style={{ flexDirection: "row", gap: theme.spacing.md, alignItems: "center" }}>
        <View style={{ width: 72, height: 90, borderRadius: theme.radius.md, overflow: "hidden", backgroundColor: theme.colors.fill, alignItems: "center", justifyContent: "center" }}>
          {picture ? <Image source={{ uri: picture }} style={{ width: "100%", height: "100%" }} resizeMode="cover" accessibilityIgnoresInvertColors /> : <Icon name={post.covered ? "eye-off-outline" : "image-outline"} size={24} color={theme.colors.textSecondary} />}
        </View>
        <View style={{ flex: 1, gap: 4 }}>
          <AppText variant="bodyStrong" numberOfLines={1}>
            @{post.publisher.handle}
          </AppText>
          {title ? (
            <AppText variant="callout" tone="secondary" numberOfLines={2}>
              {title}
            </AppText>
          ) : null}
          <AppText variant="caption" tone="secondary">
            Frenz post
          </AppText>
        </View>
      </View>
      {error ? <Notice tone="error">{error}</Notice> : null}
      {post.viewerSaved ? (
        <Notice tone="success">Saved. Find it any time in Profile › Saved.</Notice>
      ) : null}
      <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
        <Button flex label={post.viewerSaved ? "Saved" : "Save post"} icon={post.viewerSaved ? "bookmark" : "bookmark-outline"} loading={busy} onPress={onSave} />
        <Button flex variant="outline" label="Open" icon="open-outline" onPress={onOpen} />
      </View>
    </Card>
  );
}

/** The items of a link with several posts, three to a row; each one ticked until tapped off. */
function ItemGrid({ items, unpicked, disabled, onToggle }: { items: SaveFormat[]; unpicked: ReadonlySet<string>; disabled: boolean; onToggle(id: string): void }) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: theme.spacing.md }}>
      {items.map((f, i) => {
        const on = !unpicked.has(f.formatId);
        return (
          <Pressable
            key={f.formatId}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on, disabled }}
            accessibilityLabel={`Item ${i + 1}, ${f.kind === "image" ? "photo" : f.kind}`}
            disabled={disabled}
            onPress={() => onToggle(f.formatId)}
            style={{ width: "32%", aspectRatio: 3 / 4, borderRadius: theme.radius.md, overflow: "hidden", backgroundColor: theme.colors.fill, alignItems: "center", justifyContent: "center", opacity: on ? 1 : 0.45 }}
          >
            {f.thumbnail ? (
              <Image source={{ uri: f.thumbnail }} style={{ position: "absolute", width: "100%", height: "100%" }} resizeMode="cover" accessibilityIgnoresInvertColors />
            ) : (
              <View style={{ alignItems: "center", gap: 4 }}>
                <Icon name={f.kind === "image" ? "image-outline" : "film-outline"} size={22} color={theme.colors.textSecondary} />
                <AppText variant="caption" tone="secondary">{String(i + 1)}</AppText>
              </View>
            )}
            <View style={{ position: "absolute", top: 6, right: 6 }}>
              <Icon name={on ? "checkmark-circle" : "ellipse-outline"} size={22} color={on ? theme.colors.accent : theme.colors.textSecondary} />
            </View>
            {f.kind === "video" ? (
              <View style={{ position: "absolute", bottom: 6, left: 6 }}>
                <Icon name="play" size={14} color={theme.colors.textSecondary} />
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}
