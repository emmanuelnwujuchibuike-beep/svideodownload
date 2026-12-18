/**
 * A group's photo, name and "Only admins can send" — the top of the Members sheet. Owners and admins change them
 * (the server re-checks: PATCH /api/conversations/[id]); everyone else sees the photo and name.
 */
import type { ChatSettings } from "@frenzsave/sdk";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, Image, Pressable, TextInput, View } from "react-native";

import { SwitchRow } from "@/components/forms";
import { AppText, Icon } from "@/components/ui";
import { pickMedia, uploadFile } from "@/features/create/upload";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

import { attachProblem } from "./attach-rules";
import { ADMINS_ONLY_NOTE } from "./options-spec";

const TITLE_MAX = 80;

export function GroupSettings({ conversationId, canManage, onSettings }: { conversationId: string; canManage: boolean; onSettings?(s: ChatSettings): void }) {
  const { theme } = useTheme();
  const [s, setS] = useState<ChatSettings | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<null | "photo" | "name" | "send">(null);

  useEffect(() => {
    const ctl = new AbortController();
    getApi()
      .chatSettings(conversationId, ctl.signal)
      .then(
        (v) => (setS(v), setName(v.title ?? "")),
        () => undefined,
      );
    return () => ctl.abort();
  }, [conversationId]);

  if (!s) return null;

  const apply = async (patch: Partial<Pick<ChatSettings, "title" | "avatarUrl" | "onlyAdminsCanSend">>, what: "photo" | "name" | "send", failText: string) => {
    const before = s;
    const next = { ...s, ...patch };
    setS(next);
    setBusy(what);
    try {
      await getApi().saveChatSettings(conversationId, patch as { title?: string; avatarUrl?: string | null; onlyAdminsCanSend?: boolean });
      onSettings?.(next);
    } catch (e) {
      setS(before);
      Alert.alert(failText, e instanceof Error && e.message ? e.message : "Try again.");
    } finally {
      setBusy(null);
    }
  };

  const pickPhoto = async () => {
    try {
      const f = (await pickMedia({ source: "library", filter: "image", max: 1 }))?.[0];
      if (!f) return;
      const problem = attachProblem(f.mime, f.sizeBytes);
      if (problem) return Alert.alert("Can't use this picture", problem);
      setBusy("photo");
      const url = await uploadFile(f.uri, f.mime, "image", undefined, f.sizeBytes);
      await apply({ avatarUrl: url }, "photo", "Photo not saved");
    } catch (e) {
      setBusy(null);
      Alert.alert("Photo not saved", e instanceof Error && e.message ? e.message : "Try again.");
    }
  };

  const photoMenu = () =>
    s.avatarUrl
      ? Alert.alert("Group photo", undefined, [
          { text: "Choose a new photo", onPress: () => void pickPhoto() },
          { text: "Remove photo", style: "destructive", onPress: () => void apply({ avatarUrl: null }, "photo", "Not removed") },
          { text: "Cancel", style: "cancel" },
        ])
      : void pickPhoto();

  const clean = name.trim();
  const nameChanged = clean.length > 0 && clean !== (s.title ?? "");

  return (
    <View style={{ paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.md, gap: theme.spacing.md }}>
      <View style={{ alignItems: "center", gap: theme.spacing.sm }}>
        <Pressable accessibilityRole="button" accessibilityLabel={canManage ? "Change the group photo" : "Group photo"} disabled={!canManage || busy !== null} onPress={photoMenu} style={{ width: 84, height: 84, borderRadius: 42, overflow: "hidden", backgroundColor: theme.colors.accentSoft, alignItems: "center", justifyContent: "center" }}>
          {s.avatarUrl ? <Image source={{ uri: s.avatarUrl }} style={{ width: 84, height: 84 }} /> : <Icon name="people" size={34} color={theme.colors.accentInk} />}
          {busy === "photo" ? (
            <View style={{ position: "absolute", inset: 0, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.mediaScrim }}>
              <ActivityIndicator color={theme.colors.onMedia} />
            </View>
          ) : null}
        </Pressable>
        {canManage ? (
          <AppText variant="caption" tone="accent">
            {s.avatarUrl ? "Change photo" : "Add a group photo"}
          </AppText>
        ) : null}
      </View>

      {canManage ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
          <TextInput
            value={name}
            onChangeText={setName}
            maxLength={TITLE_MAX}
            placeholder="Group name"
            placeholderTextColor={theme.colors.textSecondary}
            accessibilityLabel="Group name"
            returnKeyType="done"
            onSubmitEditing={() => nameChanged && void apply({ title: clean }, "name", "Not renamed")}
            style={{ flex: 1, height: 44, borderRadius: 12, paddingHorizontal: 12, backgroundColor: theme.colors.fill, color: theme.colors.text, fontSize: 16 }}
          />
          {nameChanged ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Save the group name" disabled={busy !== null} onPress={() => void apply({ title: clean }, "name", "Not renamed")} style={({ pressed }) => ({ height: 44, paddingHorizontal: 16, borderRadius: 22, backgroundColor: theme.colors.brand, alignItems: "center", justifyContent: "center", opacity: pressed ? 0.85 : 1 })}>
              <AppText variant="bodyStrong" style={{ color: theme.colors.onGradient }}>
                Save
              </AppText>
            </Pressable>
          ) : null}
        </View>
      ) : (
        <AppText variant="heading" style={{ textAlign: "center" }}>
          {s.title ?? "Group"}
        </AppText>
      )}

      {canManage ? (
        <SwitchRow
          title="Only admins can send"
          detail="Members can read and react, but only admins and the owner can write."
          value={s.onlyAdminsCanSend}
          disabled={busy !== null}
          onChange={(v) => void apply({ onlyAdminsCanSend: v }, "send", "Not changed")}
          last
        />
      ) : s.onlyAdminsCanSend ? (
        <AppText variant="caption" tone="secondary" style={{ textAlign: "center" }}>
          {ADMINS_ONLY_NOTE}
        </AppText>
      ) : null}
    </View>
  );
}
