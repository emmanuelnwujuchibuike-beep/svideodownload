/**
 * A chat thread, after design/Chat.dc.html: the lilac ground, 20 px bubbles (mine in
 * the blue → violet gradient, theirs white), one time per group, a day pill between
 * days, and a fill pill composer with a gradient send button.
 */
import type { ChatMessage } from "@frenzsave/sdk";
import { LinearGradient } from "expo-linear-gradient";
import { Stack, useLocalSearchParams } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Image, KeyboardAvoidingView, Platform, Pressable, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText, Avatar, Button, EmptyState, Icon } from "@/components/ui";
import { bubbleContent, dayLabel, type PendingMessage } from "@/features/chat/chat-state";
import { useThread } from "@/features/chat/use-chat";
import { clockTime } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

type Row =
  | { key: string; kind: "day"; label: string }
  | { key: string; kind: "message"; m: ChatMessage; showTime: boolean; tail: boolean }
  | { key: string; kind: "pending"; p: PendingMessage };

/** Rows newest-first (the list is inverted), with a day pill where the day changes and one time per group. */
function buildRows(messages: ChatMessage[], pending: PendingMessage[]): Row[] {
  const rows: Row[] = [];
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]!;
    const prev = messages[i - 1];
    const next = messages[i + 1];
    if (!prev || dayLabel(prev.createdAt) !== dayLabel(m.createdAt)) rows.push({ key: `day-${m.id}`, kind: "day", label: dayLabel(m.createdAt) });
    // A group = consecutive messages from the same side within 5 minutes; its last one carries the time and the tail.
    const lastOfGroup = !next || next.mine !== m.mine || new Date(next.createdAt).getTime() - new Date(m.createdAt).getTime() > 5 * 60_000;
    rows.push({ key: m.id, kind: "message", m, showTime: lastOfGroup, tail: lastOfGroup });
  }
  for (const p of pending) rows.push({ key: p.clientId, kind: "pending", p });
  return rows.reverse();
}

function Bubble({ mine, tail, children }: { mine: boolean; tail: boolean; children: React.ReactNode }) {
  const { theme } = useTheme();
  const shape = {
    borderRadius: 20,
    borderBottomRightRadius: mine && tail ? 6 : 20,
    borderBottomLeftRadius: !mine && tail ? 6 : 20,
    paddingHorizontal: 14,
    paddingVertical: 9,
    maxWidth: "80%" as const,
  };
  if (mine) {
    return (
      <LinearGradient colors={theme.colors.bubbleMine} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[shape, { alignSelf: "flex-end" }]}>
        {children}
      </LinearGradient>
    );
  }
  return <View style={[shape, { alignSelf: "flex-start", backgroundColor: theme.colors.bubbleTheirs, borderWidth: theme.scheme === "light" ? 1 : 0, borderColor: theme.colors.border }]}>{children}</View>;
}

function MessageBody({ m }: { m: ChatMessage }) {
  const { theme } = useTheme();
  const content = bubbleContent(m);
  const color = m.mine ? theme.colors.onGradient : theme.colors.text;
  const muted = m.mine ? theme.colors.onGradientMuted : theme.colors.textSecondary;
  if (content.kind === "deleted") {
    return (
      <AppText variant="callout" style={{ color: muted, fontStyle: "italic" }}>
        Message deleted
      </AppText>
    );
  }
  if (content.kind === "images") {
    return (
      <View style={{ gap: 6 }}>
        {content.urls.slice(0, 4).map((u) => (
          <Image key={u} source={{ uri: u }} accessibilityLabel="Photo" style={{ width: 220, height: 220, borderRadius: 14, backgroundColor: theme.colors.fill }} resizeMode="cover" />
        ))}
        {content.caption ? (
          <AppText variant="body" style={{ color }}>
            {content.caption}
          </AppText>
        ) : null}
      </View>
    );
  }
  if (content.kind === "label") {
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon name={content.icon} size={16} color={muted} />
        <AppText variant="callout" style={{ color, flexShrink: 1 }}>
          {content.text}
        </AppText>
      </View>
    );
  }
  return (
    <AppText variant="body" style={{ color }}>
      {content.text}
      {m.editedAt ? <AppText variant="caption" style={{ color: muted }}>{"  edited"}</AppText> : null}
    </AppText>
  );
}

export default function ChatScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  // The solid bar's height: the keyboard must lift the composer by exactly the space above the screen.
  const headerHeight = insets.top + 44;
  const params = useLocalSearchParams<{ id: string; title?: string; avatar?: string; verified?: string; handle?: string; group?: string }>();
  const id = String(params.id);
  const thread = useThread(id);
  const [text, setText] = useState("");
  const rows = useMemo(() => buildRows(thread.messages, thread.pending), [thread.messages, thread.pending]);

  const send = () => {
    const t = text;
    if (!t.trim()) return;
    setText("");
    void thread.send(t);
  };

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.chatGround }}>
      <Stack.Screen
        options={{
          // An inverted message list can't scroll under a see-through bar, so this one bar is solid in the chat's own colour.
          // On iOS 26 the back button still draws as Liquid Glass.
          headerTransparent: false,
          headerBlurEffect: undefined,
          headerStyle: { backgroundColor: theme.colors.chatGround },
          headerTitle: () => (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Avatar uri={params.avatar || null} size={32} ring={false} label={`${params.title ?? "Chat"} photo`} />
              <View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <AppText variant="heading" numberOfLines={1} style={{ maxWidth: 200 }}>
                    {params.title ?? "Chat"}
                  </AppText>
                  {params.verified ? <Icon name="checkmark-circle" size={14} color={theme.colors.brand} /> : null}
                </View>
                {params.handle ? (
                  <AppText variant="caption" tone="secondary">
                    @{params.handle}
                  </AppText>
                ) : null}
              </View>
            </View>
          ),
        }}
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={Platform.OS === "ios" ? headerHeight : 0}>
        {thread.status === "loading" ? (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
            <ActivityIndicator color={theme.colors.textSecondary} />
          </View>
        ) : thread.status === "error" ? (
          <View style={{ flex: 1, justifyContent: "center", padding: theme.spacing.lg }}>
            <EmptyState icon="cloud-offline-outline" title="Can't open this chat" body="Check your connection and try again." tag={null} action={<Button label="Try again" variant="outline" icon="refresh" onPress={() => void thread.reload()} />} />
          </View>
        ) : (
          <FlatList
            inverted
            data={rows}
            keyExtractor={(r) => r.key}
            keyboardDismissMode="interactive"
            contentContainerStyle={{ paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.md, gap: 4 }}
            ListEmptyComponent={
              <View style={{ transform: [{ scaleY: -1 }] }}>
                <EmptyState icon="hand-left-outline" title="Say hello" body="Messages you send here also appear on frenzsave.com." tag={null} />
              </View>
            }
            renderItem={({ item }) => {
              if (item.kind === "day") {
                return (
                  <View style={{ alignSelf: "center", backgroundColor: theme.colors.surface, borderRadius: theme.radius.pill, paddingHorizontal: 12, paddingVertical: 4, marginVertical: theme.spacing.sm }}>
                    <AppText variant="caption" tone="secondary">
                      {item.label}
                    </AppText>
                  </View>
                );
              }
              if (item.kind === "pending") {
                const failed = item.p.state === "failed";
                return (
                  <Pressable accessibilityRole={failed ? "button" : undefined} accessibilityLabel={failed ? "Not sent. Tap to try again." : "Sending"} disabled={!failed} onPress={() => void thread.retry(item.p)} style={{ gap: 2, marginTop: 4 }}>
                    <View style={{ opacity: failed ? 0.6 : 0.85 }}>
                      <Bubble mine tail>
                        <AppText variant="body" style={{ color: theme.colors.onGradient }}>
                          {item.p.body}
                        </AppText>
                      </Bubble>
                    </View>
                    <AppText variant="caption" tone={failed ? "danger" : "secondary"} style={{ alignSelf: "flex-end" }}>
                      {failed ? "Not sent · Tap to retry" : "Sending…"}
                    </AppText>
                  </Pressable>
                );
              }
              const m = item.m;
              return (
                <View style={{ gap: 2, marginTop: 2 }}>
                  <Bubble mine={m.mine} tail={item.tail}>
                    <MessageBody m={m} />
                  </Bubble>
                  {m.reactions.length ? (
                    <AppText variant="caption" style={{ alignSelf: m.mine ? "flex-end" : "flex-start" }}>
                      {m.reactions.map((r) => `${r.emoji}${r.count > 1 ? ` ${r.count}` : ""}`).join("  ")}
                    </AppText>
                  ) : null}
                  {item.showTime ? (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 3, alignSelf: m.mine ? "flex-end" : "flex-start", marginBottom: 6 }}>
                      <AppText variant="caption" tone="secondary">
                        {clockTime(m.createdAt)}
                      </AppText>
                      {m.mine && !params.group ? <Icon name={m.readAt ? "checkmark-done" : m.deliveredAt ? "checkmark-done" : "checkmark"} size={14} color={m.readAt ? theme.colors.brand : theme.colors.textSecondary} /> : null}
                    </View>
                  ) : null}
                </View>
              );
            }}
          />
        )}

        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: theme.spacing.sm, paddingHorizontal: theme.spacing.md, paddingTop: theme.spacing.sm, paddingBottom: Math.max(insets.bottom, theme.spacing.sm), backgroundColor: theme.colors.chatGround }}>
          <TextInput
            accessibilityLabel="Message"
            placeholder="Message"
            placeholderTextColor={theme.colors.textSecondary}
            value={text}
            onChangeText={setText}
            multiline
            maxLength={2800}
            style={{
              flex: 1,
              minHeight: 46,
              maxHeight: 140,
              backgroundColor: theme.colors.surface,
              borderRadius: 23,
              paddingHorizontal: theme.spacing.lg,
              paddingTop: 12,
              paddingBottom: 12,
              color: theme.colors.text,
              fontFamily: theme.typography.body.fontFamily,
              fontSize: 16,
              borderWidth: 1,
              borderColor: theme.colors.border,
            }}
          />
          <Pressable accessibilityRole="button" accessibilityLabel="Send" disabled={!text.trim()} onPress={send} style={({ pressed }) => ({ opacity: text.trim() ? 1 : 0.45, transform: [{ scale: pressed ? 0.92 : 1 }] })}>
            <LinearGradient colors={theme.colors.gradientButton} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center" }}>
              <Icon name="arrow-up" size={22} color={theme.colors.onGradient} />
            </LinearGradient>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}
