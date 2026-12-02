"use client";

import { Megaphone, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { onNotificationInsert } from "@/features/notifications/notif-stream";
import { haptic } from "@/lib/motion/haptics";
import { getClient } from "@/lib/supabase/client-lazy";
import { getClientAuthUser } from "@/lib/supabase/client-user";

/**
 * 🔴 THE ADMIN'S MESSAGE, ON SCREEN (0335 — owner, 2026-12-02: "an in page push notification that they see the moment they come
 * online, and some who install the app see it before coming online and still see it in page … instant, not any schedule").
 *
 *   · online when it is sent → it appears at once (the one notifications channel the app already holds — no new socket, no polling)
 *   · not online → it is waiting: the moment they open Frenz, come back to the tab, or get their connection back, it appears
 *   · an installed app also got the push the moment it was sent (lib/social/broadcasts.ts) — and still sees it here
 *   · "Got it" marks it read (the bell's count drops with it); a burst shows one at a time, newest first
 *   · only unread messages of the last 14 days; reads ONE small query of the member's own rows (RLS), never the history
 */

interface Message {
  id: string;
  title: string;
  body: string;
  sponsored: boolean;
}

const RECENT_MS = 14 * 24 * 60 * 60 * 1000;
/** at most one re-check per this long on return / reconnect */
const RECHECK_MS = 30_000;

function toMessage(r: { id: string; data: unknown }): Message | null {
  const d = (r.data ?? {}) as { title?: unknown; body?: unknown; sponsored?: unknown };
  const title = typeof d.title === "string" ? d.title : "";
  const body = typeof d.body === "string" ? d.body : "";
  if (!title && !body) return null;
  return { id: r.id, title: title || "Message from Frenz", body, sponsored: d.sponsored === true };
}

export function BroadcastInPage() {
  const [queue, setQueue] = useState<Message[]>([]);
  const [mounted, setMounted] = useState(false);
  const seen = useRef(new Set<string>());
  const lastCheck = useRef(0);

  useEffect(() => {
    setMounted(true);
    let alive = true;

    const add = (list: Message[]) => {
      const fresh = list.filter((m) => !seen.current.has(m.id));
      if (!fresh.length || !alive) return;
      for (const m of fresh) seen.current.add(m.id);
      setQueue((q) => [...fresh, ...q]);
      haptic("light");
    };

    // the unread messages waiting for this member (or one row, by id, when it was just sent)
    const load = async (id?: string) => {
      try {
        const sb = await getClient();
        const { data: auth } = await getClientAuthUser(sb);
        const uid = auth.user?.id;
        if (!uid || !alive) return;
        let q = sb.from("notifications").select("id, data").eq("user_id", uid).eq("type", "admin_broadcast").eq("read", false);
        q = id ? q.eq("id", id) : q.gte("created_at", new Date(Date.now() - RECENT_MS).toISOString());
        const { data } = await q.order("created_at", { ascending: false }).limit(3);
        add(((data ?? []) as { id: string; data: unknown }[]).map(toMessage).filter((m): m is Message => m !== null));
      } catch {
        /* non-critical: it is still in the Notification Center */
      }
    };
    const recheck = () => {
      if (document.visibilityState !== "visible" || Date.now() - lastCheck.current < RECHECK_MS) return;
      lastCheck.current = Date.now();
      void load();
    };

    lastCheck.current = Date.now();
    void load();
    // sent while online: at once
    const off = onNotificationInsert((row) => {
      if (row.type === "admin_broadcast" && row.id) void load(row.id);
    });
    document.addEventListener("visibilitychange", recheck);
    window.addEventListener("online", recheck);
    return () => {
      alive = false;
      off();
      document.removeEventListener("visibilitychange", recheck);
      window.removeEventListener("online", recheck);
    };
  }, []);

  const current = queue[0];
  const dismiss = () => {
    if (!current) return;
    haptic("selection");
    setQueue((q) => q.slice(1));
    // read — the bell's count and the center follow; a failure only means it shows again next time
    void fetch("/api/notifications", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids: [current.id], action: "read" }),
    }).catch(() => {});
  };

  if (!mounted || !current) return null;
  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/35 p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] animate-in fade-in duration-200 motion-reduce:animate-none sm:items-center">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="fz-broadcast-title"
        aria-describedby="fz-broadcast-body"
        className="relative w-full max-w-[420px] rounded-[26px] bg-card p-5 text-foreground shadow-2xl animate-in slide-in-from-bottom-4 duration-300 motion-reduce:animate-none"
      >
        <button type="button" onClick={dismiss} aria-label="Close" className="absolute right-3 top-3 flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground hover:bg-muted">
          <X className="h-5 w-5" aria-hidden />
        </button>
        <div className="flex items-center gap-2.5 pr-10">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Megaphone className="h-5 w-5" aria-hidden />
          </span>
          <span className="text-[12.5px] font-semibold text-muted-foreground">{current.sponsored ? "Sponsored" : "From Frenz"}</span>
        </div>
        <h2 id="fz-broadcast-title" className="mt-3 text-[19px] font-extrabold leading-snug">
          {current.title}
        </h2>
        {current.body ? (
          <p id="fz-broadcast-body" className="mt-1.5 whitespace-pre-line text-[15px] leading-relaxed text-foreground/80">
            {current.body}
          </p>
        ) : null}
        <button type="button" onClick={dismiss} className="mt-5 flex h-12 w-full items-center justify-center rounded-full bg-foreground text-[15px] font-bold text-background active:scale-[0.98] motion-reduce:active:scale-100">
          {queue.length > 1 ? `Got it (${queue.length - 1} more)` : "Got it"}
        </button>
      </div>
    </div>,
    document.body,
  );
}
