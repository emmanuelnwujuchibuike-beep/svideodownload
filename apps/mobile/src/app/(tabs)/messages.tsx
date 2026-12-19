/**
 * Messages — the inbox, as on frenzsave.com/messages: a search box, All / Unread / Groups / Requests
 * with live counts, an Archived view, and the website's row actions (pin, mute, archive, delete) on a
 * long-press. The compose button starts a chat with a friend or makes a group; the search button
 * searches every message, and the star lists starred ones.
 *
 * Long-press picks a chat (owner 2026-12-19: "make users can make different chats from tap and hold and so they can
 * send multiple messages to them, create group, and send announcement"): tap more to add them, then send one message
 * to each, make a group of their people, or send an announcement; More keeps pin, mute, archive and delete for one.
 */
import { FrenzsaveError, type ChatConversation, type ChatSearchHit, type FriendRequest } from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Alert, BackHandler, FlatList, Pressable, RefreshControl, StyleSheet, TextInput, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { GlassButton, GlassSurface } from "@/components/Glass";
import { AppText, Avatar, Button, useScrollTopPad, Card, EmptyState, Icon, ScreenHeader } from "@/components/ui";
import { BulkSheet } from "@/features/chat/BulkSheet";
import { BULK_MAX, togglePick, type BulkMode } from "@/features/chat/bulk";
import { conversationTitle, previewFor } from "@/features/chat/chat-state";
import { ChatSearchSheet, StarredSheet } from "@/features/chat/ChatSheets";
import { NewMessageMenu, NewMessageScreen, type NewMessageKind, type Pickable } from "@/features/chat/NewMessage";
import { useInbox } from "@/features/chat/use-chat";
import { StoriesRail } from "@/features/stories/StoriesRail";
import { refreshStoryRings, useStoryRings } from "@/features/stories/story-store";
import { getApi } from "@/lib/api";
import { usePullRefresh } from "@/lib/pull-refresh";
import { choose } from "@/lib/choose";
import { chatTime } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

type Filter = "all" | "unread" | "groups" | "requests";

function Row({ c, onPress, onLongPress, picking, picked }: { c: ChatConversation; onPress(): void; onLongPress(): void; picking: boolean; picked: boolean }) {
  const { theme } = useTheme();
  const title = conversationTitle(c);
  const avatar = c.type === "group" ? c.avatarUrl : (c.other?.avatarUrl ?? null);
  return (
    <Pressable
      accessibilityRole={picking ? "checkbox" : "button"}
      accessibilityState={picking ? { checked: picked } : undefined}
      accessibilityLabel={`${title}${c.unread ? `, ${c.unreadCount} unread` : ""}`}
      accessibilityHint={picking ? "Tap to pick or unpick" : "Long-press to pick this chat and others"}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingHorizontal: theme.spacing.lg, paddingVertical: 10, backgroundColor: picked ? theme.colors.fill : pressed ? theme.colors.fill : theme.colors.transparent })}
    >
      {picking ? (
        <View style={{ width: 24, height: 24, borderRadius: 12, alignItems: "center", justifyContent: "center", borderWidth: picked ? 0 : 1.5, borderColor: theme.colors.textSecondary, backgroundColor: picked ? theme.colors.accentInk : theme.colors.transparent }}>
          {picked ? <Icon name="checkmark" size={16} color={theme.colors.onGradient} /> : null}
        </View>
      ) : null}
      <Avatar uri={avatar} handle={c.type === "group" ? null : c.other?.handle} size={56} ring={c.unread} label={`${title}'s photo`} />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          {c.type === "secret" ? <Icon name="lock-closed" size={13} color={theme.colors.textSecondary} /> : null}
          <AppText variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
            {title}
          </AppText>
          {c.type !== "group" && c.other?.isVerified ? <Icon name="checkmark-circle" size={14} color={theme.colors.brand} /> : null}
          {c.streakDays >= 2 ? (
            <AppText variant="caption" tone="accent">
              {` · ${c.streakDays}`}
            </AppText>
          ) : null}
          {c.streakDays >= 2 ? <Icon name="flame" size={13} color={theme.colors.gradient[2]} /> : null}
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          {c.fromMe && c.lastStatus ? (
            <Icon name={c.lastStatus === "sent" ? "checkmark" : "checkmark-done"} size={15} color={c.lastStatus === "seen" ? theme.colors.brand : theme.colors.textSecondary} />
          ) : null}
          <AppText variant="callout" tone={c.unread ? "primary" : "secondary"} numberOfLines={1} style={{ flex: 1, fontFamily: c.unread ? theme.typography.bodyStrong.fontFamily : theme.typography.callout.fontFamily }}>
            {previewFor(c)}
          </AppText>
        </View>
      </View>
      <View style={{ alignItems: "flex-end", gap: 6 }}>
        <AppText variant="caption" tone={c.unread ? "accent" : "secondary"}>
          {chatTime(c.lastAt)}
        </AppText>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {c.muted ? <Icon name="notifications-off" size={14} color={theme.colors.textSecondary} /> : null}
          {c.pinned ? <Icon name="pin" size={14} color={theme.colors.textSecondary} /> : null}
          {c.unread && c.unreadCount > 0 ? (
            <View style={{ minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: theme.colors.accentInk, alignItems: "center", justifyContent: "center" }}>
              <AppText variant="label" style={{ color: theme.colors.onGradient, letterSpacing: 0 }}>
                {c.unreadCount > 99 ? "99+" : String(c.unreadCount)}
              </AppText>
            </View>
          ) : null}
        </View>
      </View>
    </Pressable>
  );
}

/** An incoming friend request with Accept / Decline — the website's Requests tab. */
function RequestRow({ r, busy, onAnswer }: { r: FriendRequest; busy: boolean; onAnswer(accept: boolean): void }) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingHorizontal: theme.spacing.lg, paddingVertical: 10 }}>
      <Avatar uri={r.user.avatarUrl} handle={r.user.handle} size={52} ring={false} label={`${r.user.displayName}'s photo`} />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <AppText variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
            {r.user.displayName}
          </AppText>
          {r.user.isVerified ? <Icon name="checkmark-circle" size={14} color={theme.colors.brand} /> : null}
        </View>
        <AppText variant="caption" tone="secondary" numberOfLines={2}>
          {r.note?.trim() ? `"${r.note.trim()}"` : `@${r.user.handle} wants to be friends`}
        </AppText>
      </View>
      {busy ? (
        <ActivityIndicator color={theme.colors.textSecondary} />
      ) : (
        <View style={{ flexDirection: "row", gap: 6 }}>
          <Pressable accessibilityRole="button" accessibilityLabel={`Accept ${r.user.displayName}`} onPress={() => onAnswer(true)} style={{ paddingHorizontal: 14, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.text }}>
            <AppText variant="bodyStrong" style={{ fontSize: 14, color: theme.colors.background }}>
              Accept
            </AppText>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={`Decline ${r.user.displayName}`} onPress={() => onAnswer(false)} style={{ paddingHorizontal: 12, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: theme.colors.border }}>
            <AppText variant="bodyStrong" style={{ fontSize: 14 }}>
              Decline
            </AppText>
          </Pressable>
        </View>
      )}
    </View>
  );
}

/** The hairline between chats, indented past the avatar like the website's list. */
function ChatSeparator() {
  const { theme } = useTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: theme.colors.border, marginLeft: theme.spacing.lg + 56 + theme.spacing.md, marginRight: theme.spacing.lg }} />;
}

export default function MessagesScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const inbox = useInbox(signedIn, auth.session?.user.id ?? null);
  const [filter, setFilter] = useState<Filter>("all");
  const [showArchived, setShowArchived] = useState(false);
  const [q, setQ] = useState("");
  const [sheet, setSheet] = useState<null | "search" | "starred" | "compose">(null);
  // the full-screen New chat / group / secret chat picker (owner 2026-12-19: full screen, with a People tab for non-friends)
  const [composing, setComposing] = useState<NewMessageKind | null>(null);
  // the chats picked with a long-press (several at once), and what to do with them
  const [pickedIds, setPickedIds] = useState<string[]>([]);
  const [bulk, setBulk] = useState<BulkMode | null>(null);
  const picking = pickedIds.length > 0;
  const topPad = useScrollTopPad(true);
  // The story rings above the search box, as on the website's messages page (one store with the feed's rail).
  const storyRings = useStoryRings(auth.session?.user.id ?? "anon", auth.status === "loading");

  // Incoming friend requests (the Requests tab), refreshed with the inbox.
  const [requests, setRequests] = useState<FriendRequest[]>([]);
  const [answering, setAnswering] = useState<string | null>(null);
  const loadRequests = useCallback(() => {
    if (!signedIn) return;
    getApi()
      .friends()
      .then((r) => setRequests(r.incoming), () => undefined);
  }, [signedIn]);
  useEffect(loadRequests, [loadRequests]);
  const pull = usePullRefresh(inbox.status === "refreshing", () => {
    inbox.refresh();
    loadRequests();
    void refreshStoryRings(auth.session?.user.id ?? "anon");
  });

  const active = useMemo(() => inbox.conversations.filter((c) => !c.archived), [inbox.conversations]);
  // message requests (someone you don't follow and never answered) wait under Requests, not in All (owner 2026-12-19)
  const chatRequests = useMemo(() => active.filter((c) => c.isRequest), [active]);
  const settled = useMemo(() => active.filter((c) => !c.isRequest), [active]);
  const archivedCount = inbox.conversations.length - active.length;
  const counts = useMemo(
    () => ({
      all: settled.length,
      unread: settled.filter((c) => c.unread).length,
      groups: settled.filter((c) => c.type === "group").length,
      requests: requests.length + chatRequests.length,
    }),
    [settled, chatRequests.length, requests.length],
  );
  const shown = useMemo(() => {
    const query = q.trim().toLowerCase();
    let base = showArchived ? inbox.conversations.filter((c) => c.archived) : settled;
    if (!showArchived) {
      if (filter === "unread") base = base.filter((c) => c.unread);
      else if (filter === "groups") base = base.filter((c) => c.type === "group");
      else if (filter === "requests") base = chatRequests;
    }
    if (!query) return base;
    return base.filter((c) => conversationTitle(c).toLowerCase().includes(query) || (c.type !== "group" && c.other?.handle.toLowerCase().includes(query)));
  }, [inbox.conversations, settled, chatRequests, filter, showArchived, q]);
  const shownRequests = filter === "requests" && !showArchived ? requests.filter((r) => !q.trim() || r.user.displayName.toLowerCase().includes(q.trim().toLowerCase())) : [];

  const openChat = (c: Pick<ChatConversation, "id" | "type" | "title" | "avatarUrl" | "other" | "muted">) => {
    if (c.type === "secret") {
      // end-to-end encrypted: opens behind Face ID / the passcode (app/secret/[id].tsx)
      router.push({ pathname: "/secret/[id]", params: { id: c.id, title: conversationTitle(c), avatar: c.other?.avatarUrl ?? "", handle: c.other?.handle ?? "", other: c.other?.id ?? "" } });
      return;
    }
    router.push({
      pathname: "/chat/[id]",
      params: {
        id: c.id,
        title: conversationTitle(c),
        avatar: (c.type === "group" ? c.avatarUrl : c.other?.avatarUrl) ?? "",
        verified: c.other?.isVerified ? "1" : "",
        handle: c.type === "group" ? "" : (c.other?.handle ?? ""),
        group: c.type === "group" ? "1" : "",
        other: c.type === "group" ? "" : (c.other?.id ?? ""),
        muted: c.muted ? "1" : "",
      },
    });
  };
  const openHit = (hit: ChatSearchHit) => {
    setSheet(null);
    const c = inbox.conversations.find((x) => x.id === hit.conversationId);
    if (c) openChat(c);
    else router.push({ pathname: "/chat/[id]", params: { id: hit.conversationId, title: hit.conversationLabel, avatar: hit.conversationAvatarUrl ?? "", group: hit.conversationType === "group" ? "1" : "" } });
  };

  const failed = () => Alert.alert("That didn't save", "Check your connection and try again.");
  const rowMenu = (c: ChatConversation) =>
    choose(conversationTitle(c), [
      { label: c.pinned ? "Unpin" : "Pin to top", run: () => void inbox.setPrefs(c.id, { pinned: !c.pinned }).then((ok) => !ok && failed()) },
      { label: c.muted ? "Unmute" : "Mute", run: () => void inbox.setPrefs(c.id, { muted: !c.muted }).then((ok) => !ok && failed()) },
      { label: c.archived ? "Unarchive" : "Archive", run: () => void inbox.setPrefs(c.id, { archived: !c.archived }).then((ok) => !ok && failed()) },
      {
        label: "Delete chat",
        destructive: true,
        run: () =>
          Alert.alert("Delete this chat?", "It's removed from your inbox. If they message you again, it comes back. They keep their copy.", [
            { text: "Cancel", style: "cancel" },
            { text: "Delete", style: "destructive", onPress: () => void inbox.setPrefs(c.id, { hidden: true }).then((ok) => !ok && failed()) },
          ]),
      },
    ]);

  const pickedChats = useMemo(() => pickedIds.map((id) => inbox.conversations.find((c) => c.id === id)).filter((c): c is ChatConversation => !!c), [pickedIds, inbox.conversations]);
  const pick = (c: ChatConversation) => {
    const next = togglePick(pickedIds, c.id);
    if (next.length === pickedIds.length && !pickedIds.includes(c.id)) Alert.alert(`Up to ${BULK_MAX} chats at once`, "Send to these first, then pick more.");
    setPickedIds(next);
  };
  const stopPicking = () => setPickedIds([]);
  // Android's back button leaves picking before it leaves the screen
  useEffect(() => {
    if (!picking) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => (setPickedIds([]), true));
    return () => sub.remove();
  }, [picking]);

  const answer = async (r: FriendRequest, accept: boolean) => {
    setAnswering(r.id);
    try {
      await getApi().friendAction(r.user.id, accept ? "accept" : "decline");
      setRequests((prev) => prev.filter((x) => x.id !== r.id));
    } catch {
      failed();
    } finally {
      setAnswering(null);
    }
  };

  // owner 2026-12-19: a white card, not the iOS action sheet (Liquid Glass on iOS 26)
  const compose = () => setSheet("compose");
  const myGroups = useMemo(() => inbox.conversations.filter((c) => c.type === "group" && !c.archived), [inbox.conversations]);
  const refusal = (e: unknown, fallback: string) => (e instanceof FrenzsaveError && e.message ? e.message : fallback);
  const startWith = async (people: Pickable[], groupTitle: string) => {
    if (composing === "group") {
      try {
        const { id } = await getApi().createGroup(groupTitle, people.map((p) => p.id));
        setComposing(null);
        inbox.refresh();
        router.push({ pathname: "/chat/[id]", params: { id, title: groupTitle, group: "1" } });
      } catch (e) {
        Alert.alert("Group not created", refusal(e, "Check the name and your connection, then try again."));
      }
      return;
    }
    const [person] = people;
    if (!person) return;
    if (composing === "secret") {
      try {
        const { id } = await getApi().startSecretChat(person.id);
        setComposing(null);
        inbox.refresh();
        router.push({ pathname: "/secret/[id]", params: { id, title: person.displayName, avatar: person.avatarUrl ?? "", handle: person.handle, other: person.id } });
      } catch (e) {
        const notSetUp = e instanceof FrenzsaveError && e.status === 409;
        Alert.alert(notSetUp ? `${person.displayName} hasn't set up Secret Chats` : "Secret chat not started", notSetUp ? "They can turn them on by opening Secret Chats on frenzsave.com or in the app." : "Check your connection and try again.");
      }
      return;
    }
    try {
      const { id } = await getApi().startDirectChat(person.id);
      setComposing(null);
      inbox.refresh();
      router.push({ pathname: "/chat/[id]", params: { id, title: person.displayName, avatar: person.avatarUrl ?? "", verified: person.isVerified ? "1" : "", handle: person.handle, other: person.id } });
    } catch (e) {
      Alert.alert(`Can't message ${person.displayName}`, refusal(e, "Their settings may not allow new messages right now."));
    }
  };

  const header = (
    <View style={{ paddingBottom: theme.spacing.md }}>
      <View style={{ paddingHorizontal: theme.spacing.lg, gap: theme.spacing.md }}>
        <ScreenHeader
          title={showArchived ? "Archived" : "Messages"}
          right={
            signedIn ? (
              <>
                <GlassButton icon="settings-outline" accessibilityLabel="Message settings" size={40} onPress={() => router.push("/account/messages")} />
                <GlassButton icon="search" accessibilityLabel="Search messages" size={40} onPress={() => setSheet("search")} />
                <GlassButton icon="star-outline" accessibilityLabel="Starred messages" size={40} onPress={() => setSheet("starred")} />
                <GlassButton icon="create-outline" accessibilityLabel="New message" size={40} onPress={compose} />
              </>
            ) : undefined
          }
        />
        {signedIn && !showArchived ? (
          <View style={{ marginHorizontal: -theme.spacing.lg }}>
            <StoriesRail rings={storyRings} myId={auth.session?.user.id ?? null} signedIn={signedIn} inset={theme.spacing.lg} />
          </View>
        ) : null}
        {signedIn ? (
          <>
            <GlassSurface style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, height: 42, borderRadius: theme.radius.pill }}>
              <Icon name="search" size={18} color={theme.colors.textSecondary} />
              <TextInput
                accessibilityLabel="Search chats"
                placeholder="Search chats"
                placeholderTextColor={theme.colors.textSecondary}
                value={q}
                onChangeText={setQ}
                autoCorrect={false}
                autoCapitalize="none"
                style={{ flex: 1, color: theme.colors.text, fontFamily: theme.typography.body.fontFamily, fontSize: 16 }}
              />
              {q ? (
                <Pressable accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setQ("")} hitSlop={8}>
                  <Icon name="close-circle" size={18} color={theme.colors.textSecondary} />
                </Pressable>
              ) : null}
            </GlassSurface>
            {showArchived ? (
              <Pressable accessibilityRole="button" onPress={() => setShowArchived(false)} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Icon name="chevron-back" size={18} color={theme.colors.accentInk} />
                <AppText variant="bodyStrong" tone="accent">
                  Back to all chats
                </AppText>
              </Pressable>
            ) : (
              <View accessibilityRole="tablist" style={{ flexDirection: "row", gap: theme.spacing.sm, flexWrap: "wrap" }}>
                {(
                  [
                    ["all", "All"],
                    ["unread", "Unread"],
                    ["groups", "Groups"],
                    ["requests", "Requests"],
                  ] as const
                ).map(([value, label]) => {
                  const on = filter === value;
                  return (
                    <Pressable
                      key={value}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: on }}
                      onPress={() => setFilter(value)}
                      style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, height: 38, borderRadius: theme.radius.pill, backgroundColor: on ? theme.colors.text : theme.colors.surface, borderWidth: 1, borderColor: on ? theme.colors.text : theme.colors.border }}
                    >
                      <AppText variant="bodyStrong" style={{ fontSize: 14, color: on ? theme.colors.background : theme.colors.text }}>
                        {label}
                      </AppText>
                      {counts[value] > 0 ? (
                        <AppText variant="caption" style={{ color: on ? theme.colors.background : value === "requests" ? theme.colors.accentInk : theme.colors.textSecondary }}>
                          {counts[value]}
                        </AppText>
                      ) : null}
                    </Pressable>
                  );
                })}
                {archivedCount > 0 ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Archived chats, ${archivedCount}`}
                    onPress={() => setShowArchived(true)}
                    style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, height: 38, borderRadius: theme.radius.pill, backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border }}
                  >
                    <Icon name="archive-outline" size={16} color={theme.colors.text} />
                    <AppText variant="bodyStrong" style={{ fontSize: 14 }}>
                      Archived
                    </AppText>
                    <AppText variant="caption" tone="secondary">
                      {archivedCount}
                    </AppText>
                  </Pressable>
                ) : null}
              </View>
            )}
          </>
        ) : null}
      </View>
    </View>
  );

  let empty: React.ReactElement;
  if (auth.status === "loading" || (signedIn && inbox.status === "loading")) {
    empty = <ActivityIndicator style={{ marginTop: theme.spacing.xxl }} color={theme.colors.textSecondary} />;
  } else if (!signedIn) {
    empty = (
      <Card style={{ marginHorizontal: theme.spacing.lg }}>
        <EmptyState icon="chatbubbles-outline" title="Your chats live here" body="Sign in to message friends, share reels and keep your streaks going." tag={null} action={<Button label="Sign in" onPress={() => router.push("/sign-in")} />} />
      </Card>
    );
  } else if (inbox.status === "error") {
    empty = (
      <Card style={{ marginHorizontal: theme.spacing.lg }}>
        <EmptyState icon="cloud-offline-outline" title="Can't load your chats" body={inbox.error ?? "Try again in a moment."} tag={null} action={<Button label="Try again" variant="outline" icon="refresh" onPress={() => void inbox.refresh()} />} />
      </Card>
    );
  } else {
    const [title, body] = q.trim()
      ? [`No chats match "${q.trim()}"`, "Tap the search button to search inside messages."]
      : showArchived
        ? ["No archived chats", "Long-press a chat and tap Archive to tuck it away here."]
        : filter === "requests"
          ? ["No requests", "Friend requests and messages from people you don't follow show up here."]
          : filter === "unread"
            ? ["You're all caught up", "Nothing unread right now."]
            : filter === "groups"
              ? ["No group chats", "Tap the pencil and choose New group to start one."]
              : ["No chats yet", "Tap the pencil to message a friend."];
    empty = (
      <Card style={{ marginHorizontal: theme.spacing.lg }}>
        <EmptyState icon="chatbubble-ellipses-outline" title={title} body={body} tag={null} />
      </Card>
    );
  }

  type Item = { kind: "chat"; c: ChatConversation } | { kind: "request"; r: FriendRequest };
  const items: Item[] =
    filter === "requests" && !showArchived
      ? [...shownRequests.map((r): Item => ({ kind: "request", r })), ...shown.map((c): Item => ({ kind: "chat", c }))]
      : shown.map((c) => ({ kind: "chat", c }));

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <FlatList
        data={items}
        keyExtractor={(i) => (i.kind === "chat" ? i.c.id : `req-${i.r.id}`)}
        extraData={pickedIds}
        renderItem={({ item }) =>
          item.kind === "chat" ? (
            <Row c={item.c} picking={picking} picked={pickedIds.includes(item.c.id)} onPress={() => (picking ? pick(item.c) : openChat(item.c))} onLongPress={() => pick(item.c)} />
          ) : (
            <RequestRow r={item.r} busy={answering === item.r.id} onAnswer={(a) => void answer(item.r, a)} />
          )
        }
        ItemSeparatorComponent={ChatSeparator}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          signedIn ? (
            <RefreshControl {...pull} tintColor={theme.colors.accentInk} />
          ) : undefined
        }
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingTop: topPad, paddingBottom: picking ? 200 : theme.spacing.xxxl }}
      />

      {picking ? (
        <View pointerEvents="box-none" style={{ position: "absolute", left: theme.spacing.lg, right: theme.spacing.lg, bottom: 104 }}>
          <GlassSurface style={{ borderRadius: 26, padding: 10, gap: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 6 }}>
              <AppText variant="bodyStrong" style={{ flex: 1 }} accessibilityLiveRegion="polite">
                {pickedIds.length === 1 ? "1 chat picked" : `${pickedIds.length} chats picked`}
              </AppText>
              <Pressable accessibilityRole="button" accessibilityLabel="Stop picking" onPress={stopPicking} hitSlop={10}>
                <AppText variant="bodyStrong" tone="accent">
                  Cancel
                </AppText>
              </Pressable>
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {(
                [
                  { key: "message", icon: "paper-plane-outline", label: "Send" },
                  { key: "group", icon: "people-outline", label: "Group" },
                  { key: "announcement", icon: "megaphone-outline", label: "Announce" },
                ] as const
              ).map((a) => (
                <GlassButton key={a.key} icon={a.icon} label={a.label} accessibilityLabel={a.key === "message" ? "Send a message to each" : a.key === "group" ? "Make a group with these people" : "Send an announcement"} onPress={() => setBulk(a.key)} />
              ))}
              {pickedChats.length === 1 ? <GlassButton icon="ellipsis-horizontal" accessibilityLabel="More: pin, mute, archive or delete" size={44} onPress={() => (rowMenu(pickedChats[0]!), stopPicking())} /> : null}
            </View>
          </GlassSurface>
        </View>
      ) : null}
      <BulkSheet
        mode={bulk}
        picked={pickedChats}
        onClose={() => setBulk(null)}
        onDone={(r) => {
          setBulk(null);
          stopPicking();
          inbox.refresh();
          if (r.kind === "group") router.push({ pathname: "/chat/[id]", params: { id: r.id, title: r.title, group: "1" } });
          else Alert.alert("Sent", "Your message went to each chat.");
        }}
      />

      <ChatSearchSheet visible={sheet === "search"} onClose={() => setSheet(null)} onOpen={openHit} />
      <StarredSheet visible={sheet === "starred"} onClose={() => setSheet(null)} onOpen={openHit} />
      <NewMessageMenu
        visible={sheet === "compose"}
        onClose={() => setSheet(null)}
        onPick={(kind) => {
          setSheet(null);
          setComposing(kind);
        }}
      />
      <NewMessageScreen
        kind={composing}
        myId={auth.session?.user.id ?? null}
        groups={myGroups}
        onClose={() => setComposing(null)}
        onOpenGroup={(c) => {
          setComposing(null);
          openChat(c);
        }}
        onDone={startWith}
      />
    </View>
  );
}
