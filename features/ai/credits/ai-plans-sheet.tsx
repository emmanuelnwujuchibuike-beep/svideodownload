"use client";

import { Check, Crown, Wallet, Coins } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useState } from "react";

import { aiButtonClass } from "@/features/ai/design/ai-button";
import { WalletPlanButton } from "@/features/plans/wallet-plan-button";
import { defaultProvider, formatPlanPrice, oncePayLabel, PaymentProviderPicker, usePaymentOptions, type PaymentProvider } from "@/features/ai/wallet/payment-provider-picker";
import type { CharacterReplaceCreditsView } from "@/lib/ai/character-replace/types";
import { beginAiPlanCheckout, buyAiPlanWithCredits } from "@/lib/ai/credits/client";
import type { AiPlansPublic } from "@/lib/ai/credits/config";
import { formatCents } from "@/lib/ai/economy";
import { haptic } from "@/lib/motion/haptics";
import { cn } from "@/lib/utils";

/*
  The sheet is the product's own (framer-motion inside) and is fetched only
  when a plan is asked for — the same split the recharge sheet uses.
*/
const GlassSheetShell = dynamic(() => import("@/features/ui/glass-sheet-shell").then((m) => m.GlassSheetShell), { ssr: false });

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  AI PRO / AI MAX — the plan cards, and the "not enough credits" moment
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-09-21: "Show a premium upgrade experience … AI Pro $10/month
 * 15 daily 70 weekly · AI Max $20/month 50 daily 250 weekly … DO NOT
 * hard-code those prices in the UI. Read them from the admin configuration."
 *
 * Every figure on a card is the server's (`/api/ai/credits` → the operator's
 * configuration). Opened from the allowance card ("Get AI Pro") and from a
 * refused start (`CR_CREDITS_REQUIRED`): then it says exactly what was
 * short — required, available today, available this week — and, when the
 * operator's policy allows, offers the wallet for this one generation.
 */
export function AiPlansSheet({
  open,
  onClose,
  plans,
  currentPlan,
  shortfall = null,
  returnTo,
  onPayFromWallet,
  walletLabel,
}: {
  open: boolean;
  onClose: () => void;
  plans: AiPlansPublic | null;
  currentPlan: "ai_pro" | "ai_max" | null;
  /** The refused generation's figures, when the sheet opened for one. */
  shortfall?: (CharacterReplaceCreditsView & { walletOffered: boolean; priceLabel: string | null }) | null;
  returnTo: string;
  /** Present when the operator's policy offers the wallet for this generation. */
  onPayFromWallet?: () => void;
  walletLabel?: string;
}) {
  const [busy, setBusy] = useState<"ai_pro" | "ai_max" | null>(null);
  const [error, setError] = useState<string | null>(null);
  // a provider choice per plan, only when the admin lets members choose and two can sell it here (Paystack alone today)
  const options = usePaymentOptions(open);
  const [provider, setProvider] = useState<PaymentProvider | null>(null);
  const providersFor = (plan: "ai_pro" | "ai_max") => options?.plans[plan] ?? [];
  const chosenFor = (plan: "ai_pro" | "ai_max") => {
    const list = providersFor(plan);
    return provider && list.includes(provider) ? provider : defaultProvider(list);
  };

  // Nigeria (2026-10-24): the two buttons, each with its price — card renews monthly, or one month by bank transfer / USSD
  const ngFor = (plan: "ai_pro" | "ai_max") => {
    const b = options?.ngBilling?.[plan];
    return b && (b.renew || b.once) ? b : null;
  };
  const subscribe = useCallback(
    async (plan: "ai_pro" | "ai_max", billing?: "renew" | "once") => {
      setBusy(plan);
      setError(null);
      haptic("medium");
      const list = options?.plans[plan] ?? [];
      const pick = provider && list.includes(provider) ? provider : (list[0] ?? null);
      // a Nigerian button is Flutterwave's (the server routes it); otherwise the member's provider pick as before
      const res = await beginAiPlanCheckout(plan, returnTo, billing ? null : list.length > 1 ? pick : null, billing);
      if (!res.ok) {
        setBusy(null);
        setError(res.error);
        return;
      }
      window.location.assign(res.url);
    },
    [returnTo, options, provider],
  );

  // 0192 (owner 2026-10-07): a plan can be paid with credits — one period, never renews; the server prices and debits it
  const [creditsBusy, setCreditsBusy] = useState<"ai_pro" | "ai_max" | null>(null);
  const payWithCredits = useCallback(
    async (plan: "ai_pro" | "ai_max") => {
      setCreditsBusy(plan);
      setError(null);
      haptic("medium");
      const res = await buyAiPlanWithCredits(plan);
      if (!res.ok) {
        setCreditsBusy(null);
        setError(res.error);
        return;
      }
      // the credits page celebrates the plan the server now holds (?plan_welcome=1)
      window.location.assign(`${returnTo}${returnTo.includes("?") ? "&" : "?"}plan_welcome=1`);
    },
    [returnTo],
  );

  const offered = plans?.plans ?? [];
  const rank = (p: "ai_pro" | "ai_max" | null) => (p === "ai_max" ? 2 : p === "ai_pro" ? 1 : 0);

  return (
    <GlassSheetShell open={open} onClose={onClose} title={shortfall ? "Not enough AI credits" : "AI plans"} fitContent defaultHeightVh={84}>
      <div className="px-4 pb-6">
        {shortfall ? (
          <div className="rounded-[1.25rem] border border-amber-500/35 bg-amber-500/[0.07] px-4 py-3.5">
            <p className="text-[13.5px] font-bold">Not enough AI credits for this generation.</p>
            <dl className="mt-2 grid grid-cols-3 gap-2 text-center">
              <Figure label="Required" value={shortfall.required} tone="warn" />
              <Figure label="Available today" value={shortfall.remainingToday} />
              <Figure label="Available this week" value={shortfall.remainingThisWeek} />
            </dl>
            <p className="mt-2 text-[12px] leading-relaxed text-muted-foreground">
              {shortfall.reason === "weekly" ? "This week's allowance is what's short." : "Today's allowance is what's short."} Today resets {relative(shortfall.dayResetsAt)}; the week resets {relative(shortfall.weekResetsAt)}.
            </p>
            {shortfall.walletOffered && onPayFromWallet ? (
              <button
                type="button"
                onClick={() => {
                  haptic("selection");
                  onPayFromWallet();
                }}
                className={aiButtonClass({ variant: "secondary", block: true, className: "mt-3" })}
              >
                <Wallet className="h-4 w-4" aria-hidden />
                {walletLabel ?? (shortfall.priceLabel ? `Pay ${shortfall.priceLabel} from my balance instead` : "Pay from my balance instead")}
              </button>
            ) : null}
          </div>
        ) : (
          <p className="text-[13px] leading-relaxed text-muted-foreground">An AI plan includes a daily and a weekly allowance of credits for every Frenz AI tool — video, audio, voice cloning and lip sync. Both allowances reset on their own — no top-ups to remember.</p>
        )}

        {!plans || !plans.enabled || offered.length === 0 ? (
          <p className="mt-4 rounded-2xl bg-secondary px-4 py-3 text-center text-[13px] font-semibold text-muted-foreground">AI plans aren&apos;t available right now.</p>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {offered.map((p) => {
              const isCurrent = currentPlan === p.id;
              const lower = rank(p.id) < rank(currentPlan);
              const top = p.id === "ai_max";
              return (
                <article
                  key={p.id}
                  className={cn(
                    "relative overflow-hidden rounded-[1.5rem] bg-card p-4",
                    top ? "border-transparent bg-gradient-to-br from-blue-600 via-indigo-500 to-fuchsia-500 text-white shadow-[0_18px_40px_-20px_rgba(79,70,229,0.6)]" : "ring-1 ring-inset ring-black/[0.07] shadow-[0_8px_24px_-20px_rgba(30,40,90,0.45)]",
                  )}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className={cn("flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em]", top ? "text-white/85" : "text-muted-foreground")}>
                        {top ? <Crown className="h-3.5 w-3.5" aria-hidden /> : <Coins className="h-3.5 w-3.5 text-primary" aria-hidden />}
                        {p.label}
                      </p>
                      <p className="mt-1.5 text-[26px] font-bold leading-none tabular-nums tracking-[-0.03em]">
                        {formatCents(p.priceCents, plans.symbol)}
                        <span className={cn("ml-1 text-[13px] font-semibold", top ? "text-white/80" : "text-muted-foreground")}>/{p.interval === "yearly" ? "year" : "month"}</span>
                      </p>
                    </div>
                    {isCurrent ? <span className={cn("rounded-full px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-[0.08em]", top ? "bg-white/20 text-white" : "bg-emerald-500/10 text-emerald-600")}>Your plan</span> : null}
                  </div>
                  <dl className="mt-4 grid grid-cols-2 gap-2">
                    <Allowance label="Daily" value={p.dailyCredits} light={top} />
                    <Allowance label="Weekly" value={p.weeklyCredits} light={top} />
                  </dl>
                  <ul className={cn("mt-4 space-y-1.5 text-[12.5px] leading-snug", top ? "text-white/90" : "text-foreground")}>
                    {(p.id === "ai_max"
                      ? ["Everything in AI Pro", "Higher daily and weekly allowance", "Maximum AI usage tier"]
                      : ["Text to Video and Image to Video", "Text to Audio, Voice Cloning and Lip Sync", "Future eligible AI features"]
                    ).map((line) => (
                      <li key={line} className="flex items-start gap-2">
                        <Check className={cn("mt-0.5 h-3.5 w-3.5 shrink-0", top ? "text-white" : "text-primary")} aria-hidden />
                        {line}
                      </li>
                    ))}
                  </ul>
                  {!isCurrent && !lower && p.purchasable && !ngFor(p.id) ? (
                    <PaymentProviderPicker providers={providersFor(p.id)} value={chosenFor(p.id)} onChange={setProvider} disabled={busy !== null} light={top} className="mt-4" />
                  ) : null}
                  {!isCurrent && !lower && p.purchasable && ngFor(p.id) ? (
                    <NgPlanButtons buttons={ngFor(p.id)!} busy={busy === p.id} disabled={busy !== null} top={top} onPick={(billing) => void subscribe(p.id, billing)} />
                  ) : (
                  <button
                    type="button"
                    disabled={isCurrent || lower || !p.purchasable || busy !== null}
                    onClick={() => void subscribe(p.id)}
                    className={
                      top
                        ? "mt-4 flex min-h-[48px] w-full items-center justify-center rounded-full bg-white text-[14px] font-bold text-indigo-700 transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
                        : aiButtonClass({ block: true, className: "mt-4 disabled:cursor-not-allowed disabled:opacity-60" })
                    }
                  >
                    {busy === p.id ? "Opening checkout…" : isCurrent ? "Current plan" : lower ? "Included in your plan" : !p.purchasable ? "Coming soon" : currentPlan ? `Upgrade to ${p.label}` : `Get ${p.label}`}
                  </button>
                  )}
                  {!isCurrent && !lower ? (
                    <button
                      type="button"
                      disabled={busy !== null || creditsBusy !== null}
                      onClick={() => void payWithCredits(p.id)}
                      className={cn(
                        "mt-2 flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full text-[13px] font-semibold transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60",
                        top ? "bg-white/15 text-white ring-1 ring-inset ring-white/40" : "bg-secondary text-foreground ring-1 ring-inset ring-black/[0.06]",
                      )}
                    >
                      <Wallet className="h-3.5 w-3.5" aria-hidden />
                      {creditsBusy === p.id ? "Paying with credits…" : `Pay with credits · ${p.creditsPrice.toLocaleString("en-US")} credits`}
                    </button>
                  ) : null}
                  {/* 0321: one period from the Frenz Coin wallet (US-dollar prices only), renewed from it if the member wants */}
                  {!isCurrent && !lower ? (
                    <WalletPlanButton
                      target="ai_plan"
                      plan={p.id}
                      cents={options?.walletPlans?.ai?.[p.id]}
                      onPaid={() => window.location.reload()}
                      className={cn(
                        "flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-full text-[13px] font-semibold transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60",
                        top ? "bg-white/15 text-white ring-1 ring-inset ring-white/40" : "bg-secondary text-foreground ring-1 ring-inset ring-black/[0.06]",
                      )}
                    />
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
        {error ? (
          <p role="alert" className="mt-3 text-[12.5px] font-semibold text-rose-500">
            {error}
          </p>
        ) : null}
        <p className="mt-3 text-center text-[11.5px] leading-relaxed text-muted-foreground">You pay on a secure checkout page and come straight back. Credits don&apos;t carry over between days or weeks. Cancel any time from Credit Balance.</p>
      </div>
    </GlassSheetShell>
  );
}

function Figure({ label, value, tone }: { label: string; value: number; tone?: "warn" }) {
  return (
    <div className="rounded-2xl bg-background/70 px-2 py-2">
      <dt className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{label}</dt>
      <dd className={cn("mt-0.5 text-[18px] font-bold tabular-nums", tone === "warn" && "text-amber-700 dark:text-amber-400")}>{value}</dd>
    </div>
  );
}

function Allowance({ label, value, light }: { label: string; value: number; light: boolean }) {
  return (
    <div className={cn("rounded-2xl px-3 py-2", light ? "bg-white/15" : "bg-secondary/60")}>
      <dt className={cn("text-[10px] font-semibold uppercase tracking-[0.08em]", light ? "text-white/75" : "text-muted-foreground")}>{label}</dt>
      <dd className="mt-0.5 text-[20px] font-bold leading-none tabular-nums">
        {value} <span className={cn("text-[11px] font-semibold", light ? "text-white/80" : "text-muted-foreground")}>credits</span>
      </dd>
    </div>
  );
}

/** "in 3 hours", "tomorrow", "in 4 days" — the reset, as a person says it. */
export function relative(iso: string): string {
  const ms = Date.parse(iso) - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return "shortly";
  const h = ms / 3_600_000;
  if (h < 1) return `in ${Math.max(1, Math.round(ms / 60_000))} min`;
  if (h < 24) return `in ${Math.round(h)} hour${Math.round(h) === 1 ? "" : "s"}`;
  const d = Math.round(h / 24);
  return d === 1 ? "tomorrow" : `in ${d} days`;
}

/**
 * Nigeria (2026-10-24): "Card — renews monthly" and "Bank transfer / USSD — 1 month", each showing what it charges
 * (lib/payments/ng-plan-billing.ts). A button whose price is unavailable is not shown.
 */
function NgPlanButtons({ buttons, busy, disabled, top, onPick }: { buttons: { renew: { currency: string; amountMinor: number } | null; once: { currency: string; amountMinor: number } | null }; busy: boolean; disabled: boolean; top: boolean; onPick: (billing: "renew" | "once") => void }) {
  const primary = top
    ? "mt-4 flex min-h-[48px] w-full flex-col items-center justify-center rounded-full bg-white px-4 text-indigo-700 transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
    : aiButtonClass({ block: true, className: "mt-4 flex-col disabled:cursor-not-allowed disabled:opacity-60" });
  const secondary = cn(
    "mt-2 flex min-h-[48px] w-full flex-col items-center justify-center rounded-full px-4 transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60",
    top ? "bg-white/15 text-white ring-1 ring-inset ring-white/40" : "bg-secondary text-foreground ring-1 ring-inset ring-black/[0.06]",
  );
  return (
    <div>
      {buttons.renew ? (
        <button type="button" disabled={disabled} onClick={() => onPick("renew")} className={primary}>
          <span className="text-[14px] font-bold">{busy ? "Opening checkout…" : `Card — ${formatPlanPrice(buttons.renew)}/month`}</span>
          <span className="text-[11px] font-medium opacity-80">Renews monthly · cancel anytime</span>
        </button>
      ) : null}
      {buttons.once ? (
        <button type="button" disabled={disabled} onClick={() => onPick("once")} className={buttons.renew ? secondary : primary}>
          <span className="text-[13px] font-semibold">{busy ? "Opening checkout…" : `${oncePayLabel(buttons.once.currency)} — ${formatPlanPrice(buttons.once)}`}</span>
          <span className="text-[11px] font-medium opacity-80">1 month · doesn&apos;t renew</span>
        </button>
      ) : null}
    </div>
  );
}
