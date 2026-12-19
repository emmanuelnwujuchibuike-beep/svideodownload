/**
 * Frenz AI chat — the Frenz assistant (/api/assistant), free on every platform, the iPhone included. It answers
 * questions about Frenz. Asks before the first message (ai-consent.ts); every reply can be copied or reported, and
 * says it was made by AI. Frenz's prompt screen runs on the server before the model sees a message.
 */
import { FrenzsaveError, type AssistantTurn } from "@frenzsave/sdk";
import * as Clipboard from "expo-clipboard";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Platform, Pressable, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText, Icon } from "@/components/ui";
import { ensureAiConsent } from "@/features/ai/ai-consent";
import { openSupportEmail } from "@/features/links/leave";
import { MESSAGE_MAX, reportReplyUrl, STARTERS, turnsToSend } from "@/features/ai/assistant-rules";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

export default function AiChatScreen() {
  const { theme } = useTheme();
  const c = theme.colors;
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const headerHeight = Platform.OS === "ios" ? insets.top + 44 : 0;
  const params = useLocalSearchParams<{ prompt?: string }>();
  const [turns, setTurns] = useState<AssistantTurn[]>([]);
  const [draft, setDraft] = useState(() => (params.prompt ?? "").slice(0, MESSAGE_MAX));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = useRef<FlatList<AssistantTurn>>(null);

  const send = async (text: string) => {
    const said = text.trim();
    if (!said || busy) return;
    if (!(await ensureAiConsent(router))) return;
    const next: AssistantTurn[] = [...turns, { role: "user", content: said }];
    setTurns(next);
    setDraft("");
    setBusy(true);
    setError(null);
    try {
      const reply = await getApi().assistant(turnsToSend(next));
      setTurns((t) => [...t, { role: "assistant", content: reply }]);
    } catch (e) {
      setError(e instanceof FrenzsaveError && e.code !== "network" && e.code !== "timeout" ? e.message : "Frenz AI couldn't answer. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  const replyMenu = (reply: string) =>
    Alert.alert("Frenz AI reply", undefined, [
      { text: "Copy", onPress: () => void Clipboard.setStringAsync(reply) },
      { text: "Report", style: "destructive", onPress: () => void openSupportEmail(reportReplyUrl(reply)).then((ok) => !ok && Alert.alert("Couldn't open email", "Write to support@frenzsave.com.")) },
      { text: "Cancel", style: "cancel" },
    ]);

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.background }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <FlatList
        ref={list}
        data={turns}
        keyExtractor={(_, i) => String(i)}
        contentInsetAdjustmentBehavior="never"
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
        contentContainerStyle={{ paddingTop: headerHeight + theme.spacing.md, paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.md, gap: theme.spacing.sm, flexGrow: 1 }}
        ListHeaderComponent={
          <View style={{ gap: theme.spacing.sm, marginBottom: theme.spacing.md }}>
            <AppText variant="title">Ask Frenz AI</AppText>
            <AppText tone="secondary">{"Questions about Frenz, answered by AI. It's free, and it can make mistakes."}</AppText>
            {!turns.length ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: theme.spacing.sm }}>
                {STARTERS.map((q) => (
                  <Pressable key={q} accessibilityRole="button" onPress={() => void send(q)} style={({ pressed }) => ({ paddingVertical: 8, paddingHorizontal: 12, borderRadius: theme.radius.pill, backgroundColor: c.accentSoft, opacity: pressed ? 0.8 : 1 })}>
                    <AppText variant="callout" style={{ color: c.accentInk }}>
                      {q}
                    </AppText>
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
        }
        renderItem={({ item }) => {
          const mine = item.role === "user";
          return (
            <Pressable
              accessibilityRole={mine ? "text" : "button"}
              accessibilityHint={mine ? undefined : "Copy or report this reply"}
              disabled={mine}
              onLongPress={() => replyMenu(item.content)}
              onPress={() => replyMenu(item.content)}
              style={{ alignSelf: mine ? "flex-end" : "flex-start", maxWidth: "86%", padding: 12, borderRadius: 18, backgroundColor: mine ? c.accent : c.surface, borderWidth: mine ? 0 : 1, borderColor: c.border }}
            >
              <AppText style={{ color: mine ? c.onGradient : c.text }}>{item.content}</AppText>
              {!mine ? (
                <AppText variant="caption" tone="secondary" style={{ marginTop: 6 }}>
                  Made by AI · tap to copy or report
                </AppText>
              ) : null}
            </Pressable>
          );
        }}
        ListFooterComponent={
          busy ? (
            <View style={{ alignSelf: "flex-start", padding: 12 }}>
              <ActivityIndicator color={c.textSecondary} />
            </View>
          ) : error ? (
            <AppText tone="danger" style={{ marginTop: 4 }}>
              {error}
            </AppText>
          ) : undefined
        }
      />
      <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8, paddingHorizontal: theme.spacing.lg, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 10), borderTopWidth: 1, borderColor: c.border, backgroundColor: c.background }}>
        <TextInput
          value={draft}
          onChangeText={setDraft}
          maxLength={MESSAGE_MAX}
          multiline
          placeholder="Ask anything about Frenz"
          placeholderTextColor={c.textSecondary}
          accessibilityLabel="Message Frenz AI"
          style={{ flex: 1, maxHeight: 120, minHeight: 44, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12, borderRadius: 22, backgroundColor: c.surface, color: c.text, fontSize: 16 }}
        />
        <Pressable accessibilityRole="button" accessibilityLabel="Send" disabled={!draft.trim() || busy} onPress={() => void send(draft)} style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: c.accent, opacity: !draft.trim() || busy ? 0.5 : pressed ? 0.85 : 1 })}>
          <Icon name="arrow-up" size={20} color={c.onGradient} />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}
