/**
 * What to do with the chats picked on Messages (features/chat/bulk.ts): one message to each, a new group with their
 * people, or an announcement — a group only you can post in, opened with your first message.
 */
import { randomUUID } from "expo-crypto";
import { useRef, useState } from "react";
import { TextInput, View } from "react-native";

import { Sheet } from "@/components/Sheet";
import { AppText, Button, Notice } from "@/components/ui";
import { getApi } from "@/lib/api";
import { useTheme } from "@/theme/ThemeProvider";

import { BODY_MAX, bulkPlan, canRun, GROUP_TITLE_MAX, outcomeLine, sendToEach, type BulkMode, type BulkPlan } from "./bulk";

type Picked = Parameters<typeof bulkPlan>[0];

const COPY: Record<BulkMode, { title: string; cta: string; body: string | null }> = {
  message: { title: "Send to each", cta: "Send", body: "Message" },
  group: { title: "New group", cta: "Create group", body: null },
  announcement: { title: "Announcement", cta: "Send announcement", body: "Announcement" },
};

export function BulkSheet({ mode, picked, onClose, onDone }: { mode: BulkMode | null; picked: Picked; onClose(): void; onDone(r: { kind: "sent" } | { kind: "group"; id: string; title: string }): void }) {
  return (
    <Sheet visible={mode !== null} onClose={onClose} title={mode ? COPY[mode].title : undefined}>
      {mode ? <Body key={mode} mode={mode} plan={bulkPlan(picked)} onDone={onDone} /> : null}
    </Sheet>
  );
}

function Body({ mode, plan, onDone }: { mode: BulkMode; plan: BulkPlan; onDone(r: { kind: "sent" } | { kind: "group"; id: string; title: string }): void }) {
  const { theme } = useTheme();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  // one client id per chat for these words: a retry after a dropped connection never posts twice where it landed
  const keys = useRef<{ body: string; ids: Map<string, string> }>({ body: "", ids: new Map() });
  const clientIdFor = (chatId: string) => {
    if (keys.current.body !== body) keys.current = { body, ids: new Map() };
    let id = keys.current.ids.get(chatId);
    if (!id) keys.current.ids.set(chatId, (id = randomUUID()));
    return id;
  };
  const [left, setLeft] = useState<string[] | null>(null);
  const send = (chatId: string, words: string, clientId: string) => getApi().sendMessage({ conversationId: chatId, body: words, clientId });

  const run = async () => {
    setBusy(true);
    setNote(null);
    try {
      if (mode === "message") {
        const targets = left ?? plan.sendTo.map((c) => c.id);
        const out = await sendToEach(targets, body.trim(), clientIdFor, send);
        if (!out.failed.length) return onDone({ kind: "sent" });
        setLeft(out.failed);
        setNote({ tone: "error", text: outcomeLine(out, plan.skippedSecret) });
        return;
      }
      const name = title.trim();
      const { id } = await getApi().createGroup(name, plan.people);
      if (mode === "announcement") {
        // only you (the group's owner) can post; everyone else reads
        await getApi().saveChatSettings(id, { onlyAdminsCanSend: true });
        await send(id, body.trim(), clientIdFor(id));
      }
      onDone({ kind: "group", id, title: name });
    } catch {
      setNote({ tone: "error", text: mode === "message" ? "Nothing was sent. Check your connection and try again." : "Not created. Check the name and your connection, then try again." });
    } finally {
      setBusy(false);
    }
  };

  const who =
    mode === "message"
      ? `${plan.sendTo.length} ${plan.sendTo.length === 1 ? "chat" : "chats"} — each gets it as its own message.`
      : `${plan.people.length} ${plan.people.length === 1 ? "person" : "people"}${mode === "announcement" ? " — only you can post, they read and react." : "."}`;
  const skipped = mode === "message" ? (plan.skippedSecret ? `Secret chats are left out — they're encrypted one at a time.` : null) : plan.skippedGroups ? `Group chats are left out — add their members from the group.` : null;
  const field = { backgroundColor: theme.colors.surface, borderRadius: 14, borderWidth: 1, borderColor: theme.colors.border, paddingHorizontal: 14, paddingVertical: 12, color: theme.colors.text, fontFamily: theme.typography.body.fontFamily, fontSize: 16 } as const;

  return (
    <View style={{ paddingHorizontal: theme.spacing.lg, gap: theme.spacing.md }}>
      <AppText tone="secondary">{who}</AppText>
      {skipped ? (
        <AppText variant="caption" tone="secondary">
          {skipped}
        </AppText>
      ) : null}
      {mode !== "message" ? (
        <TextInput accessibilityLabel={mode === "announcement" ? "Announcement name" : "Group name"} placeholder={mode === "announcement" ? "Name, like \"Team news\"" : "Group name"} placeholderTextColor={theme.colors.textSecondary} value={title} onChangeText={setTitle} maxLength={GROUP_TITLE_MAX} style={field} />
      ) : null}
      {COPY[mode].body ? (
        <TextInput accessibilityLabel={COPY[mode].body!} placeholder={mode === "announcement" ? "What do you want everyone to know?" : "Write a message"} placeholderTextColor={theme.colors.textSecondary} value={body} onChangeText={(t) => (setBody(t), setLeft(null))} maxLength={BODY_MAX} multiline style={[field, { minHeight: 96, textAlignVertical: "top" }]} />
      ) : null}
      {note ? <Notice tone={note.tone}>{note.text}</Notice> : null}
      <Button label={left ? `Send to the ${left.length} left` : COPY[mode].cta} icon={mode === "announcement" ? "megaphone-outline" : mode === "group" ? "people-outline" : "paper-plane-outline"} loading={busy} disabled={busy || !canRun(mode, plan, body, title)} onPress={() => void run()} />
    </View>
  );
}
