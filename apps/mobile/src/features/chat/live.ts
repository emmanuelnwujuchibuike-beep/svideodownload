/**
 * Live chat signals, on the SAME Supabase Realtime channels the website uses, so the app and
 * frenzsave.com see each other:
 *
 *   typing:<conversationId>  private presence channel; each member tracks { typing, at, name }
 *                            (features/social/use-typing.ts — same timings below).
 *   presence:online          the website's online set (features/friends/use-presence.ts). The app
 *                            only WATCHES it and never tracks itself: whether a member appears
 *                            online, and invisibility, stay the website's decision.
 *
 * Typing follows the viewer's own "show when I'm typing" setting, reciprocally (Ghost Mode, owner
 * 2026-10-18): with it off, the app joins no typing channel — it neither sends nor shows typing.
 */
import type { RealtimeChannel } from "@supabase/supabase-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

import { getSupabase } from "@/lib/supabase";

/** The website's timings (use-typing.ts): stop after 3 s idle, re-announce every 2 s, forget a silent typer after 5 s. */
export const IDLE_CLEAR_MS = 3_000;
export const HEARTBEAT_MS = 2_000;
export const STALE_MS = 5_000;

interface TypingPayload {
  typing: boolean;
  at: number;
  name: string;
}

/** The latest "show when I'm typing" setting the inbox reported; unknown (null) means off until it loads. */
let typingSetting: boolean | null = null;
export function rememberTypingSetting(v: boolean | undefined): void {
  if (typeof v === "boolean") typingSetting = v;
}
export function typingSettingOn(): boolean {
  return typingSetting === true;
}

/**
 * Who is typing, timed on THIS device's clock (never the sender's `at`: two phones' clocks differ).
 * A presence event with `typing:true` (re)stamps that member now; `typing:false` or leaving removes
 * them; a member with no fresh stamp for STALE_MS is dropped (an app that died mid-burst). Pure.
 */
export function updateTypingSeen(
  seen: ReadonlyMap<string, { at: number; name: string }>,
  state: Record<string, TypingPayload[] | undefined> | null,
  viewerId: string,
  now: number,
): Map<string, { at: number; name: string }> {
  const next = new Map(seen);
  if (state) {
    for (const [key, metas] of Object.entries(state)) {
      if (key === viewerId) continue;
      const latest = metas?.[metas.length - 1];
      if (latest?.typing) next.set(key, { at: now, name: latest.name || "Someone" });
      else next.delete(key);
    }
    for (const key of [...next.keys()]) if (!(key in state)) next.delete(key);
  }
  for (const [key, v] of [...next]) if (now - v.at >= STALE_MS) next.delete(key);
  return next;
}

export function useTyping(conversationId: string, viewerId: string | null, viewerName: string, enabled: boolean) {
  const [names, setNames] = useState<string[]>([]);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const joinedRef = useRef(false);
  const typingRef = useRef(false);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const beatTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const nameRef = useRef(viewerName);
  useEffect(() => {
    nameRef.current = viewerName;
  }, [viewerName]);

  const track = useCallback((typing: boolean) => {
    const ch = channelRef.current;
    if (ch && joinedRef.current) void ch.track({ typing, at: Date.now(), name: nameRef.current } satisfies TypingPayload);
  }, []);

  const stop = useCallback(() => {
    if (idleTimer.current) clearTimeout(idleTimer.current);
    if (beatTimer.current) clearInterval(beatTimer.current);
    idleTimer.current = null;
    beatTimer.current = null;
    if (typingRef.current) {
      typingRef.current = false;
      track(false);
    }
  }, [track]);

  useEffect(() => {
    const sb = getSupabase();
    if (!enabled || !viewerId || !sb || !conversationId) return;
    let live = true;
    const channel = sb.channel(`typing:${conversationId}`, { config: { private: true, presence: { key: viewerId } } });
    channelRef.current = channel;
    let seen = new Map<string, { at: number; name: string }>();
    const publish = (state: Record<string, TypingPayload[]> | null) => {
      seen = updateTypingSeen(seen, state, viewerId, Date.now());
      if (live) setNames((prev) => {
        const nextNames = [...seen.values()].map((v) => v.name);
        return prev.length === nextNames.length && prev.every((n, i) => n === nextNames[i]) ? prev : nextNames;
      });
    };
    const onPresence = () => publish(channel.presenceState<TypingPayload>() as Record<string, TypingPayload[]>);
    channel.on("presence", { event: "sync" }, onPresence).on("presence", { event: "join" }, onPresence).on("presence", { event: "leave" }, onPresence);
    // A private channel is authorised at join, so the session (and its token) must be loaded first — the website's 2026-07-14 fix.
    const join = () =>
      channel.subscribe((status) => {
        joinedRef.current = status === "SUBSCRIBED";
      });
    void sb.auth.getSession().then(join, join);
    // Only evicts (never refreshes): forgets a typer whose app died without saying it stopped.
    const sweep = setInterval(() => publish(null), 1_000);
    // Stop announcing the moment the app goes to the background.
    const app = AppState.addEventListener("change", (s) => {
      if (s !== "active") stop();
    });
    return () => {
      live = false;
      clearInterval(sweep);
      app.remove();
      stop();
      joinedRef.current = false;
      channelRef.current = null;
      void sb.removeChannel(channel);
      setNames([]);
    };
  }, [conversationId, viewerId, enabled, stop]);

  /** Call on each keystroke: announces the start of a burst once, keeps it alive, and clears after 3 s idle. */
  const notify = useCallback(() => {
    if (!enabled) return false;
    let started = false;
    if (!typingRef.current) {
      typingRef.current = true;
      started = true;
      track(true);
      beatTimer.current = setInterval(() => typingRef.current && track(true), HEARTBEAT_MS);
    }
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(stop, IDLE_CLEAR_MS);
    return started;
  }, [enabled, track, stop]);

  return { typingNames: names, notifyTyping: notify, clearTyping: stop };
}

/** Whether one person is on Frenz right now (the website's online set). False until known. */
export function useOnline(userId: string | null): boolean {
  const [online, setOnline] = useState(false);
  useEffect(() => {
    const sb = getSupabase();
    if (!sb || !userId) return;
    let live = true;
    const channel = sb.channel("presence:online");
    const refresh = () => live && setOnline(userId in channel.presenceState());
    channel.on("presence", { event: "sync" }, refresh).on("presence", { event: "join" }, refresh).on("presence", { event: "leave" }, refresh).subscribe();
    return () => {
      live = false;
      void sb.removeChannel(channel);
    };
  }, [userId]);
  return online;
}
