"use client";

import { PendingLink } from "@/features/frenz-ui/pending";
import { SearchIcon } from "@/features/frenz-ui/icons";
import { SuggestionDeck } from "@/features/friends/suggestion-deck";
import { haptic } from "@/lib/motion/haptics";
import type { PersonSuggestion } from "@/lib/social/people/engine";

/*
  The Add friends page, inside the Feed (owner, 2026-11-01: "it should show as a page or interstitial … like is a feed
  too, scrollable feed not a card"). One screen tall, in the feed's own flow, on the plain white ground — the Add friends
  page's title, line and Suggestions deck (SuggestionDeck "hero": Add or Skip on each person). The reader scrolls into it
  and on past it like any post: no ✕, no sheet, nothing to close. Clear of the floating header at the top.
*/
export function FriendsPromptPage({ people }: { people: PersonSuggestion[] }) {
  return (
    <section
      aria-labelledby="friends-prompt-title"
      className="frenz-ui flex min-h-[100dvh] flex-col justify-center border-b border-frenz-line bg-white px-4 pb-8 pt-[calc(var(--frenz-safe-top)+4.5rem)] text-frenz-ink dark:bg-frenz-page"
    >
      <header className="mb-4">
        <h2 id="friends-prompt-title" className="font-heading text-[34px] font-extrabold leading-[1.05] tracking-[-1.2px]">
          Add friends
        </h2>
        <p className="mt-1.5 text-[15px] leading-snug text-frenz-muted">Go through suggestions, or find someone yourself.</p>
      </header>
      <SuggestionDeck initial={people} variant="hero" />
      <PendingLink
        href="/friends/discover"
        prefetch={false}
        onClick={() => haptic("light")}
        className="mt-4 flex h-12 w-full items-center justify-center rounded-full bg-frenz-ink/[0.06] text-[15px] font-bold text-frenz-ink"
        inner="inline-flex items-center gap-2"
        spinnerSize={16}
      >
        <SearchIcon size={18} />
        Find someone yourself
      </PendingLink>
    </section>
  );
}
