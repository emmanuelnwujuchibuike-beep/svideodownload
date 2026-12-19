/**
 * The chat room's sheets and cards, each the app's version of a website piece:
 *
 *   MessageActionsSheet  long-press menu: the reaction row + Reply, Copy, Edit, Pin, Star, Forward, Unsend
 *   ReactorsSheet        who reacted, and with what
 *   PollBubble           a poll card with live bars; tap an option to vote
 *   PollComposerSheet    ask a question with 2–6 options
 *   ChatPickerSheet      pick chats to forward to
 *   PeoplePickerSheet    pick friends (a new chat, a new group, adding people to a group)
 *   ChatSearchSheet      search this chat, or every chat
 *   StarredSheet         your starred messages
 *   MembersSheet         a group's members; add people; leave
 */
import { MESSAGE_REACTIONS, type ChatConversation, type ChatMember, type ChatMessage, type ChatPoll, type ChatReactor, type ChatSearchHit, type ChatSettings, type FriendUser } from "@frenzsave/sdk";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Pressable, ScrollView, TextInput, View } from "react-native";

import { Sheet, SheetRow } from "@/components/Sheet";
import { AppText, Avatar, Button, Icon, type IconName } from "@/components/ui";
import { getApi } from "@/lib/api";
import { chatTime } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

import { conversationTitle } from "./chat-state";
import { GroupSettings } from "./GroupSettings";
import { messageActions, myReaction, pollDraftError, pollShares, quoteText, withVote, type MessageAction } from "./message-actions";

/* ─────────────────────────────── message menu ─────────────────────────────── */

const ACTION_META: Record<MessageAction, { label: string; icon: IconName; danger?: boolean }> = {
  reply: { label: "Reply", icon: "arrow-undo-outline" },
  copy: { label: "Copy", icon: "copy-outline" },
  edit: { label: "Edit", icon: "create-outline" },
  pin: { label: "Pin", icon: "pin-outline" },
  unpin: { label: "Unpin", icon: "pin" },
  star: { label: "Star", icon: "star-outline" },
  unstar: { label: "Unstar", icon: "star" },
  forward: { label: "Forward", icon: "arrow-redo-outline" },
  reactions: { label: "See reactions", icon: "happy-outline" },
  unsend: { label: "Unsend", icon: "trash-outline", danger: true },
};

export function MessageActionsSheet({
  message,
  starred,
  onClose,
  onReact,
  onAction,
}: {
  message: ChatMessage | null;
  starred: boolean;
  onClose(): void;
  onReact(m: ChatMessage, emoji: string): void;
  onAction(m: ChatMessage, a: MessageAction): void;
}) {
  const { theme } = useTheme();
  const mine = message ? myReaction(message) : null;
  return (
    <Sheet visible={!!message} onClose={onClose}>
      {message ? (
        <ScrollView>
          <View style={{ flexDirection: "row", justifyContent: "space-around", paddingHorizontal: theme.spacing.md, paddingBottom: theme.spacing.md }}>
            {MESSAGE_REACTIONS.map((e) => (
              <Pressable
                key={e}
                accessibilityRole="button"
                accessibilityLabel={mine === e ? `Remove ${e}` : `React ${e}`}
                accessibilityState={{ selected: mine === e }}
                onPress={() => onReact(message, e)}
                style={({ pressed }) => ({ width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: mine === e ? theme.colors.accentSoft : pressed ? theme.colors.fill : theme.colors.transparent })}
              >
                <AppText style={{ fontSize: 24, lineHeight: 30 }}>{e}</AppText>
              </Pressable>
            ))}
          </View>
          {messageActions(message, { starred }).map((a) => {
            const meta = ACTION_META[a];
            return <SheetRow key={a} label={meta.label} danger={meta.danger} icon={<Icon name={meta.icon} size={20} color={meta.danger ? theme.colors.danger : theme.colors.text} />} onPress={() => onAction(message, a)} />;
          })}
        </ScrollView>
      ) : null}
    </Sheet>
  );
}

export function ReactorsSheet({ messageId, onClose }: { messageId: string | null; onClose(): void }) {
  return (
    <Sheet visible={!!messageId} onClose={onClose} title="Reactions">
      {messageId ? <ReactorsList key={messageId} messageId={messageId} onClose={onClose} /> : null}
    </Sheet>
  );
}

function ReactorsList({ messageId, onClose }: { messageId: string; onClose(): void }) {
  const { theme } = useTheme();
  const [list, setList] = useState<ChatReactor[] | null>(null);
  useEffect(() => {
    let live = true;
    getApi()
      .messageReactors(messageId)
      .then((r) => live && setList(r), () => live && setList([]));
    return () => {
      live = false;
    };
  }, [messageId]);
  if (list === null) return <ActivityIndicator style={{ margin: theme.spacing.xl }} color={theme.colors.textSecondary} />;
  return (
    <FlatList
      data={list}
      keyExtractor={(r, i) => `${r.handle}-${i}`}
      ListEmptyComponent={<AppText tone="secondary" style={{ textAlign: "center", padding: theme.spacing.lg }}>No reactions to show.</AppText>}
      renderItem={({ item }) => (
        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingHorizontal: theme.spacing.lg, paddingVertical: 8 }}>
          <Avatar uri={item.avatarUrl} handle={item.handle} onOpen={onClose} size={40} ring={false} label={`${item.displayName}'s photo`} />
          <View style={{ flex: 1 }}>
            <AppText variant="bodyStrong">{item.displayName}</AppText>
            <AppText variant="caption" tone="secondary">@{item.handle}</AppText>
          </View>
          <AppText style={{ fontSize: 22, lineHeight: 28 }}>{item.emoji}</AppText>
        </View>
      )}
    />
  );
}

/* ──────────────────────────────────── polls ──────────────────────────────────── */

export function PollBubble({ pollId, mine }: { pollId: string; mine: boolean }) {
  const { theme } = useTheme();
  const [poll, setPoll] = useState<ChatPoll | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    getApi()
      .poll(pollId)
      .then((p) => live && setPoll(p), () => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [pollId]);

  const ink = mine ? theme.colors.onGradient : theme.colors.text;
  const muted = mine ? theme.colors.onGradientMuted : theme.colors.textSecondary;
  if (failed) return <AppText style={{ color: muted }}>This poll couldn&apos;t load.</AppText>;
  if (!poll) return <ActivityIndicator color={muted} />;

  const shares = pollShares(poll);
  const vote = async (i: number) => {
    const before = poll;
    setPoll(withVote(poll, i));
    try {
      await getApi().votePoll(poll.id, i);
    } catch {
      setPoll(before);
      Alert.alert("Vote not saved", "Check your connection and try again.");
    }
  };
  return (
    <View style={{ gap: 8, minWidth: 220 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon name="stats-chart" size={15} color={muted} />
        <AppText variant="bodyStrong" style={{ color: ink, flexShrink: 1 }}>
          {poll.question}
        </AppText>
      </View>
      {poll.options.map((o, i) => {
        const chosen = poll.viewerOptionIndex === i;
        return (
          <Pressable key={i} accessibilityRole="button" accessibilityLabel={`${o}, ${shares[i]} percent${chosen ? ", your vote" : ""}`} accessibilityState={{ selected: chosen }} onPress={() => void vote(i)}>
            <View style={{ borderRadius: 12, overflow: "hidden", borderWidth: 1, borderColor: chosen ? ink : mine ? theme.colors.onGradientFaint : theme.colors.border }}>
              <View style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${shares[i] ?? 0}%`, backgroundColor: mine ? theme.colors.onGradientFaint : theme.colors.accentSoft }} />
              <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 10, paddingVertical: 8, gap: 6 }}>
                {chosen ? <Icon name="checkmark-circle" size={16} color={ink} /> : null}
                <AppText variant="callout" style={{ color: ink, flex: 1 }}>
                  {o}
                </AppText>
                <AppText variant="caption" style={{ color: muted }}>
                  {shares[i]}%
                </AppText>
              </View>
            </View>
          </Pressable>
        );
      })}
      <AppText variant="caption" style={{ color: muted }}>
        {poll.totalVotes === 1 ? "1 vote" : `${poll.totalVotes} votes`}
        {poll.viewerOptionIndex === null ? " · Tap to vote" : " · Tap another to change"}
      </AppText>
    </View>
  );
}

/**
 * Ask a question with 2–6 options. In a chat it sends to `conversationId`; on a post (`submit`, the owner's poll under
 * a post, app/post/[id].tsx) it attaches there instead.
 */
export function PollComposerSheet({ conversationId, submit, sendLabel = "Send poll", visible, onClose, onSent }: { conversationId?: string; submit?(question: string, options: string[]): Promise<void>; sendLabel?: string; visible: boolean; onClose(): void; onSent(): void }) {
  const { theme } = useTheme();
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [busy, setBusy] = useState(false);
  const error = pollDraftError(question, options);
  const input = { backgroundColor: theme.colors.surface, borderRadius: 14, borderWidth: 1, borderColor: theme.colors.border, paddingHorizontal: 14, paddingVertical: 12, color: theme.colors.text, fontFamily: theme.typography.body.fontFamily, fontSize: 16 } as const;

  const send = async () => {
    if (error) return;
    setBusy(true);
    try {
      const opts = options.map((o) => o.trim()).filter(Boolean);
      if (submit) await submit(question.trim(), opts);
      else if (conversationId) await getApi().createPoll(conversationId, question.trim(), opts);
      setQuestion("");
      setOptions(["", ""]);
      onSent();
      onClose();
    } catch (e) {
      Alert.alert("Poll not sent", e instanceof Error && e.message ? e.message : "Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="New poll" tall>
      <ScrollView contentContainerStyle={{ padding: theme.spacing.lg, gap: theme.spacing.sm }} keyboardShouldPersistTaps="handled">
        <TextInput accessibilityLabel="Question" placeholder="Ask a question" placeholderTextColor={theme.colors.textSecondary} value={question} onChangeText={setQuestion} maxLength={300} style={input} />
        {options.map((o, i) => (
          <View key={i} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <TextInput
              accessibilityLabel={`Option ${i + 1}`}
              placeholder={`Option ${i + 1}`}
              placeholderTextColor={theme.colors.textSecondary}
              value={o}
              onChangeText={(t) => setOptions((prev) => prev.map((x, j) => (j === i ? t : x)))}
              maxLength={100}
              style={[input, { flex: 1 }]}
            />
            {options.length > 2 ? (
              <Pressable accessibilityRole="button" accessibilityLabel={`Remove option ${i + 1}`} onPress={() => setOptions((prev) => prev.filter((_, j) => j !== i))} hitSlop={8}>
                <Icon name="close-circle" size={22} color={theme.colors.textSecondary} />
              </Pressable>
            ) : null}
          </View>
        ))}
        {options.length < 6 ? <Button label="Add option" variant="outline" icon="add" onPress={() => setOptions((prev) => [...prev, ""])} /> : null}
        <View style={{ height: theme.spacing.sm }} />
        <Button label={sendLabel} icon="stats-chart" loading={busy} disabled={!!error || busy} onPress={() => void send()} />
        {error && (question || options.some(Boolean)) ? (
          <AppText variant="caption" tone="secondary" style={{ textAlign: "center" }}>
            {error}
          </AppText>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

/* ──────────────────────────────── pickers ──────────────────────────────── */

function SearchField({ value, onChange, placeholder }: { value: string; onChange(t: string): void; placeholder: string }) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: theme.spacing.lg, marginBottom: theme.spacing.sm, paddingHorizontal: 12, height: 42, borderRadius: theme.radius.pill, backgroundColor: theme.colors.fill }}>
      <Icon name="search" size={18} color={theme.colors.textSecondary} />
      <TextInput
        accessibilityLabel={placeholder}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.textSecondary}
        value={value}
        onChangeText={onChange}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        style={{ flex: 1, color: theme.colors.text, fontFamily: theme.typography.body.fontFamily, fontSize: 16 }}
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear" onPress={() => onChange("")} hitSlop={8}>
          <Icon name="close-circle" size={18} color={theme.colors.textSecondary} />
        </Pressable>
      ) : null}
    </View>
  );
}

function Check({ on }: { on: boolean }) {
  const { theme } = useTheme();
  return <Icon name={on ? "checkmark-circle" : "ellipse-outline"} size={24} color={on ? theme.colors.brand : theme.colors.border} />;
}

/** Pick chats to forward to (up to 20, the server's limit). Secret chats are never offered. */
export function ChatPickerSheet(props: { visible: boolean; excludeId?: string; onClose(): void; onPick(ids: string[]): Promise<void> }) {
  return (
    <Sheet visible={props.visible} onClose={props.onClose} title="Forward to" tall>
      {props.visible ? <ChatPickerBody excludeId={props.excludeId} onPick={props.onPick} /> : null}
    </Sheet>
  );
}

function ChatPickerBody({ excludeId, onPick }: { excludeId?: string; onPick(ids: string[]): Promise<void> }) {
  const { theme } = useTheme();
  const [chats, setChats] = useState<ChatConversation[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    getApi()
      .inbox()
      .then((r) => live && setChats(r.conversations.filter((c) => c.type !== "secret" && c.id !== excludeId)), () => live && setChats([]));
    return () => {
      live = false;
    };
  }, [excludeId]);
  const shown = (chats ?? []).filter((c) => conversationTitle(c).toLowerCase().includes(q.trim().toLowerCase()));
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= 20 ? p : [...p, id]));
  return (
    <>
      <SearchField value={q} onChange={setQ} placeholder="Search chats" />
      {chats === null ? (
        <ActivityIndicator style={{ margin: theme.spacing.xl }} color={theme.colors.textSecondary} />
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(c) => c.id}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<AppText tone="secondary" style={{ textAlign: "center", padding: theme.spacing.lg }}>No chats to forward to.</AppText>}
          renderItem={({ item }) => (
            <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: picked.includes(item.id) }} onPress={() => toggle(item.id)} style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingHorizontal: theme.spacing.lg, paddingVertical: 8 }}>
              <Avatar uri={item.type === "group" ? item.avatarUrl : item.other?.avatarUrl} size={44} ring={false} label={`${conversationTitle(item)}'s photo`} />
              <AppText variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
                {conversationTitle(item)}
              </AppText>
              <Check on={picked.includes(item.id)} />
            </Pressable>
          )}
        />
      )}
      <View style={{ paddingHorizontal: theme.spacing.lg, paddingTop: theme.spacing.sm }}>
        <Button
          label={picked.length ? `Send to ${picked.length}` : "Pick chats"}
          icon="arrow-redo"
          disabled={!picked.length || busy}
          loading={busy}
          onPress={async () => {
            setBusy(true);
            await onPick(picked);
            setBusy(false);
          }}
        />
      </View>
    </>
  );
}

/** Your friends, to start a chat with one or to make (or add to) a group with several. */
type PeoplePickerProps = {
  visible: boolean;
  title: string;
  multi: boolean;
  exclude?: string[];
  confirmLabel?: string;
  /** A group name box above the list (New group). */
  withTitleField?: boolean;
  onClose(): void;
  onDone(people: FriendUser[], groupTitle: string): Promise<void>;
};

export function PeoplePickerSheet(props: PeoplePickerProps) {
  return (
    <Sheet visible={props.visible} onClose={props.onClose} title={props.title} tall>
      {props.visible ? <PeoplePickerBody {...props} /> : null}
    </Sheet>
  );
}

function PeoplePickerBody({
  multi,
  exclude = [],
  confirmLabel,
  withTitleField,
  onDone,
}: PeoplePickerProps) {
  const { theme } = useTheme();
  const [friends, setFriends] = useState<FriendUser[] | null>(null);
  const [picked, setPicked] = useState<FriendUser[]>([]);
  const [q, setQ] = useState("");
  const [groupTitle, setGroupTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const excludeKey = exclude.join(",");
  useEffect(() => {
    let live = true;
    const skip = new Set(excludeKey ? excludeKey.split(",") : []);
    getApi()
      .friends()
      .then((r) => live && setFriends(r.friends.map((f) => f.user).filter((u) => !skip.has(u.id))), () => live && setFriends([]));
    return () => {
      live = false;
    };
  }, [excludeKey]);
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (friends ?? []).filter((u) => !t || u.displayName.toLowerCase().includes(t) || u.handle.toLowerCase().includes(t));
  }, [friends, q]);

  const done = async (people: FriendUser[]) => {
    setBusy(true);
    try {
      await onDone(people, groupTitle.trim());
    } finally {
      setBusy(false);
    }
  };
  const tap = (u: FriendUser) => {
    if (!multi) return void done([u]);
    setPicked((p) => (p.some((x) => x.id === u.id) ? p.filter((x) => x.id !== u.id) : [...p, u]));
  };
  const needsTitle = withTitleField && !groupTitle.trim();

  return (
    <>
      {withTitleField ? (
        <TextInput
          accessibilityLabel="Group name"
          placeholder="Group name"
          placeholderTextColor={theme.colors.textSecondary}
          value={groupTitle}
          onChangeText={setGroupTitle}
          maxLength={60}
          style={{ marginHorizontal: theme.spacing.lg, marginBottom: theme.spacing.sm, backgroundColor: theme.colors.surface, borderRadius: 14, borderWidth: 1, borderColor: theme.colors.border, paddingHorizontal: 14, paddingVertical: 12, color: theme.colors.text, fontFamily: theme.typography.body.fontFamily, fontSize: 16 }}
        />
      ) : null}
      <SearchField value={q} onChange={setQ} placeholder="Search friends" />
      {friends === null ? (
        <ActivityIndicator style={{ margin: theme.spacing.xl }} color={theme.colors.textSecondary} />
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(u) => u.id}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={<AppText tone="secondary" style={{ textAlign: "center", padding: theme.spacing.lg }}>{friends.length ? "No friends match." : "Add friends to start chatting. Find people in Explore."}</AppText>}
          renderItem={({ item }) => {
            const on = picked.some((x) => x.id === item.id);
            return (
              <Pressable accessibilityRole={multi ? "checkbox" : "button"} accessibilityState={multi ? { checked: on } : undefined} disabled={busy} onPress={() => tap(item)} style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingHorizontal: theme.spacing.lg, paddingVertical: 8 }}>
                <Avatar uri={item.avatarUrl} size={44} ring={false} label={`${item.displayName}'s photo`} />
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                    <AppText variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
                      {item.displayName}
                    </AppText>
                    {item.isVerified ? <Icon name="checkmark-circle" size={14} color={theme.colors.brand} /> : null}
                  </View>
                  <AppText variant="caption" tone="secondary">
                    @{item.handle}
                  </AppText>
                </View>
                {multi ? <Check on={on} /> : null}
              </Pressable>
            );
          }}
        />
      )}
      {multi ? (
        <View style={{ paddingHorizontal: theme.spacing.lg, paddingTop: theme.spacing.sm }}>
          <Button label={confirmLabel ?? "Done"} disabled={!picked.length || needsTitle || busy} loading={busy} onPress={() => void done(picked)} />
        </View>
      ) : null}
    </>
  );
}

/* ──────────────────────────────── search & starred ──────────────────────────────── */

function HitRow({ hit, onPress, showChat }: { hit: ChatSearchHit; onPress(): void; showChat: boolean }) {
  const { theme } = useTheme();
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => ({ flexDirection: "row", gap: theme.spacing.md, paddingHorizontal: theme.spacing.lg, paddingVertical: 10, backgroundColor: pressed ? theme.colors.fill : theme.colors.transparent })}>
      {showChat ? <Avatar uri={hit.conversationAvatarUrl} size={40} ring={false} label={`${hit.conversationLabel}'s photo`} /> : null}
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: "row", gap: 6 }}>
          <AppText variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
            {showChat ? hit.conversationLabel : hit.senderName}
          </AppText>
          <AppText variant="caption" tone="secondary">
            {chatTime(hit.createdAt)}
          </AppText>
        </View>
        <AppText variant="callout" tone="secondary" numberOfLines={2}>
          {showChat ? `${hit.senderName}: ` : ""}
          {quoteText(hit.body, false, 140)}
        </AppText>
      </View>
    </Pressable>
  );
}

/** Search messages — in one chat (`conversationId`) or across every chat. */
export function ChatSearchSheet({ visible, conversationId, onClose, onOpen }: { visible: boolean; conversationId?: string; onClose(): void; onOpen(hit: ChatSearchHit): void }) {
  return (
    <Sheet visible={visible} onClose={onClose} title={conversationId ? "Search this chat" : "Search messages"} tall>
      {visible ? <ChatSearchBody conversationId={conversationId} onOpen={onOpen} /> : null}
    </Sheet>
  );
}

function ChatSearchBody({ conversationId, onOpen }: { conversationId?: string; onOpen(hit: ChatSearchHit): void }) {
  const { theme } = useTheme();
  const [q, setQ] = useState("");
  const [result, setResult] = useState<{ q: string; hits: ChatSearchHit[] } | null>(null);
  const term = q.trim();
  useEffect(() => {
    if (term.length < 2) return;
    let live = true;
    const timer = setTimeout(() => {
      getApi()
        .searchMessages(term, conversationId)
        .then((r) => live && setResult({ q: term, hits: r }), () => live && setResult({ q: term, hits: [] }));
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [term, conversationId]);
  // Only the answer for what's typed now counts; an older answer is never shown for a newer query.
  const hits = term.length >= 2 && result?.q === term ? result.hits : null;
  return (
    <>
      <SearchField value={q} onChange={setQ} placeholder="Search messages" />
      <FlatList
        data={hits ?? []}
        keyExtractor={(h) => h.messageId}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={<AppText tone="secondary" style={{ textAlign: "center", padding: theme.spacing.lg }}>{term.length < 2 ? "Type at least two letters." : hits === null ? "Searching…" : "No messages found."}</AppText>}
        renderItem={({ item }) => <HitRow hit={item} showChat={!conversationId} onPress={() => onOpen(item)} />}
      />
    </>
  );
}

export function StarredSheet({ visible, conversationId, onClose, onOpen }: { visible: boolean; conversationId?: string; onClose(): void; onOpen(hit: ChatSearchHit): void }) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Starred messages" tall>
      {visible ? <StarredBody conversationId={conversationId} onOpen={onOpen} /> : null}
    </Sheet>
  );
}

function StarredBody({ conversationId, onOpen }: { conversationId?: string; onOpen(hit: ChatSearchHit): void }) {
  const { theme } = useTheme();
  const [items, setItems] = useState<ChatSearchHit[] | null>(null);
  useEffect(() => {
    let live = true;
    getApi()
      .starredMessages()
      .then((r) => live && setItems(conversationId ? r.filter((i) => i.conversationId === conversationId) : r), () => live && setItems([]));
    return () => {
      live = false;
    };
  }, [conversationId]);
  if (items === null) return <ActivityIndicator style={{ margin: theme.spacing.xl }} color={theme.colors.textSecondary} />;
  return (
    <FlatList
      data={items}
      keyExtractor={(h) => h.messageId}
      ListEmptyComponent={<AppText tone="secondary" style={{ textAlign: "center", padding: theme.spacing.lg }}>Long-press a message and tap Star to keep it here.</AppText>}
      renderItem={({ item }) => <HitRow hit={item} showChat={!conversationId} onPress={() => onOpen(item)} />}
    />
  );
}

/* ──────────────────────────────────── groups ──────────────────────────────────── */

const ROLE_LABEL: Record<ChatMember["role"], string> = { owner: "Owner", admin: "Admin", member: "" };

export function MembersSheet({ visible, conversationId, viewerId, onClose, onLeft, onSettings }: { visible: boolean; conversationId: string; viewerId: string | null; onClose(): void; onLeft(): void; onSettings?(s: ChatSettings): void }) {
  const { theme } = useTheme();
  const [members, setMembers] = useState<ChatMember[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!visible) return;
    let live = true;
    getApi()
      .groupMembers(conversationId)
      .then((m) => live && setMembers(m), () => live && setMembers([]));
    return () => {
      live = false;
    };
  }, [visible, conversationId, nonce]);
  const myRole = members?.find((m) => m.id === viewerId)?.role ?? "member";
  const canManage = myRole === "owner" || myRole === "admin";

  const refresh = () => setNonce((n) => n + 1);
  const failed = () => Alert.alert("That didn't work", "You may not have permission, or the connection dropped. Try again.");
  const run = (p: Promise<unknown>) => void p.then(refresh, failed);
  const api = getApi();

  /** Long-press a member: the same choices the website's member sheet offers, by your role. The server re-checks each. */
  const manage = (m: ChatMember) => {
    const options: { text: string; style?: "destructive"; onPress(): void }[] = [];
    if (myRole === "owner") {
      if (m.role !== "admin") options.push({ text: "Make admin", onPress: () => run(api.setGroupRole(conversationId, m.id, "admin")) });
      if (m.role === "admin") options.push({ text: "Remove as admin", onPress: () => run(api.setGroupRole(conversationId, m.id, "member")) });
      options.push({
        text: "Make owner",
        onPress: () =>
          Alert.alert(`Make ${m.displayName} the owner?`, "You'll become an admin. Only the new owner can undo this.", [
            { text: "Cancel", style: "cancel" },
            { text: "Make owner", onPress: () => run(api.setGroupRole(conversationId, m.id, "owner")) },
          ]),
      });
    }
    options.push({
      text: "Remove from group",
      style: "destructive",
      onPress: () =>
        Alert.alert(`Remove ${m.displayName}?`, "They'll leave the group and stop getting its messages.", [
          { text: "Cancel", style: "cancel" },
          { text: "Remove", style: "destructive", onPress: () => run(api.removeGroupMember(conversationId, m.id)) },
        ]),
    });
    Alert.alert(m.displayName, undefined, [...options, { text: "Cancel", style: "cancel", onPress: () => undefined }]);
  };

  const leave = () => {
    if (myRole === "owner") {
      Alert.alert("Make someone else the owner first", "Long-press a member and tap Make owner, then you can leave.");
      return;
    }
    Alert.alert("Leave this group?", "You'll stop getting its messages.", [
      { text: "Cancel", style: "cancel" },
      { text: "Leave", style: "destructive", onPress: () => void api.removeGroupMember(conversationId, viewerId ?? "").then(onLeft, failed) },
    ]);
  };

  return (
    <>
      <Sheet visible={visible && !adding} onClose={onClose} title={members ? `${members.length} members` : "Members"} tall>
        {members === null ? (
          <ActivityIndicator style={{ margin: theme.spacing.xl }} color={theme.colors.textSecondary} />
        ) : (
          <FlatList
            data={members}
            keyExtractor={(m) => m.id}
            ListHeaderComponent={
              <>
                <GroupSettings conversationId={conversationId} canManage={canManage} onSettings={onSettings} />
                {canManage ? <SheetRow icon={<Icon name="person-add-outline" size={20} color={theme.colors.brand} />} label="Add people" onPress={() => setAdding(true)} /> : null}
              </>
            }
            ListFooterComponent={<SheetRow icon={<Icon name="exit-outline" size={20} color={theme.colors.danger} />} label="Leave group" danger onPress={leave} />}
            renderItem={({ item }) => (
              <Pressable
                accessibilityRole="button"
                disabled={!canManage || item.id === viewerId || item.role === "owner"}
                onLongPress={() => manage(item)}
                accessibilityHint={canManage && item.id !== viewerId && item.role !== "owner" ? "Long-press to manage" : undefined}
                style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingHorizontal: theme.spacing.lg, paddingVertical: 8 }}
              >
                <Avatar uri={item.avatarUrl} handle={item.handle} onOpen={onClose} size={44} ring={false} label={`${item.displayName}'s photo`} />
                <View style={{ flex: 1 }}>
                  <AppText variant="bodyStrong" numberOfLines={1}>
                    {item.displayName}
                    {item.id === viewerId ? " (you)" : ""}
                  </AppText>
                  <AppText variant="caption" tone="secondary">
                    @{item.handle}
                  </AppText>
                </View>
                {ROLE_LABEL[item.role] ? (
                  <AppText variant="caption" tone="accent">
                    {ROLE_LABEL[item.role]}
                  </AppText>
                ) : null}
              </Pressable>
            )}
          />
        )}
      </Sheet>
      <PeoplePickerSheet
        visible={visible && adding}
        title="Add people"
        multi
        exclude={(members ?? []).map((m) => m.id)}
        confirmLabel="Add"
        onClose={() => setAdding(false)}
        onDone={async (people) => {
          try {
            await api.addGroupMembers(conversationId, people.map((p) => p.id));
            setAdding(false);
            refresh();
          } catch {
            Alert.alert("Couldn't add everyone", "Some people may not accept group invites. Try again.");
          }
        }}
      />
    </>
  );
}
