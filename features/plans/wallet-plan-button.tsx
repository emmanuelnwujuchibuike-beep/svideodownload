"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Loader2, Wallet } from "lucide-react";

import { invalidateCoinGlance } from "@/features/wallet/coin-glance";

const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/**
 * "Pay from wallet" for AI Pro / AI Max and Pro / Business (0321; owner, 2026-11-03: "they fund Wallet and subscribe
 * from wallet … renew should be automatically from the wallet"). The price comes from the server (the plan's own dollar
 * price; null = not offered from the wallet, and nothing renders). One period is paid from AVAILABLE Frenz Coin; "Renew
 * automatically from my wallet" is on by default. No checkout page: the plan is on as soon as this answers.
 */
export function WalletPlanButton({ target, plan, cents, onPaid, className }: { target: "ai_plan" | "site_plan"; plan: "ai_pro" | "ai_max" | "pro" | "business"; cents: number | null | undefined; onPaid: () => void; className?: string }) {
  const [busy, setBusy] = useState(false);
  const [autoRenew, setAutoRenew] = useState(true);
  const [note, setNote] = useState<{ text: string; topUp?: boolean } | null>(null);
  const latch = useRef(false);
  if (!cents) return null;

  const pay = async () => {
    if (latch.current) return;
    latch.current = true;
    setBusy(true);
    setNote(null);
    const res = await fetch("/api/plans/wallet-pay", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target, plan, autoRenew }) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { ok?: boolean; error?: string; reason?: string; neededCents?: number; availableCents?: number } | null;
    latch.current = false;
    setBusy(false);
    if (res?.ok && j?.ok) {
      invalidateCoinGlance();
      onPaid();
      return;
    }
    if (res?.status === 401) {
      window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`;
      return;
    }
    if (j?.reason === "insufficient") return setNote({ text: `Your wallet has ${usd(j.availableCents ?? 0)} available; this needs ${usd(j.neededCents ?? cents)}.`, topUp: true });
    setNote({ text: j?.error ?? "Couldn't take the payment. Nothing was charged." });
  };

  return (
    <div className="mt-2">
      <button type="button" onClick={() => void pay()} disabled={busy} className={className ?? "flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-border px-3 py-2.5 text-center text-sm font-semibold transition hover:bg-secondary disabled:opacity-60"}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Wallet className="h-4 w-4" aria-hidden />}
        {busy ? "Paying from your wallet…" : `Pay from wallet · ${usd(cents)}`}
      </button>
      <label className="mt-1.5 flex items-center justify-center gap-2 text-[11.5px] text-muted-foreground">
        <input type="checkbox" checked={autoRenew} onChange={(e) => setAutoRenew(e.target.checked)} className="h-3.5 w-3.5" />
        Renew automatically from my wallet
      </label>
      {note ? (
        <p role="alert" className="mt-1 text-center text-xs text-red-500 dark:text-red-400">
          {note.text}{" "}
          {note.topUp ? (
            <Link href="/wallet/deposit" prefetch={false} className="font-semibold underline">
              Top up your wallet
            </Link>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
