import { FrenzsaveError, type ChatConversation, type ChatMessage } from "@frenzsave/sdk";
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { getApi } from "@/lib/api";
import { getSupabase } from "@/lib/supabase";

import { mergeMessages, newClientId, settlePending, type PendingMessage } from "./chat-state";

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
        (res) => live && setLoaded({ key, conversations: res.conversations.filter((c) => !c.archived), error: null }),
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

  return { conversations, status, error: current?.error ?? null, refresh: () => setNonce((n) => n + 1) };
}

/**
 * One thread: the full window on open (which marks it read, as on the website),
 * then delta syncs (`?since=`) whenever the realtime channel reports a change,
 * the app returns to the front, or a send completes.
 */
export function useThread(conversationId: string) {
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

  async function send(text: string, retryOf?: PendingMessage) {
    const body = text.trim();
    if (!body) return;
    const p: PendingMessage = retryOf ? { ...retryOf, state: "sending" } : { clientId: newClientId(), body, createdAt: new Date().toISOString(), state: "sending" };
    setPending((prev) => (retryOf ? prev.map((x) => (x.clientId === p.clientId ? p : x)) : [...prev, p]));
    try {
      // The same clientId on a retry lets the server drop a duplicate if the first try did land.
      const res = await getApi().sendMessage({ conversationId, body, clientId: p.clientId });
      setPending((prev) => prev.map((x) => (x.clientId === p.clientId ? { ...x, state: "sent", serverId: res.id } : x)));
      syncRef.current();
    } catch {
      setPending((prev) => prev.map((x) => (x.clientId === p.clientId ? { ...x, state: "failed" } : x)));
    }
  }

  const current = thread?.id === conversationId ? thread : null;
  return {
    messages: current?.messages ?? [],
    pending,
    status: !current ? "loading" : current.failed ? "error" : "ready",
    send,
    retry: (p: PendingMessage) => send(p.body, p),
    reload: () => syncRef.current(),
  } as const;
}
