"use client";

import { BarChart3, ChevronRight, Lock, LockKeyhole, Plus, Wallet } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { forgetSubPosts } from "@/features/sub/sub-posts-cache";
import { haptic } from "@/lib/motion/haptics";

const loadComposer = () => import("@/features/sub/sub-composer");
const SubComposer = dynamic(() => loadComposer().then((m) => m.SubComposer), { ssr: false });

/**
 * The Creator Lounge's work area (owner, 2026-12-03: "Creator lounge is supposed to be a page where users set up or post
 * exclusive posts — the creator analytics button that leads to the creator analytics page should be in the creator
 * lounge page"). One primary action — make an Exclusive post (the same composer as the Exclusive feed's "+"), or set
 * Exclusive up first when it isn't — then Creator analytics, the subscriptions dashboard and earnings.
 */
export function LoungeActions({ ready, viewerId, setupHref }: { ready: boolean; viewerId: string; setupHref: string }) {
  const router = useRouter();
  const [composing, setComposing] = useState(false);

  // warm the next step so the tap answers at once (as the Exclusive feed's "+" does)
  useEffect(() => {
    if (ready) void loadComposer().catch(() => undefined);
    else router.prefetch(setupHref);
  }, [ready, setupHref, router]);

  const row = "flex min-h-[60px] items-center gap-3 rounded-[20px] border border-frenz-line bg-frenz-card px-4 text-frenz-ink no-underline shadow-frenz-card transition active:scale-[0.99]";
  const chip = "flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px]";

  return (
    <section className="mb-6 space-y-3">
      {ready ? (
        <button
          type="button"
          onClick={() => {
            haptic("light");
            setComposing(true);
          }}
          className="flex min-h-[64px] w-full items-center gap-3 rounded-[20px] bg-gradient-to-r from-blue-600 to-violet-600 px-4 text-left text-white shadow-lg shadow-violet-500/25 transition active:scale-[0.99]"
        >
          <span className={`${chip} bg-white/20`}>
            <Plus className="h-5 w-5" strokeWidth={2.6} aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-bold">New exclusive post</span>
            <span className="block text-[12.5px] text-white/80">Only your subscribers can see it</span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0" aria-hidden />
        </button>
      ) : (
        <Link
          href={setupHref}
          onClick={() => haptic("light")}
          className="flex min-h-[64px] items-center gap-3 rounded-[20px] bg-gradient-to-r from-blue-600 to-violet-600 px-4 text-white no-underline shadow-lg shadow-violet-500/25 transition active:scale-[0.99]"
        >
          <span className={`${chip} bg-white/20`}>
            <LockKeyhole className="h-5 w-5" aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-bold">Set up Exclusive</span>
            <span className="block text-[12.5px] text-white/80">Choose your price, then post for your subscribers</span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0" aria-hidden />
        </Link>
      )}

      <Link href="/account/analytics" prefetch={false} className={row}>
        <span className={`${chip} bg-blue-500/10 text-blue-600 dark:text-blue-400`}>
          <BarChart3 className="h-5 w-5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold">Creator analytics</span>
          <span className="block text-[12.5px] text-frenz-muted">Views, audience and what your posts earn</span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-frenz-muted" aria-hidden />
      </Link>

      {ready ? (
        <>
          <Link href="/exclusive/dashboard" prefetch={false} className={row}>
            <span className={`${chip} bg-violet-500/10 text-violet-600 dark:text-violet-400`}>
              <Lock className="h-5 w-5" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold">Subscriptions</span>
              <span className="block text-[12.5px] text-frenz-muted">Your subscribers, price and Exclusive posts</span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-frenz-muted" aria-hidden />
          </Link>
          <Link href="/exclusive/earnings" prefetch={false} className={row}>
            <span className={`${chip} bg-emerald-500/10 text-emerald-600 dark:text-emerald-400`}>
              <Wallet className="h-5 w-5" aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold">Earnings</span>
              <span className="block text-[12.5px] text-frenz-muted">What your subscribers paid, and withdrawals</span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-frenz-muted" aria-hidden />
          </Link>
        </>
      ) : null}

      {composing ? (
        <SubComposer
          onClose={() => setComposing(false)}
          onPosted={() => {
            forgetSubPosts(viewerId);
            setComposing(false);
            router.refresh();
          }}
        />
      ) : null}
    </section>
  );
}
