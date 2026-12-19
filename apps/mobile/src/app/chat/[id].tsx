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
import { bubbleContent, dayLabel, isBlankMessage, systemText, type PendingMessage } from "@/features/chat/chat-state";
import { AttachSheet, type AttachChoice } from "@/features/chat/AttachSheet";
import { EmojiSheet } from "@/features/chat/EmojiSheet";
import { insertAt } from "@/features/chat/emoji";
import { MediaSheet } from "@/features/chat/MediaSheet";
import { ADMINS_ONLY_NOTE, canPost } from "@/features/chat/options-spec";
import { ChatPickerSheet, ChatSearchSheet, MembersSheet, MessageActionsSheet, PeoplePickerSheet, PollBubble, PollComposerSheet, ReactorsSheet, StarredSheet } from "@/features/chat/ChatSheets";
import { AttachError, currentPlace, pickChatFiles, pickChatMedia, type LocalAttachment } from "@/features/chat/send-files";
import { ContactCard, FileCard, LocationCard, MediaGrid, VoiceBubble } from "@/features/chat/MessageParts";
import { SwipeReply } from "@/features/chat/SwipeReply";
import { VoiceRecorder } from "@/features/chat/VoiceRecorder";
import { useMyWallpaper } from "@/features/chat/WallpaperPicker";
import { typingSettingOn, useOnline, useTyping } from "@/features/chat/live";
import { nextReaction, pollIdOf, quoteText, typingLabel, type MessageAction } from "@/features/chat/message-actions";
import { useThread } from "@/features/chat/use-chat";
import { useMe } from "@/features/me/use-me";
import { Sticker } from "@/features/gift/Sticker";
import { getApi } from "@/lib/api";
import { clockTime } from "@/lib/format";
import { avoidOffset, composerBottom } from "@/components/keyboard-space";
import { useKeyboardUp } from "@/components/useKeyboardUp";
import { useTheme } from "@/theme/ThemeProvider";

type Row =
  | { key: string; kind: "day"; label: string }
  | { key: string; kind: "system"; text: string }
  | { key: string; kind: "message"; m: ChatMessage; showTime: boolean; tail: boolean; showName: boolean }
  | { key: string; kind: "pending"; p: PendingMessage };

/** Rows newest-first (the list is inverted), with a day pill where the day changes and one time per group. */
function buildRows(all: ChatMessage[], pending: PendingMessage[]): Row[] {
  const rows: Row[] = [];
  // nothing to show → no empty bubble (chat-state isBlankMessage)
  const messages = all.filter((m) => !isBlankMessage(m));
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i]!;
    const prev = messages[i - 1];
    const next = messages[i + 1];
    const newDay = !prev || dayLabel(prev.createdAt) !== dayLabel(m.createdAt);
    if (newDay) rows.push({ key: `day-${m.id}`, kind: "day", label: dayLabel(m.createdAt) });
    // a notice (disappearing messages, request accepted): a centred line, like the website — never a bubble
    const notice = systemText(m);
    if (notice) {
      rows.push({ key: m.id, kind: "system", text: notice });
      continue;
    }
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

/** What a message being sent carries, from the phone: photos and videos as thumbnails, files and voice notes as chips. */
function PendingFiles({ files }: { files: LocalAttachment[] }) {
  const { theme } = useTheme();
  const pics = files.filter((f) => f.kind === "image" || f.kind === "video");
  const others = files.filter((f) => f.kind !== "image" && f.kind !== "video");
  return (
    <View style={{ gap: 6, marginBottom: 4 }}>
      {pics.length ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4, maxWidth: 224 }}>
          {pics.slice(0, 4).map((f) => (
            <View key={f.key} style={{ width: pics.length === 1 ? 220 : 108, height: pics.length === 1 ? 220 : 108, borderRadius: 12, overflow: "hidden", backgroundColor: theme.colors.fill }}>
              <Image source={{ uri: f.uri }} style={{ width: "100%", height: "100%" }} resizeMode="cover" accessibilityLabel={f.kind === "video" ? "Video" : "Photo"} />
              {f.kind === "video" ? (
                <View style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
                  <Icon name="play-circle" size={36} color={theme.colors.onGradient} />
                </View>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
      {others.map((f) => (
        <View key={f.key} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Icon name={f.kind === "audio" ? "mic" : "document-text"} size={16} color={theme.colors.onGradient} />
          <AppText variant="callout" numberOfLines={1} style={{ color: theme.colors.onGradient, flexShrink: 1 }}>
            {f.waveform ? "Voice message" : f.name}
          </AppText>
        </View>
      ))}
    </View>
  );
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
  const captionText = (c: string | null) =>
    c ? (
      <AppText variant="body" style={{ color, marginTop: 6 }}>
        {c}
      </AppText>
    ) : null;
  if (content.kind === "media") {
    return (
      <View>
        <MediaGrid items={content.items} />
        {captionText(content.caption)}
      </View>
    );
  }
  if (content.kind === "voice") {
    return (
      <View>
        <VoiceBubble url={content.url} durationMs={content.durationMs} waveform={content.waveform} mine={m.mine} />
        {captionText(content.caption)}
      </View>
    );
  }
  if (content.kind === "file") {
    return (
      <View>
        <FileCard url={content.url} name={content.name} sizeBytes={content.sizeBytes} mime={content.mime} mine={m.mine} />
        {captionText(content.caption)}
      </View>
    );
  }
  if (content.kind === "location") return <LocationCard lat={content.lat} lng={content.lng} label={content.label} mine={m.mine} />;
  if (content.kind === "contact") return <ContactCard displayName={content.displayName} handle={content.handle} avatarUrl={content.avatarUrl} mine={m.mine} />;
  if (content.kind === "gift") {
    return (
      <View style={{ alignItems: "center", gap: 4, minWidth: 140 }}>
        <Sticker url={content.imageUrl} size={96} label={content.name} />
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
  if (content.kind !== "text") return null;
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
  const [sheet, setSheet] = useState<null | "poll" | "search" | "starred" | "members" | "options" | "attach" | "contact" | "media" | "emoji">(null);
  const [recording, setRecording] = useState(false);
  const [chatTheme, setChatTheme] = useState<string | null>(null);
  const [sharedWallpaper, setSharedWallpaper] = useState<string | null>(null);
  const [myWallpaper, setMyWallpaper] = useMyWallpaper(id);
  // false while a group is set to "Only admins can send" and you're a plain member
  const [postable, setPostable] = useState(true);
  // where the cursor is, so an emoji goes there
  const [sel, setSel] = useState<{ start: number; end: number } | null>(null);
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
  // the pinned bar's height, so the list leaves room for it when it floats over a frosted chat
  const [pinnedHeight, setPinnedHeight] = useState(52);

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
  const openAttach = () => setSheet("attach");
  /** Send files (a caption from the text box goes with them, and the reply being written). */
  const sendFiles = (files: LocalAttachment[]) => {
    const caption = text.trim();
    setText("");
    const quote = replyTo ? { id: replyTo.id, body: replyTo.body, senderId: replyTo.senderId, deleted: !!replyTo.deletedAt } : null;
    setReplyTo(null);
    void thread.sendExtra(caption, { files }, quote);
  };
  const attachFailed = (e: unknown) => Alert.alert("Couldn't add that", e instanceof AttachError || e instanceof Error ? e.message : "Try again.");
  const onAttach = (c: AttachChoice) => {
    setSheet(null);
    // the picker opens once the sheet has gone (iOS can't show two at once)
    setTimeout(() => {
      switch (c) {
        case "library":
        case "camera":
          void pickChatMedia(c).then((f) => f && sendFiles(f), attachFailed);
          break;
        case "document":
        case "audio":
          void pickChatFiles(c).then((f) => f && sendFiles(f), attachFailed);
          break;
        case "location":
          Alert.alert("Share your location?", "Everyone in this chat will see where you are now.", [
            { text: "Cancel", style: "cancel" },
            { text: "Share", onPress: () => void currentPlace().then((meta) => void thread.sendExtra("", { meta }), attachFailed) },
          ]);
          break;
        case "contact":
          setSheet("contact");
          break;
        case "poll":
          setSheet("poll");
          break;
        case "gift":
          setGifting(true);
          break;
      }
    }, 350);
  };

  // The chat's shared theme (set here or on the website) paints a wash over the chat ground. Fails open to the default.
  useEffect(() => {
    const ctl = new AbortController();
    getApi()
      .chatSettings(id, ctl.signal)
      .then(
        (v) => (setChatTheme(v.theme), setChatType(v.type), setSharedWallpaper(v.wallpaperUrl), setPostable(canPost(v))),
        () => undefined,
      );
    return () => ctl.abort();
  }, [id]);
  const wash = chatTheme && chatTheme in theme.colors.chatWash ? theme.colors.chatWash[chatTheme as keyof typeof theme.colors.chatWash] : null;

  // With a wallpaper the bar is frosted glass over it, like WhatsApp (owner 2026-12-19); without one it stays solid.
  // iPhone only: its bar is exactly headerHeight tall and draws the system frost; Android keeps its solid bar.
  const frosted = Platform.OS === "ios" && !!(myWallpaper ?? sharedWallpaper);
  const keyboardUp = useKeyboardUp();
  const topSpace = frosted ? headerHeight + (pinned ? pinnedHeight : 0) : 0;
  const typingText = typingLabel(typing.typingNames);
  const subtitle = typingText ?? (isGroup ? (members.length ? `${members.length} members` : null) : otherOnline ? "Online" : params.handle ? `@${params.handle}` : null);

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.chatGround }}>
      {/* your own wallpaper wins over the chat's shared one (as on the website); a theme's wash sits over either */}
      {myWallpaper ?? sharedWallpaper ? <Image pointerEvents="none" source={{ uri: (myWallpaper ?? sharedWallpaper)! }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}
      {wash ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: wash }]} /> : null}
      <Stack.Screen
        options={{
          // With a wallpaper: a see-through bar, frosted (iOS's own material), and the messages scroll up under it as on
          // WhatsApp (owner 2026-12-19) — a spacer at the list's top keeps the oldest one reachable. Without: solid.
          // On iOS 26 the back button still draws as Liquid Glass.
          headerTransparent: frosted,
          headerBlurEffect: frosted ? (theme.scheme === "dark" ? "systemThinMaterialDark" : "systemThinMaterialLight") : undefined,
          headerStyle: { backgroundColor: frosted ? theme.colors.chatBarFrost : theme.colors.chatGround },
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
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Pinned message: ${quoteText(pinned.body, false)}. Tap to show it.`}
          onPress={() => jumpTo(pinned.id)}
          onLayout={(e) => setPinnedHeight(e.nativeEvent.layout.height)}
          style={{ ...(frosted ? { position: "absolute", top: headerHeight, left: 0, right: 0, zIndex: 2 } : null), flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: theme.spacing.lg, paddingVertical: 8, backgroundColor: theme.colors.surface, borderBottomWidth: 1, borderBottomColor: theme.colors.border }}>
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
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={Platform.OS === "ios" ? avoidOffset({ headerHeight, headerSeeThrough: frosted, above: !frosted && pinned ? pinnedHeight : 0 }) : 0}>
        {thread.status === "loading" ? (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingTop: topSpace }}>
            <ActivityIndicator color={theme.colors.textSecondary} />
          </View>
        ) : thread.status === "error" ? (
          <View style={{ flex: 1, justifyContent: "center", padding: theme.spacing.lg, paddingTop: topSpace + theme.spacing.lg }}>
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
            // inverted: the footer is the visual top — room for the frosted bar (and a pinned message) to sit over
            ListFooterComponent={topSpace ? <View style={{ height: topSpace }} /> : undefined}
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
                <EmptyState icon="paper-plane-outline" title="Say hello" body={isGroup ? "Send the first message to get this group talking." : "Send the first message to start the conversation."} tag={null} />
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
              if (item.kind === "system") {
                return (
                  <View style={{ alignSelf: "center", maxWidth: "86%", paddingHorizontal: 12, paddingVertical: 4, marginVertical: theme.spacing.xs }}>
                    <AppText variant="caption" tone="secondary" style={{ textAlign: "center" }}>
                      {item.text}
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
                        {item.p.files?.length ? <PendingFiles files={item.p.files} /> : null}
                        {item.p.meta ? (
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                            <Icon name={item.p.meta.kind === "location" ? "location" : "person"} size={16} color={theme.colors.onGradient} />
                            <AppText variant="callout" style={{ color: theme.colors.onGradient }}>
                              {item.p.meta.kind === "location" ? (item.p.meta.label ?? "Your location") : `Contact: ${item.p.meta.displayName}`}
                            </AppText>
                          </View>
                        ) : null}
                        {item.p.body ? (
                          <AppText variant="body" style={{ color: theme.colors.onGradient }}>
                            {item.p.body}
                          </AppText>
                        ) : null}
                      </Bubble>
                    </View>
                    <AppText variant="caption" tone={failedSend ? "danger" : "secondary"} style={{ alignSelf: "flex-end" }}>
                      {failedSend ? "Not sent · Tap to retry" : item.p.files?.length && (item.p.progress ?? 0) < 1 ? `Uploading ${Math.round((item.p.progress ?? 0) * 100)}%` : "Sending…"}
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
                  <SwipeReply enabled={!m.deletedAt && postable} onReply={() => onAction(m, "reply")}>
                  <Pressable
                    accessibilityHint={m.deletedAt ? undefined : "Long-press for reactions and options. Swipe right to reply."}
                    onLongPress={m.deletedAt ? undefined : () => setMenuFor(m)}
                    delayLongPress={300}
                    style={{ alignSelf: m.mine ? "flex-end" : "flex-start", maxWidth: "100%" }}
                  >
                    <Bubble mine={m.mine} tail={item.tail} highlight={highlight === m.id}>
                      {m.replyTo && !m.deletedAt ? <ReplyQuote replyTo={m.replyTo} mine={m.mine} who={nameOf(m.replyTo.senderId)} /> : null}
                      <MessageBody m={m} />
                    </Bubble>
                  </Pressable>
                  </SwipeReply>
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

        <View style={{ flexDirection: "row", alignItems: "flex-end", gap: theme.spacing.sm, paddingHorizontal: theme.spacing.md, paddingTop: theme.spacing.sm, paddingBottom: composerBottom(insets.bottom, keyboardUp, theme.spacing.sm), backgroundColor: wash || myWallpaper || sharedWallpaper ? theme.colors.transparent : theme.colors.chatGround }}>
          {!postable ? (
            <AppText variant="caption" tone="secondary" style={{ flex: 1, textAlign: "center", paddingVertical: theme.spacing.md }}>
              {ADMINS_ONLY_NOTE}
            </AppText>
          ) : recording ? (
            <View style={{ flex: 1 }}>
              <VoiceRecorder
                onCancel={() => setRecording(false)}
                onError={(m) => (setRecording(false), Alert.alert("Voice note", m))}
                onSend={(a) => (setRecording(false), sendFiles([a]))}
              />
            </View>
          ) : (
          <>
          {!editing ? (
            <GlassButton icon="add" accessibilityLabel="Send a photo, video, file, voice note, location, contact, poll or gift" size={46} onPress={openAttach} />
          ) : null}
          <GlassSurface style={{ flex: 1, borderRadius: 23 }}>
          <TextInput
            ref={inputRef}
            accessibilityLabel="Message"
            placeholder={editing ? "Edit your message…" : replyTo ? "Write a reply…" : "Send a chat"}
            placeholderTextColor={theme.colors.textSecondary}
            value={text}
            onChangeText={onType}
            onBlur={() => typing.clearTyping()}
            multiline
            maxLength={editing ? 2000 : 2800}
            onSelectionChange={(e) => setSel(e.nativeEvent.selection)}
            style={{
              minHeight: 46,
              maxHeight: 140,
              paddingLeft: theme.spacing.lg,
              paddingRight: 44,
              paddingTop: 12,
              paddingBottom: 12,
              color: theme.colors.text,
              fontFamily: theme.typography.body.fontFamily,
              fontSize: 16,
            }}
          />
          <Pressable accessibilityRole="button" accessibilityLabel="Add an emoji" hitSlop={8} onPress={() => setSheet("emoji")} style={{ position: "absolute", right: 12, bottom: 12 }}>
            <Icon name="happy-outline" size={22} color={theme.colors.textSecondary} />
          </Pressable>
          </GlassSurface>
          {/* an empty box shows the microphone: tap to record a voice note */}
          {!text.trim() && !editing ? (
            <Pressable accessibilityRole="button" accessibilityLabel="Record a voice note" onPress={() => (typing.clearTyping(), setRecording(true))} style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.92 : 1 }] })}>
              <LinearGradient colors={theme.colors.gradientButton} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center" }}>
                <Icon name="mic" size={22} color={theme.colors.onGradient} />
              </LinearGradient>
            </Pressable>
          ) : (
          <Pressable accessibilityRole="button" accessibilityLabel={editing ? "Save edit" : "Send"} disabled={!text.trim()} onPress={send} style={({ pressed }) => ({ opacity: text.trim() ? 1 : 0.45, transform: [{ scale: pressed ? 0.92 : 1 }] })}>
            <LinearGradient colors={theme.colors.gradientButton} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ width: 46, height: 46, borderRadius: 23, alignItems: "center", justifyContent: "center" }}>
              <Icon name={editing ? "checkmark" : "arrow-up"} size={22} color={theme.colors.onGradient} />
            </LinearGradient>
          </Pressable>
          )}
          </>
          )}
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
      <AttachSheet visible={sheet === "attach"} hide={canGift ? [] : ["gift"]} onClose={() => setSheet(null)} onPick={onAttach} />
      <PeoplePickerSheet
        visible={sheet === "contact"}
        title="Share a contact"
        multi={false}
        confirmLabel="Share"
        onClose={() => setSheet(null)}
        onDone={async ([p]) => {
          setSheet(null);
          if (p) void thread.sendExtra("", { meta: { kind: "contact", friendId: p.id, displayName: p.displayName || `@${p.handle}`, handle: p.handle, avatarUrl: p.avatarUrl } });
        }}
      />
      <PollComposerSheet conversationId={id} visible={sheet === "poll"} onClose={() => setSheet(null)} onSent={() => thread.reload()} />
      <ChatSearchSheet visible={sheet === "search"} conversationId={id} onClose={() => setSheet(null)} onOpen={openHit} />
      <EmojiSheet
        visible={sheet === "emoji"}
        onClose={() => setSheet(null)}
        onPick={(e) => {
          const next = insertAt(text, e, sel, editing ? 2000 : 2800);
          if (!next) return;
          onType(next.text);
          setSel({ start: next.cursor, end: next.cursor });
        }}
      />
      <MediaSheet visible={sheet === "media"} conversationId={id} onClose={() => setSheet(null)} />
      <StarredSheet visible={sheet === "starred"} conversationId={id} onClose={() => setSheet(null)} onOpen={openHit} />
      <ChatOptionsSheet
        visible={sheet === "options"}
        conversationId={id}
        muted={muted}
        onClose={() => setSheet(null)}
        onSettings={(v) => (setChatTheme(v.theme), setSharedWallpaper(v.wallpaperUrl), setPostable(canPost(v)))}
        myWallpaper={myWallpaper}
        onMyWallpaper={setMyWallpaper}
        onSearch={() => setSheet("search")}
        onStarred={() => setSheet("starred")}
        onMedia={() => setSheet("media")}
        onMembers={isGroup ? () => setSheet("members") : undefined}
        onToggleMute={() => void toggleMute()}
        onGift={canGift ? () => setGifting(true) : undefined}
        onProfile={(h) => router.push({ pathname: "/u/[handle]", params: { handle: h } })}
        onGone={() => router.back()}
      />
      <GiftSheet visible={gifting} conversationId={id} recipients={giftRecipients} requireChoice={isGroup} onClose={() => setGifting(false)} onSent={() => thread.reload()} />
      {isGroup ? <MembersSheet visible={sheet === "members"} conversationId={id} viewerId={viewerId} onSettings={(v) => setPostable(canPost(v))} onClose={() => setSheet(null)} onLeft={() => (setSheet(null), router.back())} /> : null}
    </View>
  );
}
