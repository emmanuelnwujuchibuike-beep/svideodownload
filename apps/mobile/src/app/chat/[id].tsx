/**
 * A chat thread, after design/Chat.dc.html: the lilac ground, 20 px bubbles (mine in
 * the blue → violet gradient, theirs white), one time per group, a day pill between
 * days, and a fill pill composer with a gradient send button.
 *
 * What the website's chat room does, the app does here: long-press a message to react,
 * reply, copy, edit, pin, star, forward or unsend it; tap a reaction to add or move yours;
 * replies quote what they answer; polls vote in place; "… is typing" and Online show live;
 * the ⋯ menu searches the chat, lists starred messages, mutes, and manages a group.
 */
import type { ChatMember, ChatMessage, ChatSearchHit } from "@frenzsave/sdk";
import * as Clipboard from "expo-clipboard";
import { LinearGradient } from "expo-linear-gradient";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Image, KeyboardAvoidingView, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@/auth/AuthProvider";
import { GlassButton, GlassSurface, HeaderGlassButton } from "@/components/Glass";
import { AppText, Avatar, Button, EmptyState, Icon } from "@/components/ui";
import { ChatOptionsSheet } from "@/features/chat/ChatOptions";
import { GiftSheet } from "@/features/gift/GiftSheet";
import { bubbleContent, dayLabel, type PendingMessage } from "@/features/chat/chat-state";
import { ChatPickerSheet, ChatSearchSheet, MembersSheet, MessageActionsSheet, PollBubble, PollComposerSheet, ReactorsSheet, StarredSheet } from "@/features/chat/ChatSheets";
import { typingSettingOn, useOnline, useTyping } from "@/features/chat/live";
import { nextReaction, pollIdOf, quoteText, typingLabel, type MessageAction } from "@/features/chat/message-actions";
import { useThread } from "@/features/chat/use-chat";
import { useMe } from "@/features/me/use-me";
import { getApi } from "@/lib/api";
import { choose } from "@/lib/choose";
import { clockTime } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

type Row =
  | { key: string; kind: "day"; label: string }
  | { key: string; kind: "message"; m: ChatMessage; showTime: boolean; tail: boolean; showName: boolean }
  | { key: string; kind: "pending"; p: PendingMessage };

/** Rows newest-first (the list is inverted), with a day pill where the day changes and one time per group. */
function buildRows(messages: ChatMessage[], pending: PendingMessage[]): Row[] {
  const rows: Row[] = [];
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]!;
    const prev = messages[i - 1];
    const next = messages[i + 1];
    const newDay = !prev || dayLabel(prev.createdAt) !== dayLabel(m.createdAt);
    if (newDay) rows.push({ key: `day-${m.id}`, kind: "day", label: dayLabel(m.createdAt) });
    // A group = consecutive messages from the same person within 5 minutes; its last one carries the time and the tail.
    const lastOfGroup = !next || next.senderId !== m.senderId || new Date(next.createdAt).getTime() - new Date(m.createdAt).getTime() > 5 * 60_000;
    const firstOfGroup = newDay || !prev || prev.senderId !== m.senderId || new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() > 5 * 60_000;
    rows.push({ key: m.id, kind: "message", m, showTime: lastOfGroup, tail: lastOfGroup, showName: firstOfGroup && !m.mine });
  }
  for (const p of pending) rows.push({ key: p.clientId, kind: "pending", p });
  return rows.reverse();
}

function Bubble({ mine, tail, highlight, children }: { mine: boolean; tail: boolean; highlight?: boolean; children: React.ReactNode }) {
  const { theme } = useTheme();
  const shape = {
    borderRadius: 20,
    borderBottomRightRadius: mine && tail ? 6 : 20,
    borderBottomLeftRadius: !mine && tail ? 6 : 20,
    paddingHorizontal: 14,
    paddingVertical: 9,
    maxWidth: "80%" as const,
    ...(highlight ? { borderWidth: 2, borderColor: theme.colors.accentInk } : null),
  };
  if (mine) {
    return (
      <LinearGradient colors={theme.colors.bubbleMine} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[shape, { alignSelf: "flex-end" }]}>
        {children}
      </LinearGradient>
    );
  }
  return <View style={[shape, { alignSelf: "flex-start", backgroundColor: theme.colors.bubbleTheirs, borderWidth: highlight ? 2 : theme.scheme === "light" ? 1 : 0, borderColor: highlight ? theme.colors.accentInk : theme.colors.border }]}>{children}</View>;
}

/** The quoted message a reply answers, inside the bubble. */
function ReplyQuote({ replyTo, mine, who }: { replyTo: NonNullable<ChatMessage["replyTo"]>; mine: boolean; who: string }) {
  const { theme } = useTheme();
  const ink = mine ? theme.colors.onGradient : theme.colors.text;
  return (
    <View style={{ borderLeftWidth: 3, borderLeftColor: mine ? theme.colors.onGradientMuted : theme.colors.accentInk, paddingLeft: 8, marginBottom: 6, opacity: 0.9 }}>
      <AppText variant="caption" style={{ color: ink }}>
        {who}
      </AppText>
      <AppText variant="caption" numberOfLines={2} style={{ color: mine ? theme.colors.onGradientMuted : theme.colors.textSecondary }}>
        {quoteText(replyTo.body, replyTo.deleted)}
      </AppText>
    </View>
  );
}

function MessageBody({ m }: { m: ChatMessage }) {
  const { theme } = useTheme();
  const content = bubbleContent(m);
  const color = m.mine ? theme.colors.onGradient : theme.colors.text;
  const muted = m.mine ? theme.colors.onGradientMuted : theme.colors.textSecondary;
  const pollId = pollIdOf(m);
  if (pollId && !m.deletedAt) return <PollBubble pollId={pollId} mine={m.mine} />;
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
  if (content.kind === "gift") {
    return (
      <View style={{ alignItems: "center", gap: 4, minWidth: 140 }}>
        {content.imageUrl ? <Image source={{ uri: content.imageUrl }} accessibilityLabel={content.name} style={{ width: 96, height: 96 }} resizeMode="contain" /> : <Icon name="gift" size={56} color={color} />}
        <AppText variant="bodyStrong" style={{ color }}>
          {content.quantity > 1 ? `${content.quantity} × ${content.name}` : content.name}
        </AppText>
        <AppText variant="caption" style={{ color: muted }}>
          {m.mine ? "You sent a gift" : "Sent you a gift"}
        </AppText>
        {content.note ? (
          <AppText variant="callout" style={{ color, textAlign: "center" }}>
            “{content.note}”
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
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const auth = useAuth();
  const viewerId = auth.session?.user.id ?? null;
  const me = useMe(viewerId, auth.status === "signed-in");
  const viewerName = me.state.status === "ready" ? (me.state.me.profile?.displayName ?? me.state.me.handle ?? "Someone") : "Someone";
  // The solid bar's height: the keyboard must lift the composer by exactly the space above the screen.
  const headerHeight = insets.top + 44;
  const params = useLocalSearchParams<{ id: string; title?: string; avatar?: string; verified?: string; handle?: string; group?: string; other?: string; muted?: string }>();
  const id = String(params.id);
  const isGroup = !!params.group;
  const otherId = params.other || null;
  const thread = useThread(id);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [menuFor, setMenuFor] = useState<ChatMessage | null>(null);
  const [reactorsFor, setReactorsFor] = useState<string | null>(null);
  const [forwarding, setForwarding] = useState<ChatMessage | null>(null);
  const [sheet, setSheet] = useState<null | "poll" | "search" | "starred" | "members" | "options">(null);
  const [chatTheme, setChatTheme] = useState<string | null>(null);
  const [chatType, setChatType] = useState<"direct" | "group" | "secret" | null>(null);
  const [gifting, setGifting] = useState(false);
  const [muted, setMuted] = useState(params.muted === "1");
  const [highlight, setHighlight] = useState<string | null>(null);
  const [members, setMembers] = useState<ChatMember[]>([]);
  const listRef = useRef<FlatList<Row>>(null);
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null);

  // Typing follows the viewer's own setting (Ghost Mode) and shows nothing until it's known.
  const typingOn = typingSettingOn();
  const typing = useTyping(id, viewerId, viewerName, typingOn);
  const otherOnline = useOnline(isGroup ? null : otherId);
  const lastPush = useRef(0);

  // Group chats name each sender above their bubbles, from the member list.
  useEffect(() => {
    if (!isGroup) return;
    let live = true;
    getApi()
      .groupMembers(id)
      .then((m) => live && setMembers(m), () => undefined);
    return () => {
      live = false;
    };
  }, [id, isGroup]);
  const nameOf = (senderId: string) => (senderId === viewerId ? "You" : (members.find((m) => m.id === senderId)?.displayName ?? (isGroup ? "Member" : (params.title ?? "Them"))));

  const rows = useMemo(() => buildRows(thread.messages, thread.pending), [thread.messages, thread.pending]);
  const pinned = useMemo(() => [...thread.messages].reverse().find((m) => m.pinned && !m.deletedAt) ?? null, [thread.messages]);

  const onType = (t: string) => {
    setText(t);
    if (!t) return typing.clearTyping();
    const started = typing.notifyTyping();
    // The website's rule (typing-privacy.ts): a typing push only in a direct chat, only when the other
    // person isn't on Frenz, at most once per 5 minutes — the server re-checks all of it.
    if (started && !isGroup && otherId && !otherOnline && Date.now() - lastPush.current > 5 * 60_000) {
      lastPush.current = Date.now();
      void getApi().typingPush(id).catch(() => undefined);
    }
  };

  const send = () => {
    const t = text.trim();
    if (!t) return;
    typing.clearTyping();
    if (editing) {
      const m = editing;
      setEditing(null);
      setText("");
      if (t !== m.body.trim()) void thread.actions.edit(m, t).then((ok) => !ok && Alert.alert("Not edited", "Check your connection and try again."));
      return;
    }
    setText("");
    const quote = replyTo ? { id: replyTo.id, body: replyTo.body, senderId: replyTo.senderId, deleted: !!replyTo.deletedAt } : null;
    setReplyTo(null);
    void thread.send(t, undefined, quote);
  };

  const failed = (what: string) => Alert.alert(`Couldn't ${what}`, "Check your connection and try again.");

  const onAction = (m: ChatMessage, a: MessageAction) => {
    setMenuFor(null);
    switch (a) {
      case "reply":
        setEditing(null);
        setReplyTo(m);
        setTimeout(() => inputRef.current?.focus(), 250);
        break;
      case "copy":
        void Clipboard.setStringAsync(m.body);
        break;
      case "edit":
        setReplyTo(null);
        setEditing(m);
        setText(m.body);
        setTimeout(() => inputRef.current?.focus(), 250);
        break;
      case "pin":
      case "unpin":
        void thread.actions.pin(m, a === "pin").then((ok) => !ok && failed(a));
        break;
      case "star":
      case "unstar":
        void thread.actions.star(m, a === "star").then((ok) => !ok && failed(a));
        break;
      case "forward":
        setTimeout(() => setForwarding(m), 300);
        break;
      case "reactions":
        setTimeout(() => setReactorsFor(m.id), 300);
        break;
      case "unsend":
        setTimeout(
          () =>
            Alert.alert("Unsend this message?", "It's removed for everyone. They'll see that a message was deleted.", [
              { text: "Cancel", style: "cancel" },
              { text: "Unsend", style: "destructive", onPress: () => void thread.actions.unsend(m).then((ok) => !ok && failed("unsend")) },
            ]),
          300,
        );
        break;
    }
  };

  const react = (m: ChatMessage, emoji: string) => {
    setMenuFor(null);
    void thread.actions.react(m, nextReaction(m, emoji)).then((ok) => !ok && failed("react"));
  };

  /** Jump to a message from search, starred or the pinned bar, and flash it. */
  const jumpTo = (messageId: string) => {
    setSheet(null);
    const index = rows.findIndex((r) => r.kind === "message" && r.m.id === messageId);
    if (index < 0) {
      Alert.alert("Older message", "It's further back than this chat has loaded. You can find it on frenzsave.com.");
      return;
    }
    setTimeout(() => {
      listRef.current?.scrollToIndex({ index, viewPosition: 0.5, animated: true });
      setHighlight(messageId);
      setTimeout(() => setHighlight(null), 1600);
    }, 300);
  };
  const openHit = (hit: ChatSearchHit) => (hit.conversationId === id ? jumpTo(hit.messageId) : (setSheet(null), router.push({ pathname: "/chat/[id]", params: { id: hit.conversationId, title: hit.conversationLabel, avatar: hit.conversationAvatarUrl ?? "" } })));

  const toggleMute = async () => {
    const next = !muted;
    setMuted(next);
    try {
      await getApi().setChatPrefs(id, { muted: next });
    } catch {
      setMuted(!next);
      failed(next ? "mute" : "unmute");
    }
  };

  const openMenu = () => setSheet("options");
  // Who a gift can go to, as on the website: nobody in a secret chat; the other person in a 1:1; everyone else in a group.
  const giftRecipients = useMemo(() => {
    if (chatType === "secret" || !chatType) return [];
    if (!isGroup) return otherId ? [{ userId: otherId, name: params.title ?? "them", avatarUrl: params.avatar || null }] : [];
    return members.filter((x) => x.id !== viewerId).map((x) => ({ userId: x.id, name: x.displayName || `@${x.handle}`, avatarUrl: x.avatarUrl }));
  }, [chatType, isGroup, otherId, params.title, params.avatar, members, viewerId]);
  const canGift = giftRecipients.length > 0;
  const openAttach = () =>
    choose("Send", [...(canGift ? [{ label: "Gift", run: () => setGifting(true) }] : []), { label: "Poll", run: () => setSheet("poll") }]);

  // The chat's shared theme (set here or on the website) paints a wash over the chat ground. Fails open to the default.
  useEffect(() => {
    const ctl = new AbortController();
    getApi()
      .chatSettings(id, ctl.signal)
      .then(
        (v) => (setChatTheme(v.theme), setChatType(v.type)),
        () => undefined,
      );
    return () => ctl.abort();
  }, [id]);
  const wash = chatTheme && chatTheme in theme.colors.chatWash ? theme.colors.chatWash[chatTheme as keyof typeof theme.colors.chatWash] : null;

  const typingText = typingLabel(typing.typingNames);
  const subtitle = typingText ?? (isGroup ? (members.length ? `${members.length} members` : null) : otherOnline ? "Online" : params.handle ? `@${params.handle}` : null);

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.chatGround }}>
      {wash ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: wash }]} /> : null}
      <Stack.Screen
        options={{
          // An inverted message list can't scroll under a see-through bar, so this one bar is solid in the chat's own colour.
          // On iOS 26 the back button still draws as Liquid Glass.
          headerTransparent: false,
          headerBlurEffect: undefined,
          headerStyle: { backgroundColor: theme.colors.chatGround },
          headerTitle: () => (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Avatar uri={params.avatar || null} handle={isGroup ? null : params.handle} size={32} ring={false} label={`${params.title ?? "Chat"} photo`} />
              <View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                  <AppText variant="heading" numberOfLines={1} style={{ maxWidth: 180 }}>
                    {params.title ?? "Chat"}
                  </AppText>
                  {params.verified ? <Icon name="checkmark-circle" size={14} color={theme.colors.brand} /> : null}
                  {muted ? <Icon name="notifications-off" size={13} color={theme.colors.textSecondary} /> : null}
                </View>
                {subtitle ? (
                  <AppText variant="caption" tone={typingText || otherOnline ? "accent" : "secondary"} numberOfLines={1} style={{ maxWidth: 200 }}>
                    {subtitle}
                  </AppText>
                ) : null}
              </View>
            </View>
          ),
          headerRight: () => (
            <HeaderGlassButton icon="ellipsis-horizontal" accessibilityLabel="Chat options" onPress={openMenu} />
          ),
        }}
      />
      {pinned ? (
        <Pressable accessibilityRole="button" accessibilityLabel={`Pinned message: ${quoteText(pinned.body, false)}. Tap to show it.`} onPress={() => jumpTo(pinned.id)} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: theme.spacing.lg, paddingVertical: 8, backgroundColor: theme.colors.surface, borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
          <Icon name="pin" size={15} color={theme.colors.accentInk} />
          <View style={{ flex: 1 }}>
            <AppText variant="caption" tone="accent">
              Pinned
            </AppText>
            <AppText variant="callout" numberOfLines={1}>
              {pollIdOf(pinned) ? "Poll" : quoteText(pinned.body, false)}
            </AppText>
          </View>
        </Pressable>
      ) : null}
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
            ref={listRef}
            inverted
            data={rows}
            keyExtractor={(r) => r.key}
            keyboardDismissMode="interactive"
            onScrollToIndexFailed={(info) => setTimeout(() => listRef.current?.scrollToIndex({ index: info.index, viewPosition: 0.5 }), 200)}
            contentContainerStyle={{ paddingHorizontal: theme.spacing.md, paddingVertical: theme.spacing.md, gap: 4 }}
            ListHeaderComponent={
              typingText ? (
                <View style={{ alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: theme.colors.bubbleTheirs, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6, marginTop: 4 }}>
                  <Icon name="ellipsis-horizontal" size={16} color={theme.colors.textSecondary} />
                  <AppText variant="caption" tone="secondary">
                    {typingText}
                  </AppText>
                </View>
              ) : undefined
            }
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
                const failedSend = item.p.state === "failed";
                return (
                  <Pressable accessibilityRole={failedSend ? "button" : undefined} accessibilityLabel={failedSend ? "Not sent. Tap to try again." : "Sending"} disabled={!failedSend} onPress={() => void thread.retry(item.p)} style={{ gap: 2, marginTop: 4 }}>
                    <View style={{ opacity: failedSend ? 0.6 : 0.85 }}>
                      <Bubble mine tail>
                        {item.p.replyTo ? <ReplyQuote replyTo={item.p.replyTo} mine who={nameOf(item.p.replyTo.senderId)} /> : null}
                        <AppText variant="body" style={{ color: theme.colors.onGradient }}>
                          {item.p.body}
                        </AppText>
                      </Bubble>
                    </View>
                    <AppText variant="caption" tone={failedSend ? "danger" : "secondary"} style={{ alignSelf: "flex-end" }}>
                      {failedSend ? "Not sent · Tap to retry" : "Sending…"}
                    </AppText>
                  </Pressable>
                );
              }
              const m = item.m;
              const starredHere = thread.starred.has(m.id);
              return (
                <View style={{ gap: 2, marginTop: 2 }}>
                  {isGroup && item.showName ? (
                    <AppText variant="caption" tone="secondary" style={{ marginLeft: 12, marginTop: 4 }}>
                      {nameOf(m.senderId)}
                    </AppText>
                  ) : null}
                  <Pressable
                    accessibilityHint={m.deletedAt ? undefined : "Long-press for reactions and options"}
                    onLongPress={m.deletedAt ? undefined : () => setMenuFor(m)}
                    delayLongPress={300}
                    style={{ alignSelf: m.mine ? "flex-end" : "flex-start", maxWidth: "100%" }}
                  >
                    <Bubble mine={m.mine} tail={item.tail} highlight={highlight === m.id}>
                      {m.replyTo && !m.deletedAt ? <ReplyQuote replyTo={m.replyTo} mine={m.mine} who={nameOf(m.replyTo.senderId)} /> : null}
                      <MessageBody m={m} />
                    </Bubble>
                  </Pressable>
                  {m.reactions.length ? (
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4, alignSelf: m.mine ? "flex-end" : "flex-start", marginTop: -2 }}>
                      {m.reactions.map((r) => (
                        <Pressable
                          key={r.emoji}
                          accessibilityRole="button"
                          accessibilityLabel={`${r.emoji} ${r.count}${r.mine ? ", yours. Tap to remove." : ". Tap to react."}`}
                          onPress={() => react(m, r.emoji)}
                          onLongPress={() => setReactorsFor(m.id)}
                          style={{ flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 8, height: 26, borderRadius: 13, backgroundColor: r.mine ? theme.colors.accentSoft : theme.colors.surface, borderWidth: 1, borderColor: r.mine ? theme.colors.accentInk : theme.colors.border }}
                        >
                          <AppText style={{ fontSize: 14, lineHeight: 18 }}>{r.emoji}</AppText>
                          {r.count > 1 ? (
                            <AppText variant="caption" tone="secondary">
                              {r.count}
                            </AppText>
                          ) : null}
                        </Pressable>
                      ))}
                    </View>
                  ) : null}
                  {item.showTime ? (
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 3, alignSelf: m.mine ? "flex-end" : "flex-start", marginBottom: 6 }}>
                      {m.pinned ? <Icon name="pin" size={12} color={theme.colors.textSecondary} /> : null}
                      {starredHere ? <Icon name="star" size={12} color={theme.colors.textSecondary} /> : null}
                      <AppText variant="caption" tone="secondary">
                        {clockTime(m.createdAt)}
                      </AppText>
                      {m.mine && !isGroup ? <Icon name={m.readAt ? "checkmark-done" : m.deliveredAt ? "checkmark-done" : "checkmark"} size={14} color={m.readAt ? theme.colors.brand : theme.colors.textSecondary} /> : null}
                    </View>
                  ) : null}
                </View>
              );
            }}
          />
        )}

        {replyTo || editing ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginHorizontal: theme.spacing.md, marginTop: theme.spacing.xs, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: theme.colors.surface, borderLeftWidth: 3, borderLeftColor: theme.colors.accentInk }}>
            <Icon name={editing ? "create-outline" : "arrow-undo-outline"} size={18} color={theme.colors.accentInk} />
            <View style={{ flex: 1 }}>
              <AppText variant="caption" tone="accent">
                {editing ? "Editing message" : `Replying to ${nameOf(replyTo!.senderId)}`}
              </AppText>
              <AppText variant="caption" tone="secondary" numberOfLines={1}>
                {quoteText((editing ?? replyTo)!.body, false)}
              </AppText>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={editing ? "Cancel editing" : "Cancel reply"}
              hitSlop={10}
              onPress={() => {
                if (editing) setText("");
                setEditing(null);
                setReplyTo(null);
              }}
            >
              <Icon name="close-circle" size={20} color={theme.colors.textSecondary} />
            </Pressable>
          </View>
        ) : null}

        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: theme.spacing.sm, paddingHorizontal: theme.spacing.md, paddingTop: theme.spacing.sm, paddingBottom: Math.max(insets.bottom, theme.spacing.sm), backgroundColor: wash ? theme.colors.transparent : theme.colors.chatGround }}>
          {!editing ? (
            <GlassButton icon="add" accessibilityLabel="Attach: poll, gift" size={46} onPress={openAttach} />
          ) : null}
          <GlassSurface style={{ flex: 1, borderRadius: 23 }}>
          <TextInput
            ref={inputRef}
            accessibilityLabel="Message"
            placeholder={editing ? "Edit message" : "Message"}
            placeholderTextColor={theme.colors.textSecondary}
            value={text}
            onChangeText={onType}
            onBlur={() => typing.clearTyping()}
            multiline
            maxLength={editing ? 2000 : 2800}
            style={{
              minHeight: 46,
              maxHeight: 140,
              paddingHorizontal: theme.spacing.lg,
              paddingTop: 12,
              paddingBottom: 12,
              color: theme.colors.text,
              fontFamily: theme.typography.body.fontFamily,
              fontSize: 16,
            }}
          />
          </GlassSurface>
          <Pressable accessibilityRole="button" accessibilityLabel={editing ? "Save edit" : "Send"} disabled={!text.trim()} onPress={send} style={({ pressed }) => ({ opacity: text.trim() ? 1 : 0.45, transform: [{ scale: pressed ? 0.92 : 1 }] })}>
            <LinearGradient colors={theme.colors.gradientButton} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center" }}>
              <Icon name={editing ? "checkmark" : "arrow-up"} size={22} color={theme.colors.onGradient} />
            </LinearGradient>
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      <MessageActionsSheet message={menuFor} starred={menuFor ? thread.starred.has(menuFor.id) : false} onClose={() => setMenuFor(null)} onReact={react} onAction={onAction} />
      <ReactorsSheet messageId={reactorsFor} onClose={() => setReactorsFor(null)} />
      <ChatPickerSheet
        visible={!!forwarding}
        excludeId={id}
        onClose={() => setForwarding(null)}
        onPick={async (ids) => {
          const m = forwarding;
          if (!m) return;
          const sent = await thread.actions.forward(m, ids);
          setForwarding(null);
          if (sent === 0) failed("forward");
          else if (sent < ids.length) Alert.alert("Forwarded to some chats", `Sent to ${sent} of ${ids.length}. Some chats may not accept messages right now.`);
        }}
      />
      <PollComposerSheet conversationId={id} visible={sheet === "poll"} onClose={() => setSheet(null)} onSent={() => thread.reload()} />
      <ChatSearchSheet visible={sheet === "search"} conversationId={id} onClose={() => setSheet(null)} onOpen={openHit} />
      <StarredSheet visible={sheet === "starred"} conversationId={id} onClose={() => setSheet(null)} onOpen={openHit} />
      <ChatOptionsSheet
        visible={sheet === "options"}
        conversationId={id}
        muted={muted}
        onClose={() => setSheet(null)}
        onSettings={(v) => setChatTheme(v.theme)}
        onSearch={() => setSheet("search")}
        onStarred={() => setSheet("starred")}
        onMembers={isGroup ? () => setSheet("members") : undefined}
        onToggleMute={() => void toggleMute()}
        onGift={canGift ? () => setGifting(true) : undefined}
        onProfile={(h) => router.push({ pathname: "/u/[handle]", params: { handle: h } })}
        onGone={() => router.back()}
      />
      <GiftSheet visible={gifting} conversationId={id} recipients={giftRecipients} requireChoice={isGroup} onClose={() => setGifting(false)} onSent={() => thread.reload()} />
      {isGroup ? <MembersSheet visible={sheet === "members"} conversationId={id} viewerId={viewerId} onClose={() => setSheet(null)} onLeft={() => (setSheet(null), router.back())} /> : null}
    </View>
  );
}
