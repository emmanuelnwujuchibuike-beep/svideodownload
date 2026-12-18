/**
 * The pieces Explore, Add friends and Search share: a person row whose button follows the server's friendship
 * state (friend-state.ts), the glass search field, and the friend actions.
 */
import { FrenzsaveError, type FriendshipState, type SearchResults } from "@frenzsave/sdk";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, TextInput, View } from "react-native";

import { useAuth } from "@/auth/AuthProvider";
import { GlassSurface } from "@/components/Glass";
import { AppText, Avatar, Icon } from "@/components/ui";
import { buttonFor, type FriendStates } from "@/features/explore/friend-state";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

export function messageFor(e: unknown): string {
  return e instanceof FrenzsaveError && e.message
    ? e.message
    : "Something didn't load. Pull down or try again.";
}

export function PersonRow({
  name,
  handle,
  avatarUrl,
  verified,
  sub,
  state,
  busy,
  onAction,
}: {
  name: string;
  handle: string;
  avatarUrl: string | null;
  verified: boolean;
  sub?: string | null;
  state: FriendshipState;
  busy: boolean;
  onAction(action: "request" | "cancel" | "accept"): void;
}) {
  const { theme } = useTheme();
  const router = useRouter();
  const b = buttonFor(state);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name}, @${handle}`}
      onPress={() => router.push({ pathname: "/u/[handle]", params: { handle } })}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: theme.spacing.md,
        paddingVertical: 10,
      }}
    >
      <Avatar
        uri={avatarUrl}
        size={52}
        ring={false}
        label={`${name}'s photo`}
      />
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <AppText
            variant="bodyStrong"
            numberOfLines={1}
            style={{ flexShrink: 1 }}
          >
            {name}
          </AppText>
          {verified ? (
            <Icon
              name="checkmark-circle"
              size={15}
              color={theme.colors.brand}
            />
          ) : null}
        </View>
        <AppText variant="caption" tone="secondary" numberOfLines={1}>
          @{handle}
          {sub ? ` · ${sub}` : ""}
        </AppText>
      </View>
      {b.action || state === "friends" ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${b.label}: ${name}`}
          disabled={!b.action || busy}
          onPress={() => b.action && onAction(b.action)}
          style={({ pressed }) => ({
            minWidth: 104,
            height: 38,
            paddingHorizontal: 14,
            borderRadius: theme.radius.pill,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: b.quiet ? theme.colors.fill : theme.colors.text,
            opacity: busy ? 0.5 : pressed ? 0.8 : 1,
          })}
        >
          {busy ? (
            <ActivityIndicator
              size="small"
              color={b.quiet ? theme.colors.text : theme.colors.background}
            />
          ) : (
            <AppText
              variant="bodyStrong"
              style={{
                fontSize: 14,
                color: b.quiet ? theme.colors.text : theme.colors.background,
              }}
            >
              {b.label}
            </AppText>
          )}
        </Pressable>
      ) : null}
    </Pressable>
  );
}


/** The Liquid Glass search field. With `onPress` it is a button that opens the Search page instead of a field. */
export function SearchField({
  value,
  onChangeText,
  placeholder,
  autoFocus,
  onPress,
}: {
  value?: string;
  onChangeText?(text: string): void;
  placeholder: string;
  autoFocus?: boolean;
  onPress?(): void;
}) {
  const { theme } = useTheme();
  const shape = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: theme.spacing.sm,
    minHeight: 48,
    paddingHorizontal: theme.spacing.lg,
    borderRadius: theme.radius.pill,
  };
  if (onPress) {
    return (
      <Pressable accessibilityRole="search" accessibilityLabel={placeholder} onPress={onPress}>
        <GlassSurface interactive style={shape}>
          <Icon name="search" size={18} color={theme.colors.textSecondary} />
          <AppText tone="secondary" style={{ flex: 1 }}>
            {placeholder}
          </AppText>
        </GlassSurface>
      </Pressable>
    );
  }
  return (
    <GlassSurface style={shape}>
      <Icon name="search" size={18} color={theme.colors.textSecondary} />
      <TextInput
        accessibilityLabel={placeholder}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.textSecondary}
        value={value}
        onChangeText={onChangeText}
        autoFocus={autoFocus}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
        style={{ flex: 1, color: theme.colors.text, fontFamily: theme.typography.body.fontFamily, fontSize: 16, paddingVertical: 12 }}
      />
      {value ? (
        <Pressable accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={8} onPress={() => onChangeText?.("")}>
          <Icon name="close-circle" size={18} color={theme.colors.textSecondary} />
        </Pressable>
      ) : null}
    </GlassSurface>
  );
}

/** Send, cancel, accept or decline a friend request; the row then shows the server's new state. */
export function useFriendActions() {
  const router = useRouter();
  const auth = useAuth();
  const signedIn = auth.status === "signed-in";
  const [states, setStates] = useState<FriendStates>({});
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  async function act(userId: string, action: "request" | "cancel" | "accept" | "decline", source: "search" | "suggestion" | "other") {
    if (!signedIn) {
      router.push("/sign-in");
      return;
    }
    setError(null);
    setBusy((b) => ({ ...b, [userId]: true }));
    try {
      const api = getApi();
      const res = action === "cancel" ? await api.friendRemove(userId) : await api.friendAction(userId, action, source);
      setStates((s) => ({ ...s, [userId]: res.state }));
    } catch (e) {
      setError(messageFor(e));
    } finally {
      setBusy((b) => ({ ...b, [userId]: false }));
    }
  }
  return { states, busy, error, act };
}

/** Search as you type (website /api/search), 300 ms after the last key, from two characters. */
export function useSearch() {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ q: string; data: SearchResults | null; error: string | null } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  function onType(text: string) {
    setQuery(text);
    if (timer.current) clearTimeout(timer.current);
    const q = text.trim();
    if (q.length < 2) {
      setResults(null);
      return;
    }
    timer.current = setTimeout(() => {
      getApi()
        .search(q)
        .then(
          (data) => setResults({ q, data, error: null }),
          (e: unknown) => setResults({ q, data: null, error: messageFor(e) }),
        );
    }, 300);
  }
  const searching = query.trim().length >= 2;
  const current = results && results.q === query.trim() ? results : null;
  return { query, onType, searching, current };
}
