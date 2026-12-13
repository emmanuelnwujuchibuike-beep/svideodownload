import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { FollowLinks } from "@/components/social/follow-links";
import { AuthPanel } from "@/features/auth/auth-panel";
import { FROSTED_GLASS } from "@/features/ui/floating-glass";
import { LoginScene } from "@/features/auth/login-scene";
import { createClient } from "@/lib/supabase/server";
import { callbackError } from "@/lib/auth/callback-error";
import { oauthButtons } from "@/lib/auth/oauth-providers";
import { afterSignIn } from "@/lib/auth/safe-next";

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
  const next = afterSignIn(sp.next);
  const initialError = callbackError(sp.error, sp.reason);

  // Which "Continue with …" buttons can really work (cached 5 min) — read alongside the session, never after it.
  const buttonsPromise = oauthButtons();
  if (hasSupabase) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) redirect(next);
  }
  const buttons = await buttonsPromise;

  return (
    <main className="frenz-ui relative min-h-[100dvh] overflow-x-hidden bg-[#e7e0d6] dark:bg-[#0d0907] lg:grid lg:h-[100dvh] lg:grid-cols-[1.1fr_1fr] lg:overflow-hidden lg:bg-frenz-page">
      {/*
        THE DESK (owner, 2026-12-12): a realistic office lamp on a table, a window behind it, the Frenz logo turning on
        a plinth under the lamp, and downloads, chats and creations flying in to it (features/auth/login-scene.tsx).
        Phones: the scene runs the full width behind the page and the sign-in sits on the desk below the lamp.
        Computers: the scene fills the left half, the sign-in the right. The old ring of platform logos is gone.
      */}
      <div className="absolute inset-x-0 top-0 lg:relative lg:h-full lg:overflow-hidden">
        <LoginScene className="w-full lg:absolute lg:left-0 lg:top-[calc(50vh-44.8vw)] lg:w-full" />
      </div>

      <Link
        href="/"
        aria-label="Back to Frenz"
        className={`fixed left-4 top-[max(1rem,var(--frenz-safe-top))] z-20 flex h-11 w-11 items-center justify-center rounded-full ${FROSTED_GLASS}`}
      >
        <ArrowLeft className="h-5 w-5" />
      </Link>

      {/*
        The headline and the sign-in, on the desk: on a phone they start below the plinth (the scene is 20/9 of the
        width tall; the plinth stands at 38.5 % of it), so the lamp and the logo stay in view above them.
      */}
      <div className="relative z-10 flex min-h-[100dvh] flex-col justify-end px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[calc(100vw*20/9*0.45)] sm:px-8 lg:min-h-0 lg:justify-center lg:overflow-y-auto lg:pt-10">
        <div className="mx-auto w-full max-w-sm">
          <h1 className="m-0 text-balance text-center font-heading text-[32px] font-bold leading-[1.05] tracking-[-0.8px] text-frenz-ink sm:text-[40px]">
            {/* no gradient text: one flat violet word, as on the Home hero */}
            Download. <span className="text-frenz-violet">Discover.</span> Meet.
          </h1>
          <p className="m-0 mt-2.5 text-center text-[15px] font-medium text-frenz-ink/70">One place for every platform you already use.</p>

          <div className="mt-7">
            <AuthPanel next={next} initialError={initialError} showX={buttons.x} look="desk" />
          </div>

          {/* Our official accounts (owner, 2026-10-08) — above the footnote, quiet. */}
          <FollowLinks variant="compact" className="mt-5" />

          {/*
            Trademark disclaimer — the quietest thing on the page, the last in the flow: the sign-in buttons still name
            Google and X.
          */}
          <p className="mt-4 text-pretty text-center text-[10px] leading-[1.5] text-frenz-ink/55">
            Frenzsave is an independent service and is not affiliated with, endorsed by, or
            sponsored by TikTok, Instagram, LinkedIn, Snapchat, Facebook, or X. All
            trademarks and logos are the property of their respective owners.
          </p>
        </div>
      </div>
    </main>
  );
}
