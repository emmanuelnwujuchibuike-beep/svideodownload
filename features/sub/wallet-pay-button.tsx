"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { Loader2, Wallet } from "lucide-react";

import { useEntitlements } from "@/features/auth/use-entitlements";
import { invalidateCoinGlance } from "@/features/wallet/coin-glance";

const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/**
 * "Pay from wallet" on the Exclusive subscribe card (0320; owner, 2026-11-03: "they fund Wallet and subscribe from
 * wallet … renew should be automatically from the wallet"). The server prices it — the same price + fee as a card —
 * and takes AVAILABLE Frenz Coin in one step; access opens at once (no checkout to come back from). "Renew from my
 * wallet" is on by default and can be switched off here or in Manage subscriptions. Shown only while Frenz Coin is on.
 */
export function WalletPayButton({ creatorId, months, promotionId, label, onPaid }: { creatorId: string; months?: number; promotionId?: string | null; label: string; onPaid: () => void }) {
  const { frenzCoin, ready } = useEntitlements();
  const [busy, setBusy] = useState(false);
  const [autoRenew, setAutoRenew] = useState(true);
  const [note, setNote] = useState<{ text: string; topUp?: boolean } | null>(null);
  const latch = useRef(false);
  if (!ready || !frenzCoin) return null;

  const pay = async () => {
    if (latch.current) return;
    latch.current = true;
    setBusy(true);
    setNote(null);
    const res = await fetch("/api/sub/wallet-pay", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ creatorId, ...(months ? { months } : {}), ...(promotionId !== undefined ? { promotionId } : {}), autoRenew }) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { ok?: boolean; error?: string; reason?: string; neededCents?: number; availableCents?: number } | null;
    latch.current = false;
    setBusy(false);
    if (res?.ok && j?.ok) {
      invalidateCoinGlance();
      onPaid();
      return;
    }
    if (j?.reason === "insufficient") return setNote({ text: `Your wallet has ${usd(j.availableCents ?? 0)} available; this needs ${usd(j.neededCents ?? 0)}.`, topUp: true });
    setNote({ text: res?.status === 401 ? "Sign in again to subscribe." : (j?.error ?? "Couldn't take the payment. Nothing was charged.") });
  };

  return (
    <div className="mt-2.5">
      <button type="button" onClick={() => void pay()} disabled={busy} className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full border border-frenz-line bg-frenz-card text-[15px] font-bold text-frenz-ink transition active:scale-[0.99] disabled:opacity-60">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Wallet className="h-4 w-4" aria-hidden />}
        {busy ? "Paying from your wallet…" : label}
      </button>
      <label className="mt-2 flex items-center justify-center gap-2 text-xs text-frenz-muted">
        <input type="checkbox" checked={autoRenew} onChange={(e) => setAutoRenew(e.target.checked)} className="h-4 w-4 accent-[hsl(var(--frenz-violet))]" />
        Renew automatically from my wallet
      </label>
      {note ? (
        <p role="alert" className="mt-1.5 text-center text-[12.5px] font-medium text-rose-600 dark:text-rose-400">
          {note.text}{" "}
          {note.topUp ? (
            <Link href="/wallet/deposit" prefetch={false} className="font-bold text-frenz-violet underline">
              Top up your wallet
            </Link>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}
