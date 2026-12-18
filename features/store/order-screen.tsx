"use client";

import { AlertCircle, Check, CheckCircle2, Copy, Eye, EyeOff, Globe, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { SubHeader, WalletScreen } from "@/features/wallet/wallet-ui";
import { cn } from "@/lib/utils";

import { countryName, faceValue, type MemberOrder, storeApi, usd } from "./api";
import { OrderProgress } from "./order-progress";

/** Checks while the page is open and the order is still being secured: quick first, then backing off, then on tap. */
const WAITS_MS = [2_000, 3_000, 5_000, 8_000, 13_000, 20_000, 30_000, 45_000, 60_000];

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* the code stays selectable on screen */
    }
  };
  return (
    <div className="flex items-center gap-3 rounded-2xl bg-white px-4 py-3 shadow-frenz-card dark:bg-frenz-fill/70">
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-semibold text-frenz-muted">{label}</span>
        <span className="block select-all break-all font-mono text-[17px] font-bold tracking-wide text-frenz-ink">{value}</span>
      </span>
      <button type="button" onClick={copy} aria-label={`Copy ${label.toLowerCase()}`} className="flex h-11 shrink-0 touch-manipulation items-center gap-1.5 rounded-full bg-frenz-ink px-4 text-sm font-bold text-white outline-none transition active:scale-95 focus-visible:ring-2 focus-visible:ring-frenz-blue dark:bg-white dark:text-frenz-ink">
        {copied ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

/**
 * /wallet/store/orders/:id — one order: the steps while it is secured, then the order-success screen with the code
 * (owner spec Phase 7). The code is fetched by POST only when shown, never kept in the page's HTML.
 */
export function OrderScreen({ initial, isNew }: { initial: MemberOrder; isNew: boolean }) {
  const [order, setOrder] = useState(initial);
  const [code, setCode] = useState<{ code: string; pin: string | null; serial: string | null } | null>(null);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [hidden, setHidden] = useState(!isNew);
  const tries = useRef(0);
  const [waiting, setWaiting] = useState(false);

  const live = order.stage === "confirming_payment" || order.stage === "processing" || order.stage === "securing_code";

  // keep checking while the order is still being secured — only while the page is visible, and never past the list
  useEffect(() => {
    if (!live) return;
    const life = new AbortController();
    let timer: number | undefined;
    const tick = async () => {
      if (document.visibilityState !== "visible") {
        timer = window.setTimeout(tick, 2_000);
        return;
      }
      const r = await storeApi.order(order.id, life.signal);
      if (life.signal.aborted) return;
      tries.current += 1;
      if (r.ok) setOrder(r.data.order);
      const wait = WAITS_MS[tries.current];
      if (wait && (!r.ok || r.data.order.stage === order.stage || ["confirming_payment", "processing", "securing_code"].includes(r.data.order.stage))) timer = window.setTimeout(tick, wait);
      else if (!wait) setWaiting(true);
    };
    timer = window.setTimeout(tick, WAITS_MS[0]);
    return () => {
      life.abort();
      if (timer) window.clearTimeout(timer);
    };
  }, [live, order.id, order.stage]);

  useEffect(() => {
    if (order.stage !== "delivered" || order.kind === "topup" || hidden || code) return;
    let gone = false;
    void storeApi.reveal(order.id).then((r) => {
      if (gone) return;
      if (r.ok) setCode(r.data);
      else setCodeError(r.error);
    });
    return () => {
      gone = true;
    };
  }, [order.stage, order.kind, order.id, hidden, code]);

  const checkAgain = async () => {
    setWaiting(false);
    tries.current = 0;
    const r = await storeApi.order(order.id);
    if (r.ok) setOrder(r.data.order);
  };

  const face = faceValue(order.faceValueMinor, order.faceCurrency);
  const rows: [string, string][] = [
    ["Product", order.productName],
    ...(order.kind === "topup" && order.recipient ? ([[order.service === "bill" ? "Account" : "Phone", order.recipient]] as [string, string][]) : []),
    ...(face ? ([["Value", face]] as [string, string][]) : []),
    ...(order.redemptionCountry ? ([["Redeem in", countryName(order.redemptionCountry)]] as [string, string][]) : []),
    ["Paid", usd(order.priceCents)],
    ["Reference", order.reference],
    ["Date", new Date(order.deliveredAt ?? order.createdAt).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })],
  ];

  return (
    <WalletScreen label="Your order">
      <SubHeader title={order.stage === "delivered" ? (order.kind === "topup" ? "Top-up delivered" : "Code delivered") : "Your order"} back="/wallet" backLabel="Wallet" />

      {order.stage === "delivered" && order.kind === "topup" ? (
        <div className="mx-4 mt-6 flex flex-col items-center gap-2 text-center">
          <CheckCircle2 size={44} className="text-emerald-500" aria-hidden />
          <p className="text-lg font-bold text-frenz-ink">Top-up delivered</p>
          <p className="text-sm text-frenz-muted">The operator confirmed it{order.recipient ? ` for ${order.recipient}` : ""}.</p>
        </div>
      ) : order.stage === "delivered" ? (
        <div className="mx-4 mt-4 space-y-3">
          <div className="flex flex-col items-center gap-2 py-3 text-center">
            <CheckCircle2 size={44} className="text-emerald-500" aria-hidden />
            <p className="text-lg font-bold text-frenz-ink">Your code is ready</p>
            <p className="text-sm text-frenz-muted">Keep it private — anyone with the code can redeem it.</p>
          </div>
          {hidden ? (
            <button type="button" onClick={() => setHidden(false)} className="flex h-12 w-full touch-manipulation items-center justify-center gap-2 rounded-full bg-frenz-ink text-[15px] font-bold text-white active:scale-[0.98] dark:bg-white dark:text-frenz-ink">
              <Eye size={18} aria-hidden /> Show code
            </button>
          ) : code ? (
            <>
              <CopyRow label="Code" value={code.code} />
              {code.pin ? <CopyRow label="PIN" value={code.pin} /> : null}
              {code.serial ? <CopyRow label="Serial" value={code.serial} /> : null}
              <button type="button" onClick={() => setHidden(true)} className="mx-auto flex h-10 touch-manipulation items-center gap-1.5 text-sm font-semibold text-frenz-muted">
                <EyeOff size={16} aria-hidden /> Hide code
              </button>
            </>
          ) : codeError ? (
            <p role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">
              {codeError}
            </p>
          ) : (
            <div className="h-[68px] animate-pulse rounded-2xl bg-frenz-fill motion-reduce:animate-none" aria-label="Opening your code" />
          )}
        </div>
      ) : order.stage === "returned" ? (
        <div className="mx-4 mt-6 flex flex-col items-center gap-2 text-center">
          <RotateCcw size={40} className="text-frenz-violet" aria-hidden />
          <p className="text-lg font-bold text-frenz-ink">Your coins are back</p>
          <p className="text-sm text-frenz-muted">{order.failureReason ?? "This order couldn't be completed."} {usd(order.priceCents)} was returned to your wallet.</p>
        </div>
      ) : order.stage === "needs_attention" ? (
        <div className="mx-4 mt-6 flex flex-col items-center gap-2 text-center">
          <AlertCircle size={40} className="text-amber-500" aria-hidden />
          <p className="text-lg font-bold text-frenz-ink">We&apos;re checking this order</p>
          <p className="text-sm text-frenz-muted">The supplier hasn&apos;t confirmed it yet. Your coins are held, not lost — you&apos;ll get your code or your coins back, and a notification either way.</p>
        </div>
      ) : (
        <div className="mx-4 mt-4 rounded-2xl bg-frenz-fill p-4">
          <OrderProgress stage={order.stage} />
          {waiting ? (
            <button type="button" onClick={checkAgain} className="mt-4 flex h-11 w-full touch-manipulation items-center justify-center rounded-full bg-white text-sm font-bold text-frenz-ink shadow-frenz-card active:scale-[0.98] dark:bg-frenz-fill">
              Check again
            </button>
          ) : null}
          <p className="mt-3 text-xs text-frenz-muted">You can leave this page — we&apos;ll notify you the moment {order.kind === "topup" ? "the operator confirms it" : "your code arrives"}.</p>
        </div>
      )}

      <dl className={cn("mx-4 mt-5 divide-y divide-frenz-line rounded-2xl border border-white bg-white text-sm shadow-frenz-card dark:border-frenz-line dark:bg-frenz-fill/70")}>
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-start justify-between gap-4 px-4 py-3">
            <dt className="shrink-0 text-frenz-muted">{k}</dt>
            <dd className="break-all text-right font-semibold text-frenz-ink">{v}</dd>
          </div>
        ))}
      </dl>

      {order.instructions ? (
        <section className="mx-4 mt-4 rounded-2xl bg-frenz-fill px-4 py-3">
          <h2 className="flex items-center gap-1.5 text-sm font-bold text-frenz-ink">
            <Globe size={15} aria-hidden /> How to redeem
          </h2>
          <p className="mt-1 whitespace-pre-line text-[13px] leading-relaxed text-frenz-muted">{order.instructions}</p>
        </section>
      ) : null}
    </WalletScreen>
  );
}
