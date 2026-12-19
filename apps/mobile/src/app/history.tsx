/**
 * History — everything saved from Scan & Rewatch, kept on this phone until the app is uninstalled or its storage
 * cleared (store.ts). Like the website's: Recent (All / Videos / Images / Audio), Favourites, Failed and Private,
 * search, and per-item Favourite, Save again, Copy link, Move to Private and Remove. Private opens only after
 * Face ID, Touch ID or the phone's passcode, and locks again when you leave.
 *
 * Laid out as Explore's grid by default; the switch in the header turns it into a list, and the choice is kept
 * (owner 2026-12-19).
 */
import { useRouter } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  TextInput,
  View,
} from "react-native";

import {
  AppText,
  Button,
  Card,
  EmptyState,
  Icon,
  Notice,
  Screen,
  ScreenHeader,
} from "@/components/ui";
import { GlassButton } from "@/components/Glass";
import { HistoryGrid } from "@/features/history/HistoryTile";
import { setHistoryLayout, useHistoryLayout } from "@/features/history/layout-pref";
import { prefetchSource } from "@/features/history/media-source";
import { openHistoryMenu } from "@/features/history/menu";
import { setViewerQueue } from "@/features/history/viewer-queue";
import {
  playable,
  viewerQueue,
  visible,
  type HistoryRecord,
  type HistoryTab,
  type KindFilter,
} from "@/features/history/history-state";
import { history, useHistory } from "@/features/history/store";
import { unlockPrivateHistory, useLocks } from "@/lib/device-lock";
import { relativeTime } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

const TABS: { key: HistoryTab; label: string }[] = [
  { key: "recent", label: "Recent" },
  { key: "favorites", label: "Favourites" },
  { key: "failed", label: "Failed" },
  { key: "private", label: "Private" },
];
const KINDS: { key: KindFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "video", label: "Videos" },
  { key: "image", label: "Images" },
  { key: "audio", label: "Audio" },
];

function Chip({
  label,
  on,
  onPress,
  icon,
}: {
  label: string;
  on: boolean;
  onPress(): void;
  icon?: React.ComponentProps<typeof Icon>["name"];
}) {
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: on }}
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 5,
        paddingHorizontal: 14,
        height: 36,
        borderRadius: theme.radius.pill,
        backgroundColor: on ? theme.colors.text : theme.colors.surface,
        borderWidth: 1,
        borderColor: on ? theme.colors.text : theme.colors.border,
      }}
    >
      {icon ? (
        <Icon
          name={icon}
          size={14}
          color={on ? theme.colors.background : theme.colors.text}
        />
      ) : null}
      <AppText
        variant="bodyStrong"
        style={{
          fontSize: 14,
          color: on ? theme.colors.background : theme.colors.text,
        }}
      >
        {label}
      </AppText>
    </Pressable>
  );
}

function Row({
  r,
  onMenu,
  onPlay,
}: {
  r: HistoryRecord;
  onMenu(r: HistoryRecord): void;
  onPlay(r: HistoryRecord): void;
}) {
  const { theme } = useTheme();
  const canPlay = playable(r);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={canPlay ? `Play ${r.title || "Untitled"}` : `${r.title || "Untitled"}, more options`}
      onPress={() => (canPlay ? onPlay(r) : onMenu(r))}
      style={({ pressed }) => ({
        flexDirection: "row",
        gap: theme.spacing.md,
        alignItems: "center",
        paddingVertical: 10,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <View
        style={{
          width: 64,
          height: 80,
          borderRadius: theme.radius.md,
          backgroundColor: theme.colors.fill,
          overflow: "hidden",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {r.thumbnail ? (
          <>
            <Image
              source={{ uri: r.thumbnail }}
              style={{ width: "100%", height: "100%" }}
              accessibilityIgnoresInvertColors
            />
            {canPlay && r.kind !== "image" ? (
              <View pointerEvents="none" style={{ position: "absolute", width: 26, height: 26, borderRadius: 13, backgroundColor: theme.colors.onGradientSoft, alignItems: "center", justifyContent: "center" }}>
                <Icon name="play" size={14} color={theme.colors.onGradient} />
              </View>
            ) : null}
          </>
        ) : (
          <Icon
            name={
              r.kind === "audio"
                ? "musical-notes"
                : r.kind === "image"
                  ? "image"
                  : "film"
            }
            size={22}
            color={theme.colors.accentInk}
          />
        )}
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <AppText variant="bodyStrong" numberOfLines={2}>
          {r.title || "Untitled"}
        </AppText>
        <AppText variant="caption" tone="secondary" numberOfLines={1}>
          {[r.platformName, r.label, relativeTime(r.savedAt)]
            .filter(Boolean)
            .join(" · ")}
        </AppText>
        {r.status === "failed" ? (
          <AppText
            variant="caption"
            style={{ color: theme.colors.danger }}
            numberOfLines={2}
          >
            {r.error || "Didn't save"}
          </AppText>
        ) : null}
      </View>
      {r.favorite ? (
        <Icon name="heart" size={16} color={theme.colors.gradient[2]} />
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${r.title || "Untitled"}, more options`}
        onPress={() => onMenu(r)}
        hitSlop={10}
        style={{ padding: 4 }}
      >
        <Icon
          name="ellipsis-horizontal"
          size={18}
          color={theme.colors.textSecondary}
        />
      </Pressable>
    </Pressable>
  );
}

export default function HistoryScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const { items, ready } = useHistory();
  const [tab, setTab] = useState<HistoryTab>("recent");
  const [kind, setKind] = useState<KindFilter>("all");
  const [query, setQuery] = useState("");
  const [unlocked, setUnlocked] = useState(false);
  const [lockError, setLockError] = useState<string | null>(null);
  const layout = useHistoryLayout();

  const list = visible(items, { tab, kind, query });
  const count = (t: HistoryTab) =>
    visible(items, { tab: t, kind: "all", query: "" }).length;
  const { locks } = useLocks();
  // Settings › Face ID & passcode can turn this lock off; then Private opens straight away.
  const locked = tab === "private" && !unlocked && locks.privateHistory;

  async function unlock() {
    setLockError(null);
    const r = await unlockPrivateHistory();
    if (r === "ok") setUnlocked(true);
    else if (r === "failed") setLockError("Couldn't unlock Private. Try again.");
  }

  const menu = (r: HistoryRecord) => openHistoryMenu(r, router);
  // Play in the viewer, stepping through the list on screen (owner 2026-12-18: History plays, like the website's).
  const play = (r: HistoryRecord) => {
    const q = viewerQueue(list, r.id);
    setViewerQueue(r.id, q.ids);
    prefetchSource(r); // already being found while the viewer opens
    router.push({ pathname: "/history-view", params: { id: r.id } });
  };

  function confirmClear() {
    const inPrivate = tab === "private";
    Alert.alert(
      inPrivate ? "Clear Private?" : "Clear your history?",
      inPrivate
        ? "Everything in Private is removed from this phone. Your Photos aren't touched."
        : "Everything except Private is removed from this phone. Your Photos aren't touched.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Clear",
          style: "destructive",
          onPress: () =>
            inPrivate
              ? history.remove(items.filter((i) => i.private).map((i) => i.id))
              : history.clearAll(false),
        },
      ],
    );
  }

  return (
    <Screen edges={[]}>
      <ScreenHeader
        title="History"
        subtitle="Kept on this phone until you clear it."
        right={
          <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md }}>
            {list.length && !locked ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear all"
                onPress={confirmClear}
                hitSlop={8}
              >
                <AppText
                  variant="bodyStrong"
                  style={{ color: theme.colors.danger }}
                >
                  Clear all
                </AppText>
              </Pressable>
            ) : null}
            <GlassButton
              icon={layout === "grid" ? "list" : "grid-outline"}
              accessibilityLabel={layout === "grid" ? "Show as a list" : "Show as a grid"}
              onPress={() => setHistoryLayout(layout === "grid" ? "list" : "grid")}
            />
          </View>
        }
      />

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: theme.spacing.sm,
          minHeight: 48,
          paddingHorizontal: theme.spacing.lg,
          borderRadius: theme.radius.pill,
          backgroundColor: theme.colors.surface,
          borderWidth: 1,
          borderColor: theme.colors.border,
        }}
      >
        <Icon name="search" size={17} color={theme.colors.textSecondary} />
        <TextInput
          accessibilityLabel="Search your history"
          placeholder="Search your history"
          placeholderTextColor={theme.colors.textSecondary}
          value={query}
          onChangeText={setQuery}
          autoCorrect={false}
          style={{
            flex: 1,
            color: theme.colors.text,
            fontFamily: theme.typography.body.fontFamily,
            fontSize: 16,
            paddingVertical: 10,
          }}
        />
        {query ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            hitSlop={8}
            onPress={() => setQuery("")}
          >
            <Icon
              name="close-circle"
              size={18}
              color={theme.colors.textSecondary}
            />
          </Pressable>
        ) : null}
      </View>

      <View
        accessibilityRole="tablist"
        style={{
          flexDirection: "row",
          flexWrap: "wrap",
          gap: theme.spacing.sm,
        }}
      >
        {TABS.map((t) => {
          const n = count(t.key);
          return (
            <Chip
              key={t.key}
              icon={
                t.key === "private"
                  ? unlocked
                    ? "lock-open-outline"
                    : "lock-closed-outline"
                  : undefined
              }
              label={t.key === "private" || !n ? t.label : `${t.label} ${n}`}
              on={tab === t.key}
              onPress={() => setTab(t.key)}
            />
          );
        })}
      </View>
      {tab === "recent" ? (
        <View style={{ flexDirection: "row", gap: theme.spacing.lg }}>
          {KINDS.map((k) => (
            <Pressable
              key={k.key}
              accessibilityRole="button"
              accessibilityState={{ selected: kind === k.key }}
              onPress={() => setKind(k.key)}
              hitSlop={6}
            >
              <AppText
                variant="bodyStrong"
                tone={kind === k.key ? "primary" : "secondary"}
                style={{ fontSize: 14 }}
              >
                {k.label}
              </AppText>
            </Pressable>
          ))}
        </View>
      ) : null}

      {!ready ? (
        <ActivityIndicator
          style={{ marginTop: theme.spacing.xl }}
          color={theme.colors.textSecondary}
        />
      ) : locked ? (
        <Card>
          <EmptyState
            icon="lock-closed-outline"
            title="Private is locked"
            body="What you move to Private stays out of your other tabs. Unlock it with Face ID, Touch ID or your phone's passcode. You can change this in Settings › Face ID & passcode."
            tag={null}
            action={
              <Button
                label="Unlock Private"
                icon="lock-open-outline"
                onPress={() => void unlock()}
              />
            }
          />
          {lockError ? <Notice tone="error">{lockError}</Notice> : null}
        </Card>
      ) : list.length ? (
        layout === "grid" ? (
          <HistoryGrid items={list} onPress={(r) => (playable(r) ? play(r) : menu(r))} onMenu={menu} />
        ) : (
          <View>
            {list.map((r) => (
              <Row key={r.id} r={r} onMenu={menu} onPlay={play} />
            ))}
          </View>
        )
      ) : (
        <Card>
          <EmptyState
            icon={
              tab === "private"
                ? "lock-open-outline"
                : tab === "favorites"
                  ? "heart-outline"
                  : tab === "failed"
                    ? "checkmark-circle-outline"
                    : "time-outline"
            }
            title={
              query
                ? "No matches"
                : tab === "private"
                  ? "Nothing in Private"
                  : tab === "favorites"
                    ? "No favourites yet"
                    : tab === "failed"
                      ? "Nothing failed"
                      : "Nothing saved yet"
            }
            body={
              query
                ? `Nothing in this tab matches "${query.trim()}".`
                : tab === "private"
                  ? "Move something here from its menu (tap the dots on any item) to keep it out of your other tabs."
                  : tab === "favorites"
                    ? "Tap the dots on an item and choose Add to Favourites."
                    : tab === "failed"
                      ? "Saves that don't finish show up here so you can try them again."
                      : "What you save in Scan & Rewatch shows up here, newest first."
            }
            tag={null}
          />
        </Card>
      )}
    </Screen>
  );
}
