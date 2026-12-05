"use client";

import { Crown, Coins, Gem } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { AiPlansSheet, relative } from "@/features/ai/credits/ai-plans-sheet";
import { aiButtonClass } from "@/features/ai/design/ai-button";
import { PlanAutoRenewSwitch } from "@/features/plans/plan-auto-renew-switch";
import { getAiCredits, openAiPlanManage, type AiCreditsAnswer } from "@/lib/ai/credits/client";
import { formatCents } from "@/lib/ai/economy";
import { haptic } from "@/lib/motion/haptics";
import { cn } from "@/lib/utils";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE ALLOWANCE — "AI PRO · 15 daily · 70 weekly · today 8/15 · week 32/70"
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-09-21: "The AI UI should clearly show the user's current AI
 * allowance … Make the presentation premium and native-app-like. Do not make
 * the interface look like a generic SaaS dashboard … Use elegant progress
 * indicators rather than excessive text."
 *
 * Two rings — today and this week — from one read of `/api/ai/credits`.
 * Nothing is computed here: the used, the limits, the resets are the
 * server's, under the operator's reset zone. A member on no plan sees the
 * plan cards' door instead. Re-read when the page comes back into view and
 * after a start (`refreshKey`), never on a timer.
 */
/*
  Cache-first (owner, 2026-10-07, screenshot: "these two cards reload on back
  swipe, back navigation and every entry"). The card drew a placeholder and
  fetched on every mount, and the placeholder's height pushed the card below
  it — so both looked like they reloaded. The last answer is kept for the
  session and painted before the first frame; it is asked again only when it is
  older than STALE_MS, after a start (refreshKey) or on return to the app after
  a while, and the screen changes only when the answer differs.
*/
const STALE_MS = 60_000;
const KEEP_KEY = "frenz:ai-credits:v1";
let kept: { answer: AiCreditsAnswer; at: number } | null = null;
function readKept(): typeof kept {
  if (kept) return kept;
  try {
    const raw = sessionStorage.getItem(KEEP_KEY);
    if (raw) kept = JSON.parse(raw) as NonNullable<typeof kept>;
  } catch {
    /* no storage */
  }
  return kept;
}
function writeKept(answer: AiCreditsAnswer) {
  kept = { answer, at: Date.now() };
  try {
    sessionStorage.setItem(KEEP_KEY, JSON.stringify(kept));
  } catch {
    /* fine */
  }
}

export function AiCreditsCard({
  className,
  refreshKey = 0,
  returnTo,
  compact = false,
  onLoaded,
  openPlansKey = 0,
}: {
  className?: string;
  refreshKey?: number;
  returnTo: string;
  compact?: boolean;
  onLoaded?: (answer: AiCreditsAnswer) => void;
  /** Each new value opens the plans sheet — the usage page's Plans button (owner, 2026-12-05). 0 = never asked. */
  openPlansKey?: number;
}) {
  const [data, setData] = useState<AiCreditsAnswer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false);
  const [managing, setManaging] = useState(false);

  const load = useCallback(async () => {
    const res = await getAiCredits();
    if (res.ok) {
      const { ok: _ok, ...answer } = res;
      const next = answer as AiCreditsAnswer;
      const prev = readKept();
      // only a real change touches the screen
      if (!prev || JSON.stringify(prev.answer) !== JSON.stringify(next)) setData(next);
      writeKept(next);
      setError(null);
      onLoaded?.(next);
    } else if (res.code !== "AUTH_REQUIRED") setError(res.error);
  }, [onLoaded]);

  // paint the kept answer before the browser shows a frame — no placeholder on re-entry or back-swipe
  useLayoutEffect(() => {
    const k = readKept();
    if (k) {
      setData(k.answer);
      onLoaded?.(k.answer);
    }
    // once per mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the Plans button on the page above: open this card's own plans sheet (it waits for the plans if they are still loading)
  useEffect(() => {
    if (openPlansKey > 0) setSheet(true);
  }, [openPlansKey]);

  const firstKey = useRef(refreshKey);
  useEffect(() => {
    const k = readKept();
    const forced = refreshKey !== firstKey.current;
    if (forced || !k || Date.now() - k.at > STALE_MS) void load();
    const onVisible = () => {
      const kk = readKept();
      if (!document.hidden && (!kk || Date.now() - kk.at > STALE_MS)) void load();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [load, refreshKey]);

  const manage = useCallback(async () => {
    haptic("selection");
    setManaging(true);
    let res = await openAiPlanManage();
    // a Flutterwave plan has no hosted page: confirm, then cancel at Flutterwave (access stays to the period end)
    if (res.ok && res.confirmCancel) {
      const until = res.periodEnd ? new Date(res.periodEnd).toLocaleDateString() : null;
      if (!window.confirm(`Cancel your AI plan? You keep it${until ? ` until ${until}` : " until the end of this period"} and won't be charged again.`)) {
        setManaging(false);
        return;
      }
      res = await openAiPlanManage(true);
    }
    setManaging(false);
    if (!res.ok) setError(res.error);
    else if (res.url) window.location.assign(res.url);
    else if (res.cancelled) setError(res.periodEnd ? `Cancelled — your plan stays active until ${new Date(res.periodEnd).toLocaleDateString()}.` : "Cancelled — no further charges.");
  }, []);

  if (!data) {
    return <div className={cn("h-28 animate-pulse rounded-[1.5rem] bg-secondary/60", className)} aria-busy="true" aria-label="Loading your AI allowance" />;
  }
  const e = data.entitlement;
  const plansOn = data.plans.enabled && data.plans.plans.length > 0;
  if (!plansOn && !e.plan) return null;

  if (!e.plan) {
    // no plan: the door to one — one line, one button, never a dashboard
    const cheapest = [...data.plans.plans].sort((a, b) => a.priceCents - b.priceCents)[0];
    return (
      <>
        <section className={cn("relative overflow-hidden rounded-[1.5rem] bg-card px-4 py-4 ring-1 ring-inset ring-black/[0.07] shadow-[0_8px_24px_-20px_rgba(30,40,90,0.45)]", className)}>
          <div className="relative flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 via-indigo-500 to-fuchsia-500 text-white">
              <Gem className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[14px] font-bold">AI plans</p>
              <p className="text-[12.5px] leading-snug text-muted-foreground">
                {cheapest ? `From ${formatCents(cheapest.priceCents, data.plans.symbol)}/${cheapest.interval === "yearly" ? "year" : "month"} · ${cheapest.dailyCredits} credits a day, ${cheapest.weeklyCredits} a week.` : "Daily and weekly credits for every AI feature."}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                haptic("selection");
                setSheet(true);
              }}
              className={aiButtonClass({ size: "sm", className: "shrink-0" })}
            >
              See plans
            </button>
          </div>
        </section>
        <AiPlansSheet open={sheet} onClose={() => setSheet(false)} plans={data.plans} currentPlan={null} returnTo={returnTo} />
      </>
    );
  }

  const top = e.plan === "ai_max";
  return (
    <>
      <section
        aria-label={`${e.planLabel}: ${e.usedToday} of ${e.dailyLimit} credits used today, ${e.usedThisWeek} of ${e.weeklyLimit} this week`}
        className={cn("relative overflow-hidden rounded-[1.5rem] bg-card px-4 py-4 ring-1 ring-inset ring-black/[0.07] shadow-[0_8px_24px_-20px_rgba(30,40,90,0.45)]", className)}
      >
        <div className="relative flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
              {top ? <Crown className="h-3.5 w-3.5 text-primary" aria-hidden /> : <Coins className="h-3.5 w-3.5 text-primary" aria-hidden />}
              {e.planLabel}
            </p>
            <p className="mt-1 text-[13px] text-muted-foreground">
              <span className="font-semibold text-foreground tabular-nums">{e.dailyLimit}</span> daily · <span className="font-semibold text-foreground tabular-nums">{e.weeklyLimit}</span> weekly
            </p>
          </div>
          {e.subscription?.cancelAtPeriodEnd && e.subscription.currentPeriodEnd ? (
            <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10.5px] font-bold text-amber-700 dark:text-amber-400">Ends {new Date(e.subscription.currentPeriodEnd).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</span>
          ) : e.subscription?.status === "past_due" ? (
            <span className="rounded-full bg-rose-500/10 px-2 py-0.5 text-[10.5px] font-bold text-rose-600">Payment due</span>
          ) : null}
        </div>

        <div className={cn("relative mt-4 grid gap-3", compact ? "grid-cols-2" : "grid-cols-2")}>
          <Ring label="Today" used={e.usedToday} limit={e.dailyLimit} remaining={e.remainingToday} resetsAt={e.dayResetsAt} />
          <Ring label="This week" used={e.usedThisWeek} limit={e.weeklyLimit} remaining={e.remainingThisWeek} resetsAt={e.weekResetsAt} />
        </div>

        <div className="relative mt-4 flex flex-wrap items-center gap-2">
          <p className="text-[12.5px] text-muted-foreground">
            Remaining: <span className="font-semibold text-foreground tabular-nums">{e.remainingToday}</span> today · <span className="font-semibold text-foreground tabular-nums">{e.remainingThisWeek}</span> this week
          </p>
          <span className="ml-auto flex items-center gap-2">
            {e.plan === "ai_pro" && data.plans.plans.some((p) => p.id === "ai_max" && p.purchasable) ? (
              <button
                type="button"
                onClick={() => {
                  haptic("selection");
                  setSheet(true);
                }}
                className={aiButtonClass({ size: "sm" })}
              >
                Upgrade to {data.plans.plans.find((p) => p.id === "ai_max")?.label ?? "AI Max"}
              </button>
            ) : null}
            {e.subscription?.manageable ? (
              <button type="button" onClick={() => void manage()} disabled={managing} className={aiButtonClass({ variant: "secondary", size: "sm" })}>
                {managing ? "Opening…" : "Manage"}
              </button>
            ) : null}
            {e.subscription?.cancelAtPeriodEnd && e.subscription.currentPeriodEnd ? <span className="text-[12px] text-muted-foreground">Ends {new Date(e.subscription.currentPeriodEnd).toLocaleDateString()}</span> : null}
            {/* 0321: a plan paid from the Frenz Coin wallet renews only from the wallet — the member's switch */}
            {e.subscription?.provider === "wallet" && e.subscription.active ? <PlanAutoRenewSwitch target="ai_plan" /> : null}
          </span>
        </div>
        {error ? <p className="relative mt-2 text-[12px] font-semibold text-rose-500">{error}</p> : null}
      </section>
      <AiPlansSheet open={sheet} onClose={() => setSheet(false)} plans={data.plans} currentPlan={e.plan} returnTo={returnTo} />
    </>
  );
}

/** One ring: used of limit, the remainder beside it, the reset under it. SVG, no library. */
function Ring({ label, used, limit, remaining, resetsAt }: { label: string; used: number; limit: number; remaining: number; resetsAt: string }) {
  const fraction = limit > 0 ? Math.min(1, used / limit) : 0;
  const r = 22;
  const c = 2 * Math.PI * r;
  const tone = remaining === 0 ? "text-rose-500" : fraction > 0.75 ? "text-amber-500" : "text-primary";
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-secondary/50 px-3 py-2.5">
      <svg viewBox="0 0 56 56" className="h-14 w-14 shrink-0 -rotate-90" aria-hidden>
        <circle cx="28" cy="28" r={r} fill="none" stroke="currentColor" strokeWidth="5" className="text-border/70" />
        <circle cx="28" cy="28" r={r} fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - fraction)} className={cn("transition-[stroke-dashoffset] duration-500", tone)} />
      </svg>
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{label}</p>
        <p className="text-[17px] font-bold leading-tight tabular-nums">
          {used} <span className="text-[12px] font-semibold text-muted-foreground">/ {limit}</span>
        </p>
        <p className="text-[11px] text-muted-foreground">
          {remaining} left · resets {relative(resetsAt)}
        </p>
      </div>
    </div>
  );
}
