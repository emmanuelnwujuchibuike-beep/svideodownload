/**
 * The chat's options sheet — the app's version of the website's "…" menu (features/social/thread-options-sheet.tsx):
 * the person, Send a gift, the chat's theme (shared by both people), disappearing messages, search, starred, mute,
 * members (groups), and for a direct chat Block, Report and Delete conversation. Every setting is the server's.
 */
import { CHAT_THEMES, type ChatSettings, type ChatTheme } from "@frenzsave/sdk";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, View } from "react-native";

import { Sheet, SheetRow } from "@/components/Sheet";
import { AppText, Avatar, Icon, type IconName } from "@/components/ui";
import { getApi } from "@/lib/api";
import { choose } from "@/lib/choose";
import { useTheme } from "@/theme/ThemeProvider";

import { DISAPPEAR_CHOICES, disappearLabel, REPORT_REASONS } from "./options-spec";
import { WallpaperPicker } from "./WallpaperPicker";

function errText(e: unknown, fallback: string) {
  return e instanceof Error && e.message ? e.message : fallback;
}

export function ChatOptionsSheet({
  visible,
  conversationId,
  muted,
  onClose,
  onSettings,
  onSearch,
  onStarred,
  onMedia,
  onMembers,
  onToggleMute,
  onGift,
  onProfile,
  onGone,
  myWallpaper,
  onMyWallpaper,
}: {
  /** Your own ("Only you") wallpaper for this chat, and where a change to it goes. */
  myWallpaper: string | null;
  onMyWallpaper(url: string | null): void;
  visible: boolean;
  conversationId: string;
  muted: boolean;
  onClose(): void;
  /** The sheet read or changed the chat's settings (the room repaints its theme). */
  onSettings(s: ChatSettings): void;
  onSearch(): void;
  onStarred(): void;
  /** Open "Media, links & files" (not for a Secret Chat: its files stay sealed in the chat). */
  onMedia?(): void;
  onMembers?(): void;
  onToggleMute(): void;
  onGift?(): void;
  onProfile?(handle: string): void;
  /** The chat was deleted from the inbox or the person blocked: leave the room. */
  onGone(): void;
}) {
  const { theme } = useTheme();
  const [s, setS] = useState<ChatSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!visible) return;
    const ctl = new AbortController();
    getApi()
      .chatSettings(conversationId, ctl.signal)
      .then(
        (v) => {
          setError(null);
          setS(v);
          onSettings(v);
        },
        (e: unknown) => !ctl.signal.aborted && setError(errText(e, "Couldn't load this chat's settings.")),
      );
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reload on open only
  }, [visible, conversationId]);

  const save = async (patch: { theme?: ChatTheme | null; disappearAfterSeconds?: number | null }) => {
    if (!s || busy) return;
    const before = s;
    const next = { ...s, ...patch } as ChatSettings;
    setS(next);
    onSettings(next);
    setBusy(true);
    try {
      await getApi().saveChatSettings(conversationId, patch);
    } catch (e) {
      setS(before);
      onSettings(before);
      Alert.alert("Not saved", errText(e, "That change didn't save. Try again."));
    } finally {
      setBusy(false);
    }
  };

  const isGroup = s?.type === "group";
  const canChangeTimer = !!s && (!isGroup || s.viewerRole === "owner" || s.viewerRole === "admin");
  const other = s?.other ?? null;

  const block = () =>
    other &&
    Alert.alert(`Block ${other.displayName}?`, "They won't be able to message you or see your profile. You can unblock them in Settings.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Block",
        style: "destructive",
        onPress: () =>
          void getApi()
            .block(other.id)
            .then(
              () => (onClose(), onGone()),
              (e: unknown) => Alert.alert("Not blocked", errText(e, "Try again.")),
            ),
      },
    ]);

  const report = () =>
    other &&
    choose(
      `Report ${other.displayName}`,
      REPORT_REASONS.map((reason) => ({
        label: reason,
        run: () =>
          void getApi()
            .report("user", other.id, reason)
            .then(
              () => Alert.alert("Reported", "Thanks — our team will review it."),
              (e: unknown) => Alert.alert("Not sent", errText(e, "Try again.")),
            ),
      })),
    );

  const remove = () =>
    Alert.alert("Delete this conversation?", "It comes back if there's new activity.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () =>
          void getApi()
            .setChatPrefs(conversationId, { hidden: true })
            .then(
              () => (onClose(), onGone()),
              (e: unknown) => Alert.alert("Not deleted", errText(e, "Try again.")),
            ),
      },
    ]);

  const row = (icon: IconName, label: string, run: () => void, danger?: boolean, right?: React.ReactNode) => (
    <SheetRow key={label} icon={<Icon name={icon} size={21} color={danger ? theme.colors.danger : theme.colors.text} />} label={label} danger={danger} right={right} onPress={run} />
  );
  const after = (run: () => void) => () => {
    onClose();
    setTimeout(run, 300);
  };

  return (
    <Sheet visible={visible} onClose={onClose} tall>
      {!s ? (
        <View style={{ padding: theme.spacing.xl, alignItems: "center", gap: theme.spacing.sm }}>
          {error ? <AppText tone="secondary">{error}</AppText> : <ActivityIndicator color={theme.colors.textSecondary} />}
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ paddingBottom: theme.spacing.lg }}>
          {other ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`View ${other.displayName}'s profile`}
              disabled={!onProfile}
              onPress={after(() => onProfile?.(other.handle))}
              style={{ alignItems: "center", gap: 4, paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.md }}
            >
              <Avatar uri={other.avatarUrl} size={72} ring={false} label={`${other.displayName}'s photo`} />
              <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                <AppText variant="heading">{other.displayName}</AppText>
                {other.isVerified ? <Icon name="checkmark-circle" size={16} color={theme.colors.brand} /> : null}
              </View>
              <AppText variant="caption" tone="secondary">
                @{other.handle}
                {onProfile ? " · View profile" : ""}
              </AppText>
            </Pressable>
          ) : null}

          {onGift ? (
            <View style={{ paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.md }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Send a gift"
                onPress={after(onGift)}
                style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, height: 48, borderRadius: theme.radius.pill, backgroundColor: theme.colors.accentSoft, opacity: pressed ? 0.85 : 1 })}
              >
                <Icon name="gift" size={20} color={theme.colors.accentInk} />
                <AppText variant="bodyStrong" tone="accent">
                  Send a gift
                </AppText>
              </Pressable>
            </View>
          ) : null}

          <AppText variant="caption" tone="secondary" style={{ paddingHorizontal: theme.spacing.lg, marginTop: theme.spacing.sm }}>
            Theme · both of you see it
          </AppText>
          <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.md }}>
            {([null, ...CHAT_THEMES] as (ChatTheme | null)[]).map((t) => {
              const on = (s.theme ?? null) === t;
              return (
                <Pressable
                  key={t ?? "default"}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={t ? `${t} theme` : "Default theme"}
                  disabled={busy}
                  onPress={() => void save({ theme: t })}
                  style={{ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", borderWidth: on ? 3 : 1, borderColor: on ? theme.colors.accentInk : theme.colors.border, backgroundColor: t ? theme.colors.chatSwatch[t] : theme.colors.chatGround }}
                >
                  {on ? <Icon name="checkmark" size={18} color={t ? theme.colors.onGradient : theme.colors.text} /> : null}
                </Pressable>
              );
            })}
          </View>

          {s.type !== "secret" ? (
            <WallpaperPicker
              conversationId={conversationId}
              shared={s.wallpaperUrl}
              mine={myWallpaper}
              onChange={(next) => {
                if (next.shared !== s.wallpaperUrl) {
                  const updated = { ...s, wallpaperUrl: next.shared };
                  setS(updated);
                  onSettings(updated);
                }
                if (next.mine !== myWallpaper) onMyWallpaper(next.mine);
              }}
            />
          ) : null}

          {canChangeTimer ? (
            <>
              <AppText variant="caption" tone="secondary" style={{ paddingHorizontal: theme.spacing.lg }}>
                Disappearing messages · {disappearLabel(s.disappearAfterSeconds)}
              </AppText>
              <View accessibilityRole="radiogroup" style={{ flexDirection: "row", gap: 2, marginHorizontal: theme.spacing.lg, marginVertical: theme.spacing.md, padding: 3, borderRadius: 12, backgroundColor: theme.colors.fill }}>
                {DISAPPEAR_CHOICES.map((c) => {
                  const on = s.disappearAfterSeconds === c.seconds;
                  return (
                    <Pressable
                      key={c.label}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      accessibilityLabel={`Disappearing messages: ${c.label}`}
                      disabled={busy}
                      onPress={() => void save({ disappearAfterSeconds: c.seconds })}
                      style={{ flex: 1, height: 36, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: on ? theme.colors.background : theme.colors.transparent }}
                    >
                      <AppText variant="caption" style={{ fontWeight: on ? "700" : "500" }}>
                        {c.label}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>
            </>
          ) : null}

          {onMedia && s.type !== "secret" ? row("images-outline", "Media, links & files", after(onMedia)) : null}
          {row("search", "Search in chat", after(onSearch))}
          {row("star-outline", "Starred messages", after(onStarred))}
          {row(muted ? "notifications-outline" : "notifications-off-outline", muted ? "Unmute notifications" : "Mute notifications", () => (onClose(), onToggleMute()))}
          {isGroup && onMembers ? row("people-outline", "Members", after(onMembers)) : null}
          {other ? row("ban-outline", "Block", after(block), true) : null}
          {other ? row("flag-outline", "Report", after(report), true) : null}
          {row("trash-outline", "Delete conversation", after(remove), true)}
        </ScrollView>
      )}
    </Sheet>
  );
}
