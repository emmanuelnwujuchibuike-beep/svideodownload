/**
 * Starting a conversation from the inbox's pencil (owner 2026-12-19):
 *
 *   NewMessageMenu    a plain white card — New chat, New group, New secret chat, Cancel — in place of the
 *                     iOS action sheet (which draws as Liquid Glass on iOS 26)
 *   NewMessageScreen  a full-screen picker with three tabs: Friends, People (everyone else — suggestions,
 *                     or search results once you type) and Groups (your group chats; New chat only)
 *
 * People who aren't your friends can be messaged: /api/conversations/direct turns a chat they don't accept
 * yet into a message request rather than refusing it, and the server says so plainly when it does refuse.
 */
import type { ChatConversation, FriendUser, PersonCard } from "@frenzsave/sdk";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, Modal, Pressable, ScrollView, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText, Avatar, Button, Icon, Segmented, type IconName } from "@/components/ui";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

export type NewMessageKind = "chat" | "group" | "secret";

/** Someone to start a chat with: a friend or anyone else (the fields every card shares). */
export type Pickable = Pick<FriendUser, "id" | "handle" | "displayName" | "avatarUrl" | "isVerified">;

const MENU: { kind: NewMessageKind; label: string; icon: IconName }[] = [
  { kind: "chat", label: "New chat", icon: "chatbubble-outline" },
  { kind: "group", label: "New group", icon: "people-outline" },
  { kind: "secret", label: "New secret chat", icon: "lock-closed-outline" },
];

/** The pencil's menu: a white card over a soft scrim. Tap outside or Cancel to close. */
export function NewMessageMenu({ visible, onClose, onPick }: { visible: boolean; onClose(): void; onPick(kind: NewMessageKind): void }) {
  const { theme } = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={{ flex: 1, justifyContent: "center", padding: theme.spacing.xl }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={{ position: "absolute", top: 0, right: 0, bottom: 0, left: 0, backgroundColor: theme.colors.mediaScrimSoft }} />
        <View
          accessibilityViewIsModal
          style={{ backgroundColor: theme.colors.surface, borderRadius: 24, borderWidth: 1, borderColor: theme.colors.border, paddingVertical: theme.spacing.sm, overflow: "hidden", ...theme.shadows.floating }}
        >
          <AppText variant="heading" accessibilityRole="header" style={{ textAlign: "center", paddingVertical: theme.spacing.md }}>
            New message
          </AppText>
          {MENU.map((m) => (
            <Pressable
              key={m.kind}
              accessibilityRole="button"
              accessibilityLabel={m.label}
              onPress={() => onPick(m.kind)}
              style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingHorizontal: theme.spacing.lg, minHeight: 54, backgroundColor: pressed ? theme.colors.fill : theme.colors.transparent })}
            >
              <View style={{ width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: theme.colors.fill }}>
                <Icon name={m.icon} size={18} color={theme.colors.text} />
              </View>
              <AppText variant="bodyStrong" style={{ flex: 1 }}>
                {m.label}
              </AppText>
              <Icon name="chevron-forward" size={18} color={theme.colors.textSecondary} />
            </Pressable>
          ))}
          <View style={{ height: 1, backgroundColor: theme.colors.border, marginTop: theme.spacing.sm }} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Cancel"
            onPress={onClose}
            style={({ pressed }) => ({ minHeight: 52, alignItems: "center", justifyContent: "center", backgroundColor: pressed ? theme.colors.fill : theme.colors.transparent })}
          >
            <AppText variant="bodyStrong" tone="secondary">
              Cancel
            </AppText>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

type Tab = "friends" | "people" | "groups";

const TITLES: Record<NewMessageKind, string> = { chat: "New chat", group: "New group", secret: "New secret chat" };

/** The full-screen picker. One person starts a chat (or secret chat); a group takes several, from either tab. */
export function NewMessageScreen(props: {
  kind: NewMessageKind | null;
  myId: string | null;
  /** Your group chats, for the Groups tab (New chat only). */
  groups: ChatConversation[];
  onClose(): void;
  onOpenGroup(c: ChatConversation): void;
  onDone(people: Pickable[], groupTitle: string): Promise<void>;
}) {
  const { theme } = useTheme();
  return (
    <Modal visible={!!props.kind} animationType="slide" presentationStyle="fullScreen" onRequestClose={props.onClose} statusBarTranslucent>
      <View style={{ flex: 1, backgroundColor: theme.colors.surface }}>{props.kind ? <NewMessageBody {...props} kind={props.kind} /> : null}</View>
    </Modal>
  );
}

function NewMessageBody({ kind, myId, groups, onClose, onOpenGroup, onDone }: Parameters<typeof NewMessageScreen>[0] & { kind: NewMessageKind }) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const multi = kind === "group";
  const tabs: { value: Tab; label: string }[] = kind === "chat" ? [{ value: "friends", label: "Friends" }, { value: "people", label: "People" }, { value: "groups", label: "Groups" }] : [{ value: "friends", label: "Friends" }, { value: "people", label: "People" }];
  const [tab, setTab] = useState<Tab>("friends");
  const [q, setQ] = useState("");
  const [groupTitle, setGroupTitle] = useState("");
  const [picked, setPicked] = useState<Pickable[]>([]);
  const [busy, setBusy] = useState(false);

  const [friends, setFriends] = useState<FriendUser[] | null>(null);
  useEffect(() => {
    let live = true;
    getApi()
      .friends()
      .then((r) => live && setFriends(r.friends.map((f) => f.user)), () => live && setFriends([]));
    return () => {
      live = false;
    };
  }, []);
  const friendIds = useMemo(() => new Set((friends ?? []).map((f) => f.id)), [friends]);

  // People: suggestions until you type two letters, then search; friends and you are left to the Friends tab.
  const term = q.trim();
  const [suggested, setSuggested] = useState<PersonCard[] | null>(null);
  const [found, setFound] = useState<{ q: string; people: PersonCard[] } | null>(null);
  useEffect(() => {
    if (tab !== "people" || suggested) return;
    let live = true;
    getApi()
      .peopleSuggestions(30)
      .then((r) => live && setSuggested(r), () => live && setSuggested([]));
    return () => {
      live = false;
    };
  }, [tab, suggested]);
  useEffect(() => {
    if (tab !== "people" || term.length < 2) return;
    let live = true;
    const timer = setTimeout(() => {
      getApi()
        .search(term, undefined, "people")
        .then((r) => live && setFound({ q: term, people: r.people }), () => live && setFound({ q: term, people: [] }));
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [tab, term]);

  const match = (name: string, handle: string) => !term || name.toLowerCase().includes(term.toLowerCase()) || handle.toLowerCase().includes(term.toLowerCase());
  const shownFriends = useMemo(() => (friends === null ? null : friends.filter((u) => match(u.displayName, u.handle))), [friends, term]); // eslint-disable-line react-hooks/exhaustive-deps
  const shownPeople = useMemo(() => {
    const src = term.length >= 2 ? (found?.q === term ? found.people : null) : suggested;
    return src === null ? null : src.filter((p) => p.id !== myId && !friendIds.has(p.id));
  }, [term, found, suggested, myId, friendIds]);
  const shownGroups = useMemo(() => groups.filter((g) => match(g.title ?? "", "")), [groups, term]); // eslint-disable-line react-hooks/exhaustive-deps

  const done = async (people: Pickable[]) => {
    setBusy(true);
    try {
      await onDone(people, groupTitle.trim());
    } finally {
      setBusy(false);
    }
  };
  const tap = (u: Pickable) => {
    if (!multi) return void done([u]);
    setPicked((p) => (p.some((x) => x.id === u.id) ? p.filter((x) => x.id !== u.id) : [...p, u]));
  };

  const personRow = ({ item }: { item: Pickable }) => {
    const on = picked.some((x) => x.id === item.id);
    return (
      <Pressable
        accessibilityRole={multi ? "checkbox" : "button"}
        accessibilityState={multi ? { checked: on } : undefined}
        disabled={busy}
        onPress={() => tap(item)}
        style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingHorizontal: theme.spacing.lg, paddingVertical: 9, backgroundColor: pressed ? theme.colors.fill : theme.colors.transparent })}
      >
        <Avatar uri={item.avatarUrl} size={48} ring={false} label={`${item.displayName}'s photo`} />
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <AppText variant="bodyStrong" numberOfLines={1} style={{ flexShrink: 1 }}>
              {item.displayName}
            </AppText>
            {item.isVerified ? <Icon name="checkmark-circle" size={15} color={theme.colors.brand} /> : null}
          </View>
          <AppText variant="caption" tone="secondary" numberOfLines={1}>
            @{item.handle}
          </AppText>
        </View>
        {multi ? <Icon name={on ? "checkmark-circle" : "ellipse-outline"} size={24} color={on ? theme.colors.brand : theme.colors.border} /> : null}
      </Pressable>
    );
  };

  const empty = (text: string) => <AppText tone="secondary" style={{ textAlign: "center", padding: theme.spacing.xl }}>{text}</AppText>;
  const loading = <ActivityIndicator style={{ margin: theme.spacing.xl }} color={theme.colors.textSecondary} />;

  let list;
  if (tab === "friends") {
    list = shownFriends === null ? loading : <FlatList data={shownFriends} keyExtractor={(u) => u.id} keyboardShouldPersistTaps="handled" renderItem={personRow} ListEmptyComponent={empty(friends?.length ? "No friends match." : "No friends yet. Find people in the People tab.")} />;
  } else if (tab === "people") {
    list =
      shownPeople === null ? (
        loading
      ) : (
        <FlatList
          data={shownPeople}
          keyExtractor={(u) => u.id}
          keyboardShouldPersistTaps="handled"
          renderItem={personRow}
          ListHeaderComponent={
            shownPeople.length ? (
              <AppText variant="caption" tone="secondary" style={{ paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.xs }}>
                {term.length >= 2 ? "Results" : "Suggested for you"} · not your friends yet
              </AppText>
            ) : undefined
          }
          ListEmptyComponent={empty(term.length >= 2 ? "No one found." : term ? "Type at least two letters to search." : "Search for anyone by name or @handle.")}
        />
      );
  } else {
    list = (
      <FlatList
        data={shownGroups}
        keyExtractor={(g) => g.id}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={empty(groups.length ? "No groups match." : "You're not in any groups yet.")}
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => onOpenGroup(item)}
            style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingHorizontal: theme.spacing.lg, paddingVertical: 9, backgroundColor: pressed ? theme.colors.fill : theme.colors.transparent })}
          >
            <Avatar uri={item.avatarUrl} size={48} ring={false} label={`${item.title ?? "Group"} photo`} />
            <AppText variant="bodyStrong" numberOfLines={1} style={{ flex: 1 }}>
              {item.title || "Group"}
            </AppText>
            <Icon name="chevron-forward" size={18} color={theme.colors.textSecondary} />
          </Pressable>
        )}
      />
    );
  }

  return (
    <View style={{ flex: 1, paddingTop: insets.top }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: theme.spacing.sm, height: 52 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={8} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
          <Icon name="close" size={26} color={theme.colors.text} />
        </Pressable>
        <AppText variant="heading" accessibilityRole="header" style={{ flex: 1, textAlign: "center" }}>
          {TITLES[kind]}
        </AppText>
        <View style={{ width: 44 }} />
      </View>

      {multi ? (
        <TextInput
          accessibilityLabel="Group name"
          placeholder="Group name"
          placeholderTextColor={theme.colors.textSecondary}
          value={groupTitle}
          onChangeText={setGroupTitle}
          maxLength={60}
          style={{ marginHorizontal: theme.spacing.lg, marginBottom: theme.spacing.sm, backgroundColor: theme.colors.fill, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, color: theme.colors.text, fontFamily: theme.typography.body.fontFamily, fontSize: 16 }}
        />
      ) : null}

      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginHorizontal: theme.spacing.lg, marginBottom: theme.spacing.sm, paddingHorizontal: 12, height: 44, borderRadius: theme.radius.pill, backgroundColor: theme.colors.fill }}>
        <Icon name="search" size={18} color={theme.colors.textSecondary} />
        <TextInput
          accessibilityLabel="Search"
          placeholder={tab === "groups" ? "Search groups" : tab === "people" ? "Search people" : "Search friends"}
          placeholderTextColor={theme.colors.textSecondary}
          value={q}
          onChangeText={setQ}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          style={{ flex: 1, color: theme.colors.text, fontFamily: theme.typography.body.fontFamily, fontSize: 16 }}
        />
        {q ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Clear" onPress={() => setQ("")} hitSlop={8}>
            <Icon name="close-circle" size={18} color={theme.colors.textSecondary} />
          </Pressable>
        ) : null}
      </View>

      <View style={{ marginHorizontal: theme.spacing.lg, marginBottom: theme.spacing.sm }}>
        <Segmented<Tab> label="Who to message" options={tabs} value={tab} onChange={setTab} />
      </View>

      {multi && picked.length ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={{ gap: theme.spacing.sm, paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.sm }}>
          {picked.map((p) => (
            <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={`Remove ${p.displayName}`} onPress={() => tap(p)} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 4, paddingRight: 10, height: 34, borderRadius: 17, backgroundColor: theme.colors.fill }}>
              <Avatar uri={p.avatarUrl} size={26} ring={false} label={`${p.displayName}'s photo`} />
              <AppText variant="caption" numberOfLines={1} style={{ maxWidth: 110 }}>
                {p.displayName}
              </AppText>
              <Icon name="close" size={14} color={theme.colors.textSecondary} />
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      <View style={{ flex: 1 }}>{list}</View>

      {multi ? (
        <View style={{ paddingHorizontal: theme.spacing.lg, paddingTop: theme.spacing.sm, paddingBottom: Math.max(insets.bottom, theme.spacing.md) }}>
          <Button label={picked.length ? `Create group (${picked.length})` : "Create group"} disabled={!picked.length || !groupTitle.trim() || busy} loading={busy} onPress={() => void done(picked)} />
        </View>
      ) : null}
    </View>
  );
}
