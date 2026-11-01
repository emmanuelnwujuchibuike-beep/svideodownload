"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

import { mayShowFriendsPrompt, parseFriendsPrompt, recordFriendsPrompt } from "@/lib/social/friends-prompt-cadence";
import type { PersonSuggestion } from "@/lib/social/people/engine";

// the page and the friends deck are their own chunk, fetched only as the reader nears it
const FriendsPromptPage = dynamic(() => import("./friends-prompt-page").then((m) => m.FriendsPromptPage), { ssr: false });

const KEY = "frenz-friends-prompt";
/** How far below the screen the slot starts getting ready, so the page is in place before the reader arrives. */
const READY_AHEAD = "0px 0px 1500px 0px";

/*
  The Feed's "Add friends" (owner, 2026-11-01): it replaces the Discover card, after the 5th post, at most twice a day and
  8 hours apart (lib/social/friends-prompt-cadence.ts).

  🔴 A PAGE IN THE FEED, NOT A POP-UP (owner, same day, after seeing the first version — a full-screen sheet with ✕ that
  opened on its own: "too intrusive … it should show as a page or interstitial … like is a feed too, scrollable feed not a
  card"). This slot sits after the 5th post. As it comes within READY_AHEAD of the screen, and only if the cadence allows,
  the suggestions are asked for once; a non-empty answer renders the full-screen Add friends page HERE, in the feed's own
  flow — the reader scrolls into it and on past it like any post. Nothing opens over the feed, nothing has to be closed.
  If the reader has already scrolled past the slot by the time the answer arrives, it is not inserted (it would push the
  page under their finger) and that time does not count.
*/
export function FriendsPromptMark({ enabled }: { enabled: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const tried = useRef(false);
  const [people, setPeople] = useState<PersonSuggestion[] | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled || tried.current || typeof IntersectionObserver === "undefined") return;
    const prepare = async () => {
      let state = null;
      try {
        state = parseFriendsPrompt(localStorage.getItem(KEY));
      } catch {
        return; // storage blocked: no way to keep it to twice a day, so it does not show at all
      }
      if (!mayShowFriendsPrompt(state, Date.now())) return;
      void import("./friends-prompt-page");
      const res = await fetch("/api/people/suggestions?filter=all&limit=10").catch(() => null);
      const j = res?.ok ? ((await res.json().catch(() => null)) as { people?: PersonSuggestion[] } | null) : null;
      const found = j?.people ?? [];
      // nothing to suggest, or the reader is already past this point: leave the feed as it is
      if (!found.length || el.getBoundingClientRect().top < 0) return;
      try {
        localStorage.setItem(KEY, JSON.stringify(recordFriendsPrompt(state, Date.now())));
      } catch {
        return;
      }
      setPeople(found);
    };
    const io = new IntersectionObserver(
      ([e]) => {
        if (!e?.isIntersecting || tried.current) return;
        tried.current = true;
        io.disconnect();
        void prepare();
      },
      { rootMargin: READY_AHEAD },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [enabled]);

  return <div ref={ref}>{people ? <FriendsPromptPage people={people} /> : null}</div>;
}
