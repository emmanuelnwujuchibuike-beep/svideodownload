import { Ban, EyeOff, SearchX } from "lucide-react";
import Link from "next/link";

/**
 * What a member sees instead of "Page not found" when a profile or a post can't be shown (owner, 2026-11-05: "I don't
 * ever want to experience not found pages. When a user blocks another user, and they want to open the page of the
 * user that blocked them, it should show something went wrong or you have been blocked by the user").
 *
 * A server component: plain HTML, nothing to load. Inside the safe area, with the app's own white page.
 */
export type UnavailableKind = "blocked" | "unavailable" | "missing" | "post" | "chat" | "sound" | "page";

const COPY: Record<UnavailableKind, { title: string; body: string }> = {
  blocked: {
    title: "You can't view this profile",
    body: "This person has blocked you, so their profile, posts and messages aren't available to you.",
  },
  unavailable: {
    title: "This profile isn't available",
    body: "Something went wrong, or this account isn't available right now. Try again later.",
  },
  missing: {
    title: "This profile isn't available",
    body: "This username may have changed. Search for the person to find their new profile.",
  },
  post: {
    title: "This post isn't available",
    body: "It may have been removed, or its owner limited who can see it.",
  },
  chat: {
    title: "This chat isn't available",
    body: "It may have been deleted, or you're no longer part of it.",
  },
  sound: {
    title: "This sound isn't available",
    body: "It may have been removed, or its owner made it private.",
  },
  page: {
    title: "This isn't available",
    body: "It may have been removed, or you don't have access to it.",
  },
};

export function UnavailableScreen({ kind, myProfileHref }: { kind: UnavailableKind; myProfileHref?: string | null }) {
  const Icon = kind === "blocked" ? Ban : kind === "missing" ? SearchX : EyeOff;
  const { title, body } = COPY[kind];
  return (
    <main className="flex min-h-[100dvh] flex-col items-center justify-center bg-frenz-page px-6 pb-[calc(env(safe-area-inset-bottom)+6rem)] pt-[calc(var(--frenz-safe-top)+3rem)] text-center text-frenz-ink">
      <span aria-hidden className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-frenz-fill text-frenz-muted">
        <Icon className="h-7 w-7" />
      </span>
      <h1 className="m-0 text-[20px] font-bold">{title}</h1>
      <p className="m-0 mt-2 max-w-xs text-[14.5px] leading-relaxed text-frenz-muted">{body}</p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
        {kind === "missing" ? (
          <Link href="/search" className="inline-flex h-11 items-center rounded-full bg-frenz-ink px-5 text-[14px] font-bold text-frenz-page no-underline">
            Search people
          </Link>
        ) : null}
        {myProfileHref ? (
          <Link href={myProfileHref} className="inline-flex h-11 items-center rounded-full border border-frenz-line px-5 text-[14px] font-bold text-frenz-ink no-underline">
            Your profile
          </Link>
        ) : null}
        <Link href="/" className="inline-flex h-11 items-center rounded-full border border-frenz-line px-5 text-[14px] font-bold text-frenz-ink no-underline">
          Home
        </Link>
      </div>
    </main>
  );
}
