import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { FollowLinks } from "@/components/social/follow-links";
import { AuthPanel } from "@/features/auth/auth-panel";
import { FROSTED_GLASS } from "@/features/ui/floating-glass";
import { LoginCollage } from "@/features/auth/login-collage";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/auth/safe-next";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Sign in",
  robots: { index: false, follow: false },
};

const hasSupabase =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string; reason?: string }>;
}) {
  const sp = await searchParams;
  // only a same-site path survives (lib/auth/safe-next.ts — this was an open redirect)
  const next = safeNext(sp.next);
  const initialError = callbackError(sp.error, sp.reason);

  if (hasSupabase) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) redirect(next);
  }

  return (
    <main className="frenz-ui relative flex h-[100dvh] flex-col overflow-hidden bg-frenz-page">
      {/* The Frenz system (2026-10-19, no design file): white page, Sora title, the gradient only on the primary button — the brand washes and blurred glows are gone. */}

      <Link
        href="/"
        aria-label="Back to Frenz"
        className={`fixed left-4 top-[max(1rem,var(--frenz-safe-top))] z-20 flex h-11 w-11 items-center justify-center rounded-full ${FROSTED_GLASS}`}
      >
        <ArrowLeft className="h-5 w-5" />
      </Link>

      {/*
        The hero constellation, in its OWN bounded box.

        `items-center` is safe now that the hero has a fixed aspect-ratio /
        max-height rather than filling the column: its size is known at first
        paint, so it does not slide when the webfont swaps the headline below
        (the CLS 0.1614 the old `flex-1` + `h-full` collage caused). The box owns
        its space, so nothing overlaps the title.
      */}
      {/*
        `overflow-hidden` is the safety net: on a short laptop window this column
        shrinks, and the constellation now sizes to the space it is GIVEN (see
        LoginCollage — height-driven, not a fixed width), so it can never grow
        past this box into the title below. On a tall phone it caps at its normal
        size, so the mobile layout is unchanged.
      */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden px-6 py-3">
        <LoginCollage />
      </div>

      {/*
        Title + auth — pinned to the bottom, generously spaced.

        The headline stands ALONE in its own block with real breathing room above
        and below, never over the image. `text-balance` keeps the three words
        from breaking awkwardly.
      */}
      <div className="relative shrink-0 px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4 sm:px-8">
        <div className="mx-auto w-full max-w-sm">
          <h1 className="m-0 text-balance text-center font-heading text-[32px] font-bold leading-[1.05] tracking-[-0.8px] text-frenz-ink sm:text-[40px]">
            {/* no gradient text: one flat violet word, as on the Home hero */}
            Download. <span className="text-frenz-violet">Discover.</span> Meet.
          </h1>
          <p className="m-0 mt-2.5 text-center text-[15px] font-medium text-frenz-muted">
            One place for every platform you already use.
          </p>

          <div className="mt-7">
            <AuthPanel next={next} initialError={initialError} />
          </div>

          {/*
            Trademark disclaimer. Deliberately the quietest thing on the page —
            10px, dimmed, tight leading — so it satisfies the legal need to
            disclaim affiliation with the brands whose logos appear in the hero
            without pulling any weight from the headline or the CTAs. It is the
            last element in the flow, below the auth panel, so it reads as a
            footnote rather than a message. `text-pretty` keeps the brand list
            from breaking into a lonely orphan on the last line.
          */}
          {/* Our official accounts (owner, 2026-10-08) — above the footnote, quiet. */}
          <FollowLinks variant="compact" className="mt-5" />

          <p className="mt-4 text-pretty text-center text-[10px] leading-[1.5] text-frenz-muted/80">
            Frenzsave is an independent service and is not affiliated with, endorsed by, or
            sponsored by TikTok, Instagram, LinkedIn, Snapchat, Facebook, or X. All
            trademarks and logos are the property of their respective owners.
          </p>
        </div>
      </div>
    </main>
  );
}

/**
 * /auth/callback sends a sign-in that didn't finish back here with
 * ?error=callback (&reason=…). Say so in plain words instead of showing the
 * page as if nothing happened. Our own fixed text only — never the raw reason.
 */
function callbackError(error?: string, reason?: string): string | null {
  if (error !== "callback") return null;
  const r = (reason ?? "").toLowerCase();
  if (r.includes("access_denied") || r.includes("denied") || r.includes("cancel")) {
    return "Sign-in was cancelled. Choose an option to try again.";
  }
  if (r.includes("expired") || r.includes("invalid")) {
    return "That sign-in link has expired. Please sign in again.";
  }
  return "Sign-in didn't finish. Please try again.";
}
