"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

import { mayShowFriendsPrompt, parseFriendsPrompt, recordFriendsPrompt } from "@/lib/social/friends-prompt-cadence";
import type { PersonSuggestion } from "@/lib/social/people/engine";

// the sheet and the friends deck are their own chunk, fetched only when the prompt is about to open
const FriendsPromptSheet = dynamic(() => import("./friends-prompt-sheet").then((m) => m.FriendsPromptSheet), { ssr: false });

const KEY = "frenz-friends-prompt";

/*
  The full-screen "Add friends" in the Feed (owner, 2026-11-01: it replaces the Discover card — "after a user scroll pass 5
  feeds and shows only twice a day … cools down after 8 hours"). A 1 px mark sits after the 5th post; when it has gone
  above the top of the screen the reader has scrolled past five posts. Only then, and only if the cadence allows
  (lib/social/friends-prompt-cadence.ts), are suggestions asked for — one request, never on load or idle — and only a
  non-empty answer opens the sheet and counts as one of the day's two.
*/
export function FriendsPromptMark({ enabled }: { enabled: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const tried = useRef(false);
  const [people, setPeople] = useState<PersonSuggestion[] | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled || tried.current || typeof IntersectionObserver === "undefined") return;
    const open = async () => {
      let state = null;
      try {
        state = parseFriendsPrompt(localStorage.getItem(KEY));
      } catch {
        return; // storage blocked: no way to keep it to twice a day, so it does not open at all
      }
      if (!mayShowFriendsPrompt(state, Date.now())) return;
      void import("./friends-prompt-sheet");
      const res = await fetch("/api/people/suggestions?filter=all&limit=10").catch(() => null);
      const j = res?.ok ? ((await res.json().catch(() => null)) as { people?: PersonSuggestion[] } | null) : null;
      const found = j?.people ?? [];
      if (!found.length) return;
      try {
        localStorage.setItem(KEY, JSON.stringify(recordFriendsPrompt(state, Date.now())));
      } catch {
        return;
      }
      setPeople(found);
    };
    const io = new IntersectionObserver(([e]) => {
      // still below, or on screen: not yet scrolled past
      if (!e || e.isIntersecting || e.boundingClientRect.top > 0 || tried.current) return;
      tried.current = true;
      io.disconnect();
      void open();
    });
    io.observe(el);
    return () => io.disconnect();
  }, [enabled]);

  return (
    <>
      <div ref={ref} aria-hidden className="h-px" />
      {people ? <FriendsPromptSheet people={people} onClose={() => setPeople(null)} /> : null}
    </>
  );
}
