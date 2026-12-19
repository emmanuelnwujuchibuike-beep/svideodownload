/**
 * The comment box's extra tools (comment-tools.ts says what and why): the tool row, the mood chips, the AI writing
 * assist, and @mention suggestions. CommentParts.tsx's CommentComposer lays them out.
 */
import { COMMENT_MOODS, type PersonCard } from "@frenzsave/sdk";
import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";

import { AppText, Avatar, Icon } from "@/components/ui";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

import { ASSIST_LANGUAGES } from "./comment-tools";

type IconName = React.ComponentProps<typeof Icon>["name"];

export function ToolChip({ icon, label, onPress, active, busy }: { icon: IconName; label: string; onPress(): void; active?: boolean; busy?: boolean }) {
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active, busy: !!busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 6, height: 34, paddingHorizontal: 12, borderRadius: theme.radius.pill, backgroundColor: active ? theme.colors.accentSoft : theme.colors.fill, opacity: pressed || busy ? 0.6 : 1 })}
    >
      {busy ? <ActivityIndicator size="small" color={theme.colors.textSecondary} /> : <Icon name={icon} size={16} color={active ? theme.colors.accentInk : theme.colors.text} />}
      <AppText variant="caption" style={{ fontFamily: theme.typography.bodyStrong.fontFamily, color: active ? theme.colors.accentInk : theme.colors.text }}>
        {label}
      </AppText>
    </Pressable>
  );
}

/** A small attached thing above the box (mood, place, quote), with an × to drop it. */
export function AttachedChip({ text, onRemove, removeLabel }: { text: string; onRemove(): void; removeLabel: string }) {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", maxWidth: "100%", paddingLeft: 12, paddingRight: 6, height: 30, borderRadius: theme.radius.pill, backgroundColor: theme.colors.accentSoft }}>
      <AppText variant="caption" numberOfLines={1} style={{ color: theme.colors.accentInk, flexShrink: 1 }}>
        {text}
      </AppText>
      <Pressable accessibilityRole="button" accessibilityLabel={removeLabel} hitSlop={8} onPress={onRemove}>
        <Icon name="close" size={14} color={theme.colors.accentInk} />
      </Pressable>
    </View>
  );
}

export function MoodChips({ value, onPick }: { value: string | null; onPick(id: string | null): void }) {
  const { theme } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: theme.spacing.xs }} keyboardShouldPersistTaps="handled">
      {COMMENT_MOODS.map((m) => (
        <Pressable
          key={m.id}
          accessibilityRole="button"
          accessibilityLabel={`Mood: ${m.label}`}
          accessibilityState={{ selected: value === m.id }}
          onPress={() => onPick(value === m.id ? null : m.id)}
          style={{ flexDirection: "row", alignItems: "center", gap: 4, height: 32, paddingHorizontal: 12, borderRadius: theme.radius.pill, borderWidth: 1, borderColor: value === m.id ? theme.colors.accent : theme.colors.border, backgroundColor: value === m.id ? theme.colors.accentSoft : theme.colors.transparent }}
        >
          <AppText>{m.emoji}</AppText>
          <AppText variant="caption">{m.label}</AppText>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/** AI writing assist: polish the draft, or translate it; "Use this" puts the suggestion in the box. */
export function AssistPanel({ draft, onUse, onClose }: { draft: string; onUse(text: string): void; onClose(): void }) {
  const { theme } = useTheme();
  const [busy, setBusy] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (mode: "polish" | "translate", language?: string) => {
    if (!draft.trim()) return setError("Write something first.");
    setBusy(language ?? mode);
    setError(null);
    try {
      const r = await getApi().commentAssist(draft.trim(), mode, language);
      setSuggestion(r.text);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : "Couldn't get a suggestion. Try again.");
    } finally {
      setBusy(null);
    }
  };
  return (
    <View style={{ gap: theme.spacing.sm, padding: theme.spacing.md, borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <Icon name="create-outline" size={15} color={theme.colors.textSecondary} />
        <AppText variant="caption" tone="secondary" style={{ flex: 1, fontFamily: theme.typography.bodyStrong.fontFamily }}>
          AI writing assist
        </AppText>
        <Pressable accessibilityRole="button" accessibilityLabel="Close writing assist" hitSlop={8} onPress={onClose}>
          <AppText variant="caption" tone="secondary">
            Close
          </AppText>
        </Pressable>
      </View>
      {suggestion ? (
        <>
          <AppText variant="callout">{suggestion}</AppText>
          <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
            <ToolChip icon="checkmark" label="Use this" active onPress={() => (onUse(suggestion), onClose())} />
            <ToolChip icon="arrow-back" label="Back" onPress={() => setSuggestion(null)} />
          </View>
        </>
      ) : (
        <>
          <View style={{ flexDirection: "row" }}>
            <ToolChip icon="sparkles-outline" label="Polish" busy={busy === "polish"} onPress={() => void run("polish")} />
          </View>
          <AppText variant="caption" tone="secondary">
            Translate to…
          </AppText>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.xs }}>
            {ASSIST_LANGUAGES.map((l) => (
              <ToolChip key={l} icon="language-outline" label={l} busy={busy === l} onPress={() => void run("translate", l)} />
            ))}
          </View>
        </>
      )}
      {error ? (
        <AppText variant="caption" tone="danger">
          {error}
        </AppText>
      ) : null}
    </View>
  );
}

/** People matching the @word being typed; tapping one puts their handle in the box. */
export function MentionList({ query, onPick }: { query: string; onPick(handle: string): void }) {
  const { theme } = useTheme();
  const [people, setPeople] = useState<{ q: string; list: PersonCard[] } | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    const t = setTimeout(() => {
      getApi()
        .search(query, ctl.signal, "people")
        .then(
          (r) => !ctl.signal.aborted && setPeople({ q: query, list: r.people.slice(0, 6) }),
          () => undefined,
        );
    }, 200);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [query]);
  const list = people?.q === query ? people.list : [];
  if (!list.length) return null;
  return (
    <View accessibilityLabel="People to mention" style={{ borderRadius: theme.radius.lg, borderWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface, overflow: "hidden" }}>
      {list.map((p) => (
        <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={`Mention ${p.displayName}`} onPress={() => onPick(p.handle)} style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: pressed ? theme.colors.fill : theme.colors.transparent })}>
          <Avatar uri={p.avatarUrl} handle={p.handle} size={28} ring={false} label={`${p.displayName}'s photo`} />
          <View style={{ flex: 1 }}>
            <AppText variant="callout" numberOfLines={1}>
              {p.displayName}
            </AppText>
            <AppText variant="caption" tone="secondary" numberOfLines={1}>
              @{p.handle}
            </AppText>
          </View>
        </Pressable>
      ))}
    </View>
  );
}
