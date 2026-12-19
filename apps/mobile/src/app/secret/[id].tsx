/**
 * A Secret Chat (website: messages/secret/[id], secret-chat-room.tsx): end-to-end encrypted text between two people.
 * It opens only after Face ID / the passcode (Security → Secret chats). Each message is sealed on this phone with the
 * key the two of you share (features/secret/secret-crypto.ts, the website's exact scheme); the server only stores
 * ciphertext. Text only, no edits — the server's own rules for Secret Chats.
 */
import type { ChatMessage } from "@frenzsave/sdk";
import * as Clipboard from "expo-clipboard";
import { LinearGradient } from "expo-linear-gradient";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Platform, Pressable, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/auth/AuthProvider";
import { GlassSurface } from "@/components/Glass";
import { AppText, Avatar, Button, EmptyState, Icon } from "@/components/ui";
import { dayLabel } from "@/features/chat/chat-state";
import { useThread } from "@/features/chat/use-chat";
import { checkIdentity, claimSecretChats, newNonce } from "@/features/secret/identity";
import { MOVE_BODY, MOVE_TITLE, type IdentityState } from "@/features/secret/identity-rules";
import { open, seal, sharedKey } from "@/features/secret/secret-crypto";
import { getApi } from "@/lib/api";
import { unlockSecretChats } from "@/lib/device-lock";
import { clockTime } from "@/lib/format";
import { avoidOffset, composerBottom } from "@/components/keyboard-space";
import { useKeyboardUp } from "@/components/useKeyboardUp";
import { useTheme } from "@/theme/ThemeProvider";

type Gate =
  | { step: "unlocking" }
  | { step: "checking" }
  | { step: "move"; state: Extract<IdentityState, "elsewhere" | "replaced"> }
  | { step: "no-key" }
  | { step: "ready"; key: Uint8Array }
  | { step: "error"; message: string };

export default function SecretChatScreen() {
  const { theme } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const keyboardUp = useKeyboardUp();
  const auth = useAuth();
  const userId = auth.session?.user.id ?? null;
  const params = useLocalSearchParams<{ id: string; title?: string; avatar?: string; handle?: string; other?: string }>();
  const id = String(params.id);
  const [gate, setGate] = useState<Gate>({ step: "unlocking" });
  const [nonce, setNonce] = useState(0);
  const [text, setText] = useState("");

  // 1. the lock, then 2. this phone's key, then 3. the other person's key → the key you share
  useEffect(() => {
    if (!userId) return;
    let live = true;
    (async () => {
      if (gate.step === "unlocking") {
        const res = await unlockSecretChats();
        if (!live) return;
        if (res !== "ok") return router.back();
        setGate({ step: "checking" });
        return;
      }
      if (gate.step !== "checking") return;
      try {
        let { state, secret } = await checkIdentity(userId);
        if (state === "new") {
          secret = await claimSecretChats(userId);
          state = "ready";
        }
        if (!live) return;
        if (state !== "ready" || !secret) return setGate({ step: "move", state: state as "elsewhere" | "replaced" });
        const otherId = params.other || (await getApi().chatSettings(id)).other?.id;
        const theirs = otherId ? await getApi().secretPublicKey(otherId) : null;
        if (!live) return;
        if (!theirs) return setGate({ step: "no-key" });
        setGate({ step: "ready", key: sharedKey(secret, theirs) });
      } catch {
        if (live) setGate({ step: "error", message: "Couldn't open this Secret Chat. Check your connection and try again." });
      }
    })();
    return () => {
      live = false;
    };
    // re-runs when the step or a retry changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gate.step, nonce, userId]);

  const key = gate.step === "ready" ? gate.key : null;
  const thread = useThread(id, { seal: key ? (t) => seal(key, t, newNonce()) : undefined });
  const shown = useMemo(
    () =>
      [...thread.messages].reverse().map((m) => ({
        m,
        text: m.deletedAt ? null : key && m.encryptionIv ? open(key, { body: m.body, iv: m.encryptionIv }) : m.encryptionIv ? null : m.body,
      })),
    [thread.messages, key],
  );

  const send = () => {
    const t = text.trim();
    if (!t || !key) return;
    setText("");
    void thread.send(t);
  };

  const onLong = (m: ChatMessage, plain: string | null) =>
    Alert.alert("Message", undefined, [
      ...(plain ? [{ text: "Copy", onPress: () => void Clipboard.setStringAsync(plain) }] : []),
      ...(m.mine && !m.deletedAt ? [{ text: "Unsend", style: "destructive" as const, onPress: () => void thread.actions.unsend(m) }] : []),
      { text: "Cancel", style: "cancel" as const },
    ]);

  const header = (
    <Stack.Screen
      options={{
        headerTransparent: false,
        headerStyle: { backgroundColor: theme.colors.chatGround },
        headerTitle: () => (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Avatar uri={params.avatar || null} handle={params.handle} size={32} ring={false} label={`${params.title ?? "Secret chat"} photo`} />
            <View>
              <AppText variant="heading" numberOfLines={1} style={{ maxWidth: 190 }}>
                {params.title ?? "Secret chat"}
              </AppText>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                <Icon name="lock-closed" size={11} color={theme.colors.accentInk} />
                <AppText variant="caption" tone="accent">
                  End-to-end encrypted
                </AppText>
              </View>
            </View>
          </View>
        ),
      }}
    />
  );

  if (gate.step !== "ready") {
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.chatGround, justifyContent: "center", padding: theme.spacing.lg }}>
        {header}
        {gate.step === "unlocking" || gate.step === "checking" ? (
          <ActivityIndicator color={theme.colors.textSecondary} />
        ) : gate.step === "move" ? (
          <EmptyState
            icon="phone-portrait-outline"
            title={MOVE_TITLE}
            body={MOVE_BODY}
            tag={null}
            action={
              <View style={{ gap: theme.spacing.sm, alignSelf: "stretch" }}>
                <Button
                  label="Use on this phone"
                  icon="lock-closed"
                  onPress={() =>
                    void claimSecretChats(userId!).then(
                      () => setGate({ step: "checking" }),
                      () => Alert.alert("Not moved", "Check your connection and try again."),
                    )
                  }
                />
                <Button label="Not now" variant="outline" onPress={() => router.back()} />
              </View>
            }
          />
        ) : gate.step === "no-key" ? (
          <EmptyState icon="key-outline" title="Not set up yet" body={`${params.title ?? "They"} hasn't set up Secret Chats yet. Messages can be sent once they open Secret Chats on frenzsave.com or the app.`} tag={null} />
        ) : (
          <EmptyState icon="cloud-offline-outline" title="Can't open this chat" body={gate.message} tag={null} action={<Button label="Try again" variant="outline" icon="refresh" onPress={() => (setNonce((n) => n + 1), setGate({ step: "checking" }))} />} />
        )}
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.chatGround }}>
      {header}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={Platform.OS === "ios" ? avoidOffset({ headerHeight: insets.top + 44, headerSeeThrough: false }) : 0}>
        <FlatList
          inverted
          data={[...thread.pending.map((p) => ({ key: p.clientId, pending: p })).reverse(), ...shown.map((x) => ({ key: x.m.id, row: x }))]}
          keyExtractor={(r) => r.key}
          contentContainerStyle={{ padding: theme.spacing.md, gap: 6 }}
          ListEmptyComponent={
            <View style={{ transform: [{ scaleY: -1 }] }}>
              <EmptyState icon="lock-closed-outline" title="Secret Chat" body="Messages here are end-to-end encrypted. Only the two of you can read them — not even Frenz." tag={null} />
            </View>
          }
          renderItem={({ item, index }) => {
            if ("pending" in item && item.pending) {
              const p = item.pending;
              return (
                <Pressable disabled={p.state !== "failed"} onPress={() => void thread.retry(p)} style={{ alignSelf: "flex-end", maxWidth: "80%", opacity: p.state === "failed" ? 0.6 : 0.85 }}>
                  <LinearGradient colors={theme.colors.bubbleMine} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9 }}>
                    <AppText variant="body" style={{ color: theme.colors.onGradient }}>
                      {p.body}
                    </AppText>
                  </LinearGradient>
                  <AppText variant="caption" tone={p.state === "failed" ? "danger" : "secondary"} style={{ alignSelf: "flex-end" }}>
                    {p.state === "failed" ? "Not sent · Tap to retry" : "Sending…"}
                  </AppText>
                </Pressable>
              );
            }
            if (!("row" in item) || !item.row) return null;
            const { m, text: plain } = item.row;
            const older = shown[shown.findIndex((x) => x.m.id === m.id) + 1];
            const newDay = !older || dayLabel(older.m.createdAt) !== dayLabel(m.createdAt);
            const ink = m.mine ? theme.colors.onGradient : theme.colors.text;
            const body = m.deletedAt ? (
              <AppText variant="callout" style={{ color: m.mine ? theme.colors.onGradientMuted : theme.colors.textSecondary, fontStyle: "italic" }}>
                Message deleted
              </AppText>
            ) : plain === null ? (
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Icon name="warning-outline" size={15} color={m.mine ? theme.colors.onGradientMuted : theme.colors.textSecondary} />
                <AppText variant="callout" style={{ color: m.mine ? theme.colors.onGradientMuted : theme.colors.textSecondary }}>
                  Can&apos;t decrypt on this device
                </AppText>
              </View>
            ) : (
              <AppText variant="body" style={{ color: ink }}>
                {plain}
              </AppText>
            );
            return (
              <View key={`${m.id}-${index}`}>
                {newDay ? (
                  <AppText variant="caption" tone="secondary" style={{ alignSelf: "center", marginVertical: theme.spacing.sm }}>
                    {dayLabel(m.createdAt)}
                  </AppText>
                ) : null}
                <Pressable onLongPress={() => onLong(m, plain)} delayLongPress={300} style={{ alignSelf: m.mine ? "flex-end" : "flex-start", maxWidth: "80%" }}>
                  {m.mine ? (
                    <LinearGradient colors={theme.colors.bubbleMine} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9 }}>
                      {body}
                    </LinearGradient>
                  ) : (
                    <View style={{ borderRadius: 20, paddingHorizontal: 14, paddingVertical: 9, backgroundColor: theme.colors.bubbleTheirs, borderWidth: theme.scheme === "light" ? 1 : 0, borderColor: theme.colors.border }}>{body}</View>
                  )}
                  <AppText variant="caption" tone="secondary" style={{ alignSelf: m.mine ? "flex-end" : "flex-start", marginTop: 2 }}>
                    {clockTime(m.createdAt)}
                  </AppText>
                </Pressable>
              </View>
            );
          }}
        />
        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: theme.spacing.sm, paddingHorizontal: theme.spacing.md, paddingTop: theme.spacing.sm, paddingBottom: composerBottom(insets.bottom, keyboardUp, theme.spacing.sm) }}>
          <GlassSurface style={{ flex: 1, borderRadius: 23 }}>
            <TextInput
              accessibilityLabel="Encrypted message"
              placeholder="Encrypted message…"
              placeholderTextColor={theme.colors.textSecondary}
              value={text}
              onChangeText={setText}
              multiline
              maxLength={2000}
              style={{ minHeight: 46, maxHeight: 140, paddingHorizontal: theme.spacing.lg, paddingTop: 12, paddingBottom: 12, color: theme.colors.text, fontFamily: theme.typography.body.fontFamily, fontSize: 16 }}
            />
          </GlassSurface>
          <Pressable accessibilityRole="button" accessibilityLabel="Send encrypted" disabled={!text.trim()} onPress={send} style={({ pressed }) => ({ opacity: text.trim() ? 1 : 0.45, transform: [{ scale: pressed ? 0.92 : 1 }] })}>
            <LinearGradient colors={theme.colors.gradientButton} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center" }}>
              <Icon name="lock-closed" size={19} color={theme.colors.onGradient} />
            </LinearGradient>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}
