"use client";

import { CheckCircle2, Coins, CreditCard, Loader2, Smartphone, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { CryptoWalletHint, RegionChoice, type PaymentRegion } from "@/features/payments/region-choice";
import { haptic } from "@/lib/motion/haptics";
import { cn } from "@/lib/utils";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE REGION PAGE — what every paid button opens first (owner 2026-12-11)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * "the top up or subscribe button should open a region selection page, users should pick between africa or rest of
 * the world, rest of the world should use crypto payment alone through wallet, while africa sees kora and opens the
 * payment method provided."
 *
 *   Africa            → `africa()` asks the server for a Korapay checkout (the server checks the pick against the
 *                       device's own location) and the page goes there.
 *   Rest of the world → `world()` pays from the Frenz Coin wallet. Not enough coins: one tap to the crypto deposit
 *                       page with the shortfall filled in.
 *
 * Nothing is pre-selected. Opened through `usePaymentRegion` (features/payments/use-payment-region.tsx), which loads
 * this file only when a member taps Pay — it never weighs on a page's first load. Portalled to <body> (a fixed overlay
 * inside blurred chrome is clipped otherwise).
 */

export type AfricaResult = { ok: true; url: string } | { ok: false; error: string };
export type WorldResult = { ok: true; message?: string } | { ok: false; error: string; neededCents?: number; availableCents?: number; login?: boolean };

export interface RegionGateRequest {
  /** what is being paid for, e.g. "Top up credits" */
  title: string;
  /** the server's price in US cents, shown on the buttons (null: not shown) */
  priceUsdCents: number | null;
  africa: () => Promise<AfricaResult>;
  world: () => Promise<WorldResult>;
  /** after a wallet payment went through and the member closed the page */
  onWorldPaid?: () => void;
}

const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** The deposit page with crypto picked and the shortfall filled in (never below one cent). */
export function cryptoDepositHref(neededCents: number, availableCents: number): string {
  const short = Math.max(1, Math.ceil(neededCents - Math.max(0, availableCents)));
  return `/wallet/deposit?method=crypto&amount=${(short / 100).toFixed(2)}`;
}

export function RegionGate({ request, onClose }: { request: RegionGateRequest; onClose: () => void }) {
  const [region, setRegion] = useState<PaymentRegion | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [short, setShort] = useState<{ neededCents: number; availableCents: number } | null>(null);
  const [paid, setPaid] = useState<string | null>(null);
  const latch = useRef(false);
  // Africa: what THIS member will be charged, in their own currency, and how they can pay (owner 2026-12-11) — asked of
  // the server once Africa is picked; display only, the checkout decides again and pins what it charges
  const [quote, setQuote] = useState<{ currency: string; amountMinor: number; methods: string } | null>(null);
  useEffect(() => {
    if (region !== "africa" || request.priceUsdCents === null) return;
    let live = true;
    fetch(`/api/payments/africa-quote?usd=${request.priceUsdCents}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { ok?: boolean; currency?: string; amountMinor?: number; methods?: string } | null) => {
        if (live && j?.ok && typeof j.currency === "string" && typeof j.amountMinor === "number" && typeof j.methods === "string") setQuote({ currency: j.currency, amountMinor: j.amountMinor, methods: j.methods });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [region, request.priceUsdCents]);
  const handedOff = useRef(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [busy, onClose]);

  /*
    Cancelled on Korapay (owner 2026-12-11: "when i cancel a payment in process it gets stuck"): the back button / the
    iOS PWA brings this page back from the back-forward cache with the sheet still "Opening Korapay…" and Close disabled.
    Coming back to the page (restored, or visible again after the hand-off) frees the sheet so the member can close it or
    pick again. Nothing was charged on our side; the open attempt is abandoned by the reconcile job.
  */
  useEffect(() => {
    const free = () => {
      if (!latch.current) return;
      latch.current = false;
      setBusy(false);
    };
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) free();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && handedOff.current) free();
    };
    window.addEventListener("pageshow", onShow);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("pageshow", onShow);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const go = async () => {
    if (!region || latch.current) return;
    latch.current = true;
    haptic("selection");
    setBusy(true);
    setError(null);
    setShort(null);
    if (region === "africa") {
      const r = await request.africa().catch((): AfricaResult => ({ ok: false, error: "Couldn't open the payment. Check your connection and try again." }));
      if (r.ok) {
        // a full navigation to Korapay's page — never a popup. The button stays busy until the page leaves (and is
        // freed if the member comes back without paying — the pageshow / visibility effect above).
        handedOff.current = true;
        window.location.assign(r.url);
        return;
      }
      setError(r.error);
    } else {
      const r = await request.world().catch((): WorldResult => ({ ok: false, error: "Couldn't take the payment. Nothing was charged." }));
      if (r.ok) {
        haptic("medium");
        setPaid(r.message ?? "Paid from your wallet.");
      } else if (r.login) {
        window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
        return;
      } else {
        setError(r.error);
        if (r.neededCents !== undefined) setShort({ neededCents: r.neededCents, availableCents: r.availableCents ?? 0 });
      }
    }
    latch.current = false;
    setBusy(false);
  };

  const close = () => {
    if (busy) return;
    if (paid) request.onWorldPaid?.();
    onClose();
  };

  const price = request.priceUsdCents !== null ? ` · ${usd(request.priceUsdCents)}` : "";
  const label = busy
    ? region === "africa"
      ? "Opening checkout…"
      : "Paying from your wallet…"
    : region === "africa"
      ? `Continue to checkout${price}`
      : region === "world"
        ? `Pay from wallet${price}`
        : "Choose where you're paying from";

  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={request.title}>
      <button type="button" aria-label="Close" onClick={close} className="absolute inset-0 bg-black/40" />
      <div className="relative w-full max-w-md rounded-t-3xl bg-background px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4 shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-[17px] font-bold">{request.title}</h2>
          <button type="button" onClick={close} disabled={busy} aria-label="Close" className="grid size-9 place-items-center rounded-full hover:bg-muted disabled:opacity-50">
            <X className="size-[18px]" aria-hidden />
          </button>
        </div>

        {paid ? (
          <div className="py-6 text-center">
            <CheckCircle2 className="mx-auto size-10 text-emerald-500" aria-hidden />
            <p className="mt-3 text-[15px] font-bold">{paid}</p>
            <button type="button" onClick={close} className="mt-5 inline-flex min-h-[50px] w-full items-center justify-center rounded-full bg-foreground px-6 text-[15px] font-bold text-background">
              Done
            </button>
          </div>
        ) : (
          <>
            <RegionChoice className="mt-3" value={region} onChange={(r) => { setRegion(r); setError(null); setShort(null); }} disabled={busy} />
            {region === "world" ? <CryptoWalletHint className="mt-3" /> : null}
            {region === "africa" && quote ? <LocalQuote quote={quote} /> : null}

            <button
              type="button"
              disabled={busy || !region}
              onClick={() => void go()}
              className={cn(
                "mt-4 inline-flex min-h-[54px] w-full items-center justify-center gap-2 rounded-full bg-foreground px-6 text-[15px] font-bold text-background",
                "transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45",
              )}
            >
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : region === "world" ? <Coins className="size-4" aria-hidden /> : null}
              {label}
            </button>

            {error ? (
              <p role="alert" className="mt-3 text-center text-[12.5px] font-semibold text-rose-500">
                {error}
              </p>
            ) : null}
            {short ? (
              <Link
                href={cryptoDepositHref(short.neededCents, short.availableCents)}
                prefetch={false}
                className="mt-3 inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-full border border-border px-6 text-[14px] font-bold"
              >
                <Coins className="size-4" aria-hidden />
                Add {usd(Math.max(1, short.neededCents - short.availableCents))} with crypto
              </Link>
            ) : null}
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}

/** The Africa charge in the member's own currency, and the ways they can pay it. */
function LocalQuote({ quote }: { quote: { currency: string; amountMinor: number; methods: string } }) {
  let amount: string;
  try {
    amount = new Intl.NumberFormat(undefined, { style: "currency", currency: quote.currency, currencyDisplay: "narrowSymbol" }).format(quote.amountMinor / 100);
  } catch {
    amount = `${quote.currency} ${(quote.amountMinor / 100).toFixed(2)}`;
  }
  const Icon = /mobile money/i.test(quote.methods) ? Smartphone : CreditCard;
  return (
    <div className="mt-3 flex items-center gap-3 rounded-2xl border border-border px-3.5 py-3">
      <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted">
        <Icon className="size-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold tabular-nums">You pay {amount}</span>
        <span className="block text-[12.5px] text-muted-foreground">{quote.methods}</span>
      </span>
    </div>
  );
}
