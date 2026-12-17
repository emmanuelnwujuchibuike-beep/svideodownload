import type { ChatConversation } from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { useMemo, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Pressable, RefreshControl, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { useAuth } from "@/auth/AuthProvider";
import { AppText, Avatar, BrandBand, Button, Card, EmptyState, Icon, ScreenHeader } from "@/components/ui";
import { conversationTitle, previewFor, SECRET_NOTE } from "@/features/chat/chat-state";
import { useInbox } from "@/features/chat/use-chat";
import { chatTime } from "@/lib/format";
import { useTheme } from "@/theme/ThemeProvider";

type Filter = "all" | "unread" | "groups";

function Row({ c, onPress }: { c: ChatConversation; onPress(): void }) {
  const { theme } = useTheme();
  const title = conversationTitle(c);
  const avatar = c.type === "group" ? c.avatarUrl : (c.other?.avatarUrl ?? null);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}${c.unread ? `, ${c.unreadCount} unread` : ""}`}
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: theme.spacing.md, paddingHorizontal: theme.spacing.lg, paddingVertical: 10, backgroundColor: pressed ? theme.colors.fill : theme.colors.transparent })}
    >
      <Avatar uri={avatar} size={56} ring={c.unread} label={`${title}'s photo`} />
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

export default function MessagesScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const inbox = useInbox(signedIn, auth.session?.user.id ?? null);
  const [filter, setFilter] = useState<Filter>("all");

  const counts = useMemo(
    () => ({
      all: inbox.conversations.length,
      unread: inbox.conversations.filter((c) => c.unread).length,
      groups: inbox.conversations.filter((c) => c.type === "group").length,
    }),
    [inbox.conversations],
  );
  const shown = inbox.conversations.filter((c) => (filter === "unread" ? c.unread : filter === "groups" ? c.type === "group" : true));

  const open = (c: ChatConversation) => {
    if (c.type === "secret") {
      Alert.alert("Secret chat", SECRET_NOTE);
      return;
    }
    router.push({
      pathname: "/chat/[id]",
      params: { id: c.id, title: conversationTitle(c), avatar: (c.type === "group" ? c.avatarUrl : c.other?.avatarUrl) ?? "", verified: c.other?.isVerified ? "1" : "", handle: c.other?.handle ?? "", group: c.type === "group" ? "1" : "" },
    });
  };

  const header = (
    <View style={{ paddingHorizontal: theme.spacing.lg, gap: theme.spacing.lg, paddingBottom: theme.spacing.md }}>
      <ScreenHeader title="Messages" />
      {signedIn ? (
        <View accessibilityRole="tablist" style={{ flexDirection: "row", gap: theme.spacing.sm }}>
          {(
            [
              ["all", "All"],
              ["unread", "Unread"],
              ["groups", "Groups"],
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
                  <AppText variant="caption" style={{ color: on ? theme.colors.background : theme.colors.textSecondary }}>
                    {counts[value]}
                  </AppText>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}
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
    empty = (
      <Card style={{ marginHorizontal: theme.spacing.lg }}>
        <EmptyState
          icon="chatbubble-ellipses-outline"
          title={filter === "all" ? "No chats yet" : filter === "unread" ? "You're all caught up" : "No group chats"}
          body={filter === "all" ? "Start a chat from someone's profile on frenzsave.com, and it shows up here." : "Nothing here right now."}
          tag={null}
        />
      </Card>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <BrandBand />
      <SafeAreaView edges={["top"]} style={{ flex: 1 }}>
        <FlatList
          data={shown}
          keyExtractor={(c) => c.id}
          renderItem={({ item }) => <Row c={item} onPress={() => open(item)} />}
          ListHeaderComponent={header}
          ListEmptyComponent={empty}
          refreshControl={signedIn ? <RefreshControl refreshing={inbox.status === "refreshing"} onRefresh={() => void inbox.refresh()} tintColor={theme.colors.accentInk} /> : undefined}
          contentInsetAdjustmentBehavior="automatic"
          contentContainerStyle={{ paddingBottom: theme.spacing.xxxl }}
        />
      </SafeAreaView>
    </View>
  );
}
