"use client";

import { Bitcoin, CreditCard, Landmark, Loader2, X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import type { TopupProviderId } from "@/lib/ai/credits/wallet-config";

/**
 * "How do you want to pay?" — what Subscribe opens (owner, 2026-11-05: "this subscribe button shouldn't automatically
 * use paystack, it should open option of paystack, Flutterwave and crypto").
 *
 * The card rails are the server's list for THIS member (`/api/payments/options` → `sub`): the same routing, the same
 * Paystack countries and the same configured-provider rules the subscription checkout applies, so a choice shown here is
 * one the checkout accepts. Crypto is a Frenz Coin deposit in USDT / USDC (0319) — shown when the admin switched it on;
 * the deposit tops up the wallet and the subscription is then paid from it (0320).
 */
export type SubPayChoice = TopupProviderId | "crypto";

interface Options {
  sub?: TopupProviderId[];
  crypto?: boolean;
}

const CARD: Record<TopupProviderId, { label: string; hint: string; Icon: typeof CreditCard }> = {
  paystack: { label: "Paystack", hint: "Card, bank transfer, USSD", Icon: Landmark },
  flutterwave: { label: "Flutterwave", hint: "Card, in US dollars", Icon: CreditCard },
};

export function SubscribePaySheet({ onPick, onClose, busy }: { onPick: (c: SubPayChoice) => void; onClose: () => void; busy: boolean }) {
  const [opts, setOpts] = useState<Options | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/payments/options")
      .then((r) => (r.ok ? (r.json() as Promise<Options>) : Promise.reject()))
      .then((o) => alive && setOpts(o))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  // a failed read still offers both card rails — the checkout decides, as it always did
  const cards: TopupProviderId[] = opts?.sub?.length ? opts.sub : failed ? ["paystack", "flutterwave"] : [];
  const crypto = !!opts?.crypto;
  const loading = !opts && !failed;

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[96] flex items-end justify-center" role="dialog" aria-modal="true" aria-label="Choose how to pay">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/50" />
      <div className="frenz-ui relative w-full max-w-md rounded-t-[26px] bg-frenz-card px-4 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-4 text-frenz-ink shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <p className="m-0 text-[17px] font-bold">How do you want to pay?</p>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-9 w-9 items-center justify-center rounded-full bg-frenz-fill">
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
        {loading ? (
          <div className="flex items-center justify-center py-8 text-frenz-muted">
            <Loader2 className="h-5 w-5 animate-spin" aria-label="Loading payment options" />
          </div>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {cards.map((p) => {
              const { label, hint, Icon } = CARD[p];
              return (
                <li key={p}>
                  <Choice icon={<Icon className="h-5 w-5" aria-hidden />} label={label} hint={hint} disabled={busy} onClick={() => onPick(p)} />
                </li>
              );
            })}
            {crypto ? (
              <li>
                <Choice
                  icon={<Bitcoin className="h-5 w-5" aria-hidden />}
                  label="Crypto"
                  hint="USDT · USDC — added to your wallet, then you subscribe from it"
                  disabled={busy}
                  onClick={() => onPick("crypto")}
                />
              </li>
            ) : null}
            {cards.length === 0 && !crypto ? <p className="m-0 py-4 text-center text-[14px] text-frenz-muted">Payments are unavailable right now. Try again shortly.</p> : null}
          </ul>
        )}
      </div>
    </div>,
    document.body,
  );
}

function Choice({ icon, label, hint, onClick, disabled }: { icon: React.ReactNode; label: string; hint: string; onClick: () => void; disabled: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-[60px] w-full items-center gap-3 rounded-2xl border border-frenz-line bg-frenz-page px-4 py-3 text-left transition active:scale-[0.99] disabled:opacity-60"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-frenz-violet/10 text-frenz-violet">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold">{label}</span>
        <span className="block text-[12.5px] text-frenz-muted">{hint}</span>
      </span>
    </button>
  );
}
