"use client";

import { CheckCircle2, Coins, CreditCard, Loader2, Wallet, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import type { PaymentRegion } from "@/features/payments/region-choice";
import { countryForTimeZone } from "@/lib/geo/timezone-country";
import { haptic } from "@/lib/motion/haptics";
import { setCardUsdChoice } from "@/lib/payments/pay-method-cookie";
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
  // one button, one route: the Bachs checkout for everyone (owner 2026-12-12) — card, bank or crypto on Bachs' page
  const region: PaymentRegion = "africa";
  const [busy, setBusy] = useState(false);
  // which button opened the checkout: the member's own ways to pay, or card in dollars (owner 2026-12-13)
  const [via, setVia] = useState<"any" | "card">("any");
  // Nigeria pays in naira, never by USD card (owner 2026-12-14). The phone's own time zone, as the server reads it
  // (lib/geo/limit-region.ts); read after mount so the server and first client render agree.
  // and only while the admin switch is on (owner 2026-12-14, Admin → Pricing → USD card): hidden until the answer
  // says yes, so a failed check never shows a button Bachs would refuse
  const [showCard, setShowCard] = useState(false);
  // the admin's card fee, shown on the button before the tap (owner 2026-12-14) — Bachs charges the price plus this
  const [cardFeeCents, setCardFeeCents] = useState(0);
  useEffect(() => {
    let nigeria = false;
    try {
      nigeria = countryForTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone) === "NG";
    } catch {
      /* no zone: the server still charges Nigeria in naira */
    }
    if (nigeria) return;
    let live = true;
    fetch("/api/payments/card-usd")
      .then((r) => (r.ok ? (r.json() as Promise<{ on?: boolean; feeCents?: number }>) : null))
      .then((j) => {
        if (!live || j?.on !== true) return;
        if (typeof j.feeCents === "number" && Number.isInteger(j.feeCents) && j.feeCents > 0) setCardFeeCents(j.feeCents);
        setShowCard(true);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [short, setShort] = useState<{ neededCents: number; availableCents: number } | null>(null);
  const [paid, setPaid] = useState<string | null>(null);
  const latch = useRef(false);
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

  const go = async (method: "any" | "card" = "any") => {
    if (!region || latch.current) return;
    latch.current = true;
    haptic("selection");
    setVia(method);
    // read by the server's bachsChargeFor for this one checkout request (lib/payments/pay-method-cookie.ts)
    setCardUsdChoice(method === "card");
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
  // the button says only this (owner 2026-12-12)
  const label = busy && via === "any" ? "Opening checkout…" : `Pay with wallet${price}`;
  const cardFee = cardFeeCents > 0 ? ` + ${usd(cardFeeCents)} card fee` : "";
  const cardLabel = busy && via === "card" ? "Opening checkout…" : `Pay by card in USD${price}${cardFee}`;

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

            <button
              type="button"
              disabled={busy}
              onClick={() => void go("any")}
              className={cn(
                "mt-4 inline-flex min-h-[54px] w-full items-center justify-center gap-2 rounded-full bg-foreground px-6 text-[15px] font-bold text-background",
                "transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45",
              )}
            >
              {busy && via === "any" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Wallet className="size-4" aria-hidden />}
              {label}
            </button>

            {!showCard ? null : (
            <button
              type="button"
              disabled={busy}
              onClick={() => void go("card")}
              className={cn(
                "mt-2.5 inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-full border border-border px-6 text-[14px] font-bold",
                "transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45",
              )}
            >
              {busy && via === "card" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <CreditCard className="size-4" aria-hidden />}
              {cardLabel}
            </button>
            )}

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

