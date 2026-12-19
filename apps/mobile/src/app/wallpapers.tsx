/**
 * Wallpapers — the website's library (wallpapers.frenzsave.com) in the app: categories, search, a full-screen swipe
 * viewer, and Save to Photos through the website's download door. 0365: signed in only, and for a free member each save
 * is one of the app's monthly saves after a short reward ad (features/rewards/reward-gate.ts).
 * The iPhone app gets no Pro-only wallpapers from the server and never says where to buy anything.
 */
import type { AppWallpaper, AppWallpapers } from "@frenzsave/sdk";
import { File, Paths } from "expo-file-system";
import { Asset, requestPermissionsAsync } from "expo-media-library";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Image, Modal, Pressable, ScrollView, StyleSheet, TextInput, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/auth/AuthProvider";
import { GlassButton } from "@/components/Glass";
import { AppText, Badge, Button, Card, EmptyState, Icon } from "@/components/ui";
import { ALL, allowanceLine, categoryChips, filterWallpapers, loadFailure, saveRefusal, sizeLabel, tileRatio, wallpaperFileName } from "@/features/wallpapers/wallpaper-rules";
import { requestReward } from "@/features/rewards/reward-gate";
import { getApi } from "@/lib/api";
import { compactCount } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

const COLUMNS = 3;
const GAP = 6;

function newSaveId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Download one wallpaper and add it to Photos. Resolves to null when saved, else the sentence to show. */
async function saveToPhotos(w: AppWallpaper, reward: string | null): Promise<string | null> {
  const permission = await requestPermissionsAsync(true);
  if (!permission.granted) return "Allow Frenz to add to your Photos in Settings, then try again.";
  const api = getApi();
  const saveId = newSaveId();
  const url = api.wallpaperFileUrl(w.id, saveId, reward);
  const [token, device] = await Promise.all([api.bearerToken(), api.deviceId()]);
  const client = api.clientTag();
  // 0365: a wallpaper is one of the app's monthly saves, counted for the account and this phone (X-Frenz-Device)
  const headers: Record<string, string> = {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(client ? { "X-Client": client } : {}),
    ...(device ? { "X-Frenz-Device": device } : {}),
  };
  let file: File | null = null;
  try {
    file = await File.downloadFileAsync(url, new File(Paths.cache, wallpaperFileName(saveId, null)), { headers, idempotent: true });
    await Asset.create(file.uri);
    return null;
  } catch {
    // the native download hides the server's words: ask once more (the receipt `t` means it isn't counted twice)
    try {
      const res = await fetch(url, { headers });
      if (res.ok) return "That didn't save. Check your connection and try again.";
      return saveRefusal(res.status, await res.json().catch(() => null));
    } catch {
      return saveRefusal(0, null);
    }
  } finally {
    try {
      file?.delete();
    } catch {
      /* the cache clears itself */
    }
  }
}

function Viewer({ list, start, onClose }: { list: AppWallpaper[]; start: number; onClose(): void }) {
  const { theme } = useTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [at, setAt] = useState(start);
  const [saving, setSaving] = useState(false);
  // the reward ad is a screen of its own: this viewer steps aside while it plays
  const [adOpen, setAdOpen] = useState(false);
  const router = useRouter();
  const auth = useAuth();
  const w = list[at];

  const save = async () => {
    if (!w || saving) return;
    // owner 2026-12-19: "App should never allow users download without sign in"
    if (auth.status !== "signed-in") {
      onClose();
      router.push("/sign-in");
      return;
    }
    setSaving(true);
    try {
      setAdOpen(true);
      const gate = await requestReward(1, router).finally(() => setAdOpen(false));
      if (!gate.ok) {
        if ("message" in gate) Alert.alert("Not saved", gate.message);
        return;
      }
      const problem = await saveToPhotos(w, gate.reward);
      if (problem) Alert.alert("Not saved", problem);
      else Alert.alert("Saved", "It's in your Photos. Set it from Photos → Share → Use as Wallpaper.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={!adOpen} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: theme.colors.mediaInk }}>
        <FlatList
          data={list}
          horizontal
          pagingEnabled
          initialScrollIndex={at}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          showsHorizontalScrollIndicator={false}
          keyExtractor={(x) => x.id}
          onMomentumScrollEnd={(e) => setAt(Math.round(e.nativeEvent.contentOffset.x / width))}
          windowSize={3}
          renderItem={({ item }) => (
            <View style={{ width, height }}>
              <Image source={{ uri: item.thumbUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" blurRadius={8} accessibilityIgnoresInvertColors />
              <Image source={{ uri: item.imageUrl }} style={StyleSheet.absoluteFill} resizeMode="contain" accessibilityLabel={item.name} />
            </View>
          )}
        />
        <View style={{ position: "absolute", top: insets.top + 8, left: theme.spacing.lg }}>
          <GlassButton icon="close" accessibilityLabel="Close" size={40} onPress={onClose} />
        </View>
        {w ? (
          <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, paddingHorizontal: theme.spacing.lg, paddingTop: theme.spacing.lg, paddingBottom: insets.bottom + theme.spacing.lg, gap: theme.spacing.md, backgroundColor: theme.colors.mediaScrimSoft }}>
            <View style={{ gap: 2 }}>
              <AppText variant="heading" style={{ color: theme.colors.onMedia }} numberOfLines={1}>
                {w.name}
              </AppText>
              <AppText variant="caption" style={{ color: theme.colors.onMediaMuted }} numberOfLines={1}>
                {[w.credit, sizeLabel(w), w.downloads > 0 ? `${compactCount(w.downloads)} saves` : null].filter(Boolean).join(" · ")}
              </AppText>
            </View>
            <Button label={saving ? "Saving…" : "Save to Photos"} icon="download-outline" loading={saving} onPress={() => void save()} />
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

export default function WallpapersScreen() {
  const { theme } = useTheme();
  const { width } = useWindowDimensions();
  const [data, setData] = useState<AppWallpapers | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const [category, setCategory] = useState(ALL);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const list = useRef<FlatList<AppWallpaper>>(null);

  useEffect(() => {
    const ctl = new AbortController();
    getApi()
      .wallpapers(ctl.signal)
      .then(
        (d) => {
          if (ctl.signal.aborted) return;
          setData(d);
          setError(null);
        },
        (e: unknown) => !ctl.signal.aborted && setError(loadFailure(e)),
      );
    return () => ctl.abort();
  }, [nonce]);

  const shown = useMemo(() => (data ? filterWallpapers(data.wallpapers, category, query) : []), [data, category, query]);
  const chips = useMemo(() => categoryChips(data?.categories ?? []), [data]);
  const tile = (width - theme.spacing.lg * 2 - GAP * (COLUMNS - 1)) / COLUMNS;
  const allowance = data ? allowanceLine(data.dailyLimit) : null;

  const header = (
    <View style={{ gap: theme.spacing.md, paddingBottom: theme.spacing.md }}>
      <View style={{ gap: 4 }}>
        <AppText variant="display">Wallpapers</AppText>
        <AppText variant="callout" tone="secondary">
          Designs from the Frenz community, sized for your screen.{allowance ? ` ${allowance}` : ""}
        </AppText>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, height: 44, paddingHorizontal: 14, borderRadius: theme.radius.pill, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border }}>
        <Icon name="search" size={17} color={theme.colors.textSecondary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search wallpapers"
          placeholderTextColor={theme.colors.textSecondary}
          returnKeyType="search"
          autoCorrect={false}
          style={{ flex: 1, color: theme.colors.text, fontFamily: theme.typography.body.fontFamily, fontSize: 16 }}
          accessibilityLabel="Search wallpapers"
        />
        {query ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setQuery("")} hitSlop={8}>
            <Icon name="close-circle" size={18} color={theme.colors.textSecondary} />
          </Pressable>
        ) : null}
      </View>
      {chips.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
          {chips.map((c) => {
            const on = c === category;
            return (
              <Pressable
                key={c}
                accessibilityRole="tab"
                accessibilityState={{ selected: on }}
                onPress={() => {
                  setCategory(c);
                  list.current?.scrollToOffset({ offset: 0, animated: false });
                }}
                style={{ paddingHorizontal: 14, height: 36, justifyContent: "center", borderRadius: theme.radius.pill, backgroundColor: on ? theme.colors.text : theme.colors.surface, borderWidth: 1, borderColor: on ? theme.colors.text : theme.colors.border }}
              >
                <AppText variant="bodyStrong" style={{ fontSize: 14, color: on ? theme.colors.background : theme.colors.text }}>
                  {c}
                </AppText>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
    </View>
  );

  if (!data) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.background, padding: theme.spacing.lg, gap: theme.spacing.md }}>
        {error ? (
          <>
            <Card>
              <EmptyState icon="images-outline" title="Not loaded" body={error} tag={null} />
            </Card>
            <Button label="Try again" variant="outline" icon="refresh" onPress={() => {
                setError(null);
                setNonce((n) => n + 1);
              }} />
          </>
        ) : (
          <ActivityIndicator style={{ marginTop: theme.spacing.xxl }} color={theme.colors.textSecondary} />
        )}
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <FlatList
        ref={list}
        data={shown}
        numColumns={COLUMNS}
        key={COLUMNS}
        keyExtractor={(w) => w.id}
        ListHeaderComponent={header}
        columnWrapperStyle={{ gap: GAP }}
        contentContainerStyle={{ paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.xxxl, gap: GAP }}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListEmptyComponent={
          <Card>
            <EmptyState icon="images-outline" title={query || category !== ALL ? "Nothing matches" : "No wallpapers yet"} body={query || category !== ALL ? "Try another category or search." : "New designs show up here as they're shared."} tag={null} />
          </Card>
        }
        renderItem={({ item, index }) => (
          <Pressable accessibilityRole="imagebutton" accessibilityLabel={`${item.name}, open`} onPress={() => setOpen(index)} style={({ pressed }) => ({ width: tile, transform: [{ scale: pressed ? 0.97 : 1 }] })}>
            <View style={{ width: tile, aspectRatio: tileRatio(item), borderRadius: theme.radius.md, overflow: "hidden", backgroundColor: theme.colors.surface }}>
              <Image source={{ uri: item.thumbUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
              {item.proOnly ? (
                <View style={{ position: "absolute", top: 6, left: 6 }}>
                  <Badge label="Pro" />
                </View>
              ) : null}
            </View>
          </Pressable>
        )}
      />
      {open !== null ? <Viewer list={shown} start={open} onClose={() => setOpen(null)} /> : null}
    </View>
  );
}
