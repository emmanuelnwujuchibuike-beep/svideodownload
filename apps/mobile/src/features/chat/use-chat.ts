import { FrenzsaveError, type ChatAttachmentInput, type ChatConversation, type ChatMessage, type ChatPrefs, type ChatShareMeta } from "@frenzsave/sdk";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { getApi } from "@/lib/api";
import { getSupabase } from "@/lib/supabase";

import { mergeMessages, newClientId, settlePending, type PendingMessage } from "./chat-state";
import { rememberTypingSetting } from "./live";
import { withReaction } from "./message-actions";
import { uploadAttachment, type LocalAttachment } from "./send-files";

function errorText(e: unknown): string {
  const code = e instanceof FrenzsaveError ? e.code : "internal";
  if (code === "network") return "You're offline. Pull down to try again.";
  if (code === "timeout") return "Frenz took too long to answer. Try again.";
  return "Your chats couldn't load. Pull down to try again.";
}

/** The inbox (GET /api/messages). Reloads on pull-to-refresh and when the app returns to the front. */
export function useInbox(enabled: boolean, sessionKey: string | null) {
  const [nonce, setNonce] = useState(0);
  const key = `${sessionKey ?? "anon"}|${nonce}`;
  const [loaded, setLoaded] = useState<{ key: string; conversations: ChatConversation[]; error: string | null } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let live = true;
    getApi()
      .inbox()
      .then(
        (res) => {
          rememberTypingSetting(res.typingIndicatorsEnabled);
          if (live) setLoaded({ key, conversations: res.conversations, error: null });
        },
        (e: unknown) => live && setLoaded((prev) => ({ key, conversations: prev?.conversations ?? [], error: errorText(e) })),
      );
    return () => {
      live = false;
    };
  }, [enabled, key]);

  useEffect(() => {
    if (!enabled) return;
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") setNonce((n) => n + 1);
    });
    return () => sub.remove();
  }, [enabled]);

  const current = loaded?.key === key ? loaded : null;
  const sameSession = loaded?.key.split("|")[0] === key.split("|")[0];
  const conversations = enabled ? (current?.conversations ?? (sameSession ? loaded!.conversations : [])) : [];
  const status = !enabled ? "idle" : current ? (current.error && current.conversations.length === 0 ? "error" : "ready") : sameSession ? "refreshing" : "loading";

  /** Mute, pin, archive or delete (hide) a chat for yourself: shown at once, then saved; a failure puts it back. */
  const setPrefs = async (id: string, prefs: ChatPrefs): Promise<boolean> => {
    const patch = (list: ChatConversation[]) =>
      list.flatMap((c) => (c.id !== id ? [c] : prefs.hidden ? [] : [{ ...c, ...(prefs.muted !== undefined && { muted: prefs.muted }), ...(prefs.archived !== undefined && { archived: prefs.archived }), ...(prefs.pinned !== undefined && { pinned: prefs.pinned }) }]));
    const before = loaded;
    setLoaded((prev) => (prev ? { ...prev, conversations: patch(prev.conversations) } : prev));
    try {
      await getApi().setChatPrefs(id, prefs);
      setNonce((n) => n + 1); // re-read for the server's order (pinned first)
      return true;
    } catch {
      setLoaded(before);
      return false;
    }
  };

  return { conversations, status, error: current?.error ?? null, refresh: () => setNonce((n) => n + 1), setPrefs };
}

/**
 * One thread: the full window on open (which marks it read, as on the website),
 * then delta syncs (`?since=`) whenever the realtime channel reports a change,
 * the app returns to the front, or a send completes.
 */
export function useThread(conversationId: string, opts: { seal?: (plain: string) => { body: string; iv: string } } = {}) {
  // A Secret Chat seals each text on this phone before it is sent (features/secret); the bubble keeps the plain text.
  const sealRef = useRef(opts.seal);
  useEffect(() => {
    sealRef.current = opts.seal;
  });
  const [thread, setThread] = useState<{ id: string; messages: ChatMessage[]; failed: boolean } | null>(null);
  const [pending, setPending] = useState<PendingMessage[]>([]);
  const syncRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    let live = true;
    let syncedAt: string | null = null;
    let running = false;
    let again = false;

    const sync = async () => {
      if (running) {
        again = true; // coalesce bursts into one follow-up sync
        return;
      }
      running = true;
      try {
        const res = await getApi().thread(conversationId, syncedAt ? { since: syncedAt } : {});
        if (!live) return;
        syncedAt = res.syncedAt;
        setThread((prev) => {
          const base = prev?.id === conversationId ? prev.messages : [];
          const messages = mergeMessages(base, res.messages);
          setPending((p) => settlePending(p, messages));
          return { id: conversationId, messages, failed: false };
        });
      } catch {
        if (live) setThread((prev) => (prev?.id === conversationId ? prev : { id: conversationId, messages: [], failed: true }));
      } finally {
        running = false;
        if (again && live) {
          again = false;
          void sync();
        }
      }
    };
    syncRef.current = () => void sync();
    void sync();

    // Live: the same Supabase channel the website's chat room listens on. RLS shows a member
    // only their own conversations' rows; each event just triggers a delta sync.
    const sb = getSupabase();
    const channel = sb
      ?.channel(`app-conversation:${conversationId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` }, () => void sync())
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "messages", filter: `conversation_id=eq.${conversationId}` }, () => void sync())
      .subscribe();
    // Realtime has no replay, so catch up whenever the app returns to the front.
    const appState = AppState.addEventListener("change", (s) => {
      if (s === "active") void sync();
    });
    return () => {
      live = false;
      appState.remove();
      if (channel) void sb?.removeChannel(channel);
    };
  }, [conversationId]);

  /**
   * Send text, files (uploaded first, with progress on the bubble) or a shared place/friend. A failed send stays as a
   * "Tap to retry" bubble; a retry skips files that already uploaded and reuses the clientId.
   */
  async function send(text: string, retryOf?: PendingMessage, replyTo?: PendingMessage["replyTo"], extra?: { files?: LocalAttachment[]; meta?: ChatShareMeta }) {
    const body = text.trim();
    const files = retryOf ? retryOf.files : extra?.files;
    const meta = retryOf ? retryOf.meta : extra?.meta;
    if (!body && !files?.length && !meta) return;
    const p: PendingMessage = retryOf
      ? { ...retryOf, state: "sending" }
      : { clientId: newClientId(), body, createdAt: new Date().toISOString(), state: "sending", replyTo: replyTo ?? null, ...(files?.length ? { files, progress: 0 } : {}), ...(meta ? { meta } : {}) };
    setPending((prev) => (retryOf ? prev.map((x) => (x.clientId === p.clientId ? p : x)) : [...prev, p]));
    const update = (change: Partial<PendingMessage>) => setPending((prev) => prev.map((x) => (x.clientId === p.clientId ? { ...x, ...change } : x)));
    try {
      let attachments: ChatAttachmentInput[] | undefined;
      if (p.files?.length) {
        const list = p.files;
        const done: number[] = list.map((f) => (f.sent ? 1 : 0));
        attachments = [];
        for (let i = 0; i < list.length; i++) {
          const f = list[i]!;
          const sent = await uploadAttachment(f, (fr) => {
            done[i] = fr;
            update({ progress: done.reduce((a, b) => a + b, 0) / list.length });
          });
          list[i] = { ...f, sent }; // kept on the pending message, so a retry doesn't upload it again
          done[i] = 1;
          attachments.push(sent);
        }
        update({ files: [...list], progress: 1 });
      }
      // The same clientId on a retry lets the server drop a duplicate if the first try did land.
      const sealed = sealRef.current && !p.files?.length && !p.meta ? sealRef.current(body) : null;
      const res = await getApi().sendMessage({ conversationId, body: sealed ? sealed.body : body, ...(sealed ? { encryptionIv: sealed.iv } : {}), clientId: p.clientId, ...(p.replyTo ? { replyToId: p.replyTo.id } : {}), ...(attachments ? { attachments } : {}), ...(p.meta ? { metadata: p.meta } : {}) });
      setPending((prev) => prev.map((x) => (x.clientId === p.clientId ? { ...x, state: "sent", serverId: res.id } : x)));
      syncRef.current();
    } catch {
      setPending((prev) => prev.map((x) => (x.clientId === p.clientId ? { ...x, state: "failed" } : x)));
    }
  }

  /** Change one message on screen at once; `undo` puts it back if the server says no. */
  const patchMessage = useCallback(
    (id: string, change: (m: ChatMessage) => ChatMessage) => {
      let before: ChatMessage | undefined;
      setThread((prev) => {
        if (!prev || prev.id !== conversationId) return prev;
        return { ...prev, messages: prev.messages.map((m) => (m.id === id ? ((before = m), change(m)) : m)) };
      });
      return () => setThread((prev) => (prev && before ? { ...prev, messages: prev.messages.map((m) => (m.id === id ? before! : m)) } : prev));
    },
    [conversationId],
  );

  /** Run an action optimistically, then re-sync; on failure undo and report false. */
  const act = useCallback(
    async (id: string, change: ((m: ChatMessage) => ChatMessage) | null, call: () => Promise<unknown>): Promise<boolean> => {
      const undo = change ? patchMessage(id, change) : () => undefined;
      try {
        await call();
        syncRef.current();
        return true;
      } catch {
        undo();
        return false;
      }
    },
    [patchMessage],
  );

  // Which messages in this chat the viewer starred (the star itself is private, so threads don't carry it).
  const [starred, setStarred] = useState<Set<string>>(new Set());
  useEffect(() => {
    let live = true;
    getApi()
      .starredMessages()
      .then(
        (items) => live && setStarred(new Set(items.filter((i) => i.conversationId === conversationId).map((i) => i.messageId))),
        () => undefined,
      );
    return () => {
      live = false;
    };
  }, [conversationId]);

  const api = getApi();
  const actions = {
    react: (m: ChatMessage, emoji: string | null) => act(m.id, (x) => withReaction(x, emoji), () => (emoji ? api.reactToMessage(m.id, emoji) : api.unreactToMessage(m.id))),
    edit: (m: ChatMessage, body: string) => act(m.id, (x) => ({ ...x, body: body.trim(), editedAt: new Date().toISOString() }), () => api.editMessage(m.id, body.trim())),
    unsend: (m: ChatMessage) => act(m.id, (x) => ({ ...x, body: "", deletedAt: new Date().toISOString(), reactions: [] }), () => api.unsendMessage(m.id)),
    pin: (m: ChatMessage, pinned: boolean) => act(m.id, (x) => ({ ...x, pinned }), () => api.pinMessage(m.id, pinned)),
    star: async (m: ChatMessage, starred: boolean) => {
      setStarred((prev) => {
        const next = new Set(prev);
        if (starred) next.add(m.id);
        else next.delete(m.id);
        return next;
      });
      const ok = await act(m.id, null, () => api.starMessage(m.id, starred));
      if (!ok) setStarred((prev) => {
        const next = new Set(prev);
        if (starred) next.delete(m.id);
        else next.add(m.id);
        return next;
      });
      return ok;
    },
    forward: async (m: ChatMessage, to: string[]) => {
      try {
        return (await api.forwardMessage(m.id, to)).sent;
      } catch {
        return 0;
      }
    },
  };

  const current = thread?.id === conversationId ? thread : null;
  return {
    messages: current?.messages ?? [],
    pending,
    starred,
    status: !current ? "loading" : current.failed ? "error" : "ready",
    send,
    /** Send files, a place or a friend, with an optional caption. */
    sendExtra: (caption: string, extra: { files?: LocalAttachment[]; meta?: ChatShareMeta }, replyTo?: PendingMessage["replyTo"]) => send(caption, undefined, replyTo, extra),
    retry: (p: PendingMessage) => send(p.body, p),
    reload: () => syncRef.current(),
    actions,
  } as const;
}
