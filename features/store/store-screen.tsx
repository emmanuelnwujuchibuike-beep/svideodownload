"use client";

import { ChevronRight, Gamepad2, Gift, Globe, ReceiptText, ShieldCheck, Tv } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";

import { GlassSheetShell } from "@/features/ui/glass-sheet-shell";
import { SectionTitle } from "@/features/wallet/wallet-ui";
import { cn } from "@/lib/utils";

import { countryName, faceValue, type MemberOrder, newIdempotencyKey, type OrderStage, type StoreProduct, storeApi, usd } from "./api";
import { OrderProgress } from "./order-progress";

const CATEGORIES: { id: string; label: string; Icon: typeof Gift }[] = [
  { id: "all", label: "All", Icon: Gift },
  { id: "gift_card", label: "Gift cards", Icon: Gift },
  { id: "subscription", label: "Subscriptions", Icon: Tv },
  { id: "gaming", label: "Gaming", Icon: Gamepad2 },
];

function ProductIcon({ category, className }: { category: string; className?: string }) {
  const Icon = category === "subscription" ? Tv : category === "gaming" ? Gamepad2 : Gift;
  return <Icon className={className} aria-hidden />;
}

/**
 * Digital codes, right under the wallet dashboard on /wallet (0351, owner 2026-12-14: "they should be displayed below
 * the dashboard, not in a hidden button"). The price shown is the server's; the server checks it again and refuses if
 * it changed. Tapping Buy shows the four steps at once; the answer moves them on, and an order still being secured
 * continues on its own order page (no refresh needed). Nothing is drawn when there is nothing to sell and no orders.
 */
export function StoreSection({ products, orders, availableCents, walletEnabled }: { products: StoreProduct[]; orders: MemberOrder[]; availableCents: number; walletEnabled: boolean }) {
  const router = useRouter();
  const [cat, setCat] = useState("all");
  const [picked, setPicked] = useState<StoreProduct | null>(null);
  const [stage, setStage] = useState<OrderStage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const key = useRef<string | null>(null);
  const timers = useRef<number[]>([]);

  const shown = useMemo(() => (cat === "all" ? products : products.filter((p) => p.category === cat)), [products, cat]);
  const cats = CATEGORIES.filter((c) => c.id === "all" || products.some((p) => p.category === c.id));

  const open = (p: StoreProduct) => {
    setPicked(p);
    setError(null);
    setStage(null);
    key.current = newIdempotencyKey(); // one key per purchase: a double tap or retry finds the same order
  };
  const close = () => {
    if (stage && stage !== "returned") return; // never hide a purchase in flight
    setPicked(null);
  };

  const buy = async () => {
    if (!picked || !key.current || stage) return;
    setError(null);
    setStage("confirming_payment");
    // the steps move on while the server works; the server's answer is what settles them
    timers.current = [window.setTimeout(() => setStage((s) => (s === "confirming_payment" ? "processing" : s)), 900), window.setTimeout(() => setStage((s) => (s === "processing" ? "securing_code" : s)), 2400)];
    const r = await storeApi.buy({ productId: picked.id, expectedCents: picked.priceCents, country: picked.redemptionCountry, idempotencyKey: key.current });
    timers.current.forEach((t) => window.clearTimeout(t));
    if (!r.ok) {
      setStage(null);
      setError(r.error);
      if (r.body?.reason === "price_changed") router.refresh();
      return;
    }
    const o = r.data.order;
    setStage(o.stage);
    if (o.stage === "returned") {
      setError(o.failureReason ? `${o.failureReason} Your coins are back in your wallet.` : "This order couldn't be completed. Your coins are back in your wallet.");
      key.current = newIdempotencyKey();
      return;
    }
    // delivered, or still being secured: the order page shows the code (or keeps checking) without a refresh
    router.push(`/wallet/store/orders/${o.id}?new=1`);
  };

  const short = picked ? picked.priceCents > availableCents : false;

  if (!walletEnabled) return null;

  return (
    <section id="digital-codes" aria-label="Digital codes">
      <SectionTitle>Gift cards &amp; subscriptions</SectionTitle>
      {products.length === 0 ? (
        <div className="mx-4 flex items-center gap-3 rounded-[22px] border border-white bg-white px-4 py-4 shadow-frenz-card dark:border-frenz-line dark:bg-frenz-fill/70">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-frenz-violet/10 text-frenz-violet">
            <Gift size={22} aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="block text-[14px] font-semibold text-frenz-ink">No codes listed right now</span>
            <span className="block text-[12.5px] text-frenz-muted">Gift cards and subscriptions are paid from this wallet and delivered here at once.</span>
          </span>
        </div>
      ) : null}
      {products.length ? (
        <>
          {cats.length > 2 ? (
            <div className="mb-1 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]" role="tablist" aria-label="Categories">
              {cats.map((c) => (
                <button key={c.id} type="button" role="tab" aria-selected={cat === c.id} onClick={() => setCat(c.id)} className={cn("flex h-9 shrink-0 touch-manipulation items-center gap-1.5 rounded-full px-3.5 text-sm font-semibold transition active:scale-95", cat === c.id ? "bg-frenz-ink text-white dark:bg-white dark:text-frenz-ink" : "bg-frenz-fill text-frenz-ink")}>
                  <c.Icon size={15} aria-hidden />
                  {c.label}
                </button>
              ))}
            </div>
          ) : null}
          <ul className="mx-4 mt-2 grid grid-cols-2 gap-3">
            {shown.map((p) => {
              const face = faceValue(p.faceValueMinor, p.faceCurrency);
              return (
                <li key={p.id}>
                  <button type="button" onClick={() => open(p)} className="flex h-full w-full touch-manipulation flex-col items-start gap-2 rounded-[22px] border border-white bg-white p-3.5 text-left shadow-frenz-card outline-none transition active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-frenz-blue dark:border-frenz-line dark:bg-frenz-fill/70">
                    {p.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- admin-set brand art, small and lazy
                      <img src={p.imageUrl} alt="" loading="lazy" decoding="async" width={44} height={44} className="h-11 w-11 rounded-xl object-cover" />
                    ) : (
                      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-frenz-violet/10 text-frenz-violet">
                        <ProductIcon category={p.category} className="h-[22px] w-[22px]" />
                      </span>
                    )}
                    <span className="line-clamp-2 text-[14px] font-semibold leading-snug text-frenz-ink">{p.name}</span>
                    {face ? <span className="text-xs text-frenz-muted">{face} value</span> : null}
                    <span className="mt-auto flex w-full items-center justify-between">
                      <span className="text-[15px] font-bold text-frenz-ink">{usd(p.priceCents)}</span>
                      {p.redemptionCountry ? (
                        <span className="flex items-center gap-1 text-[11px] font-semibold text-frenz-muted">
                          <Globe size={12} aria-hidden />
                          {p.redemptionCountry}
                        </span>
                      ) : null}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}

      {orders.length ? (
        <>
          <SectionTitle>Your codes</SectionTitle>
          <ul className="mx-4 divide-y divide-frenz-line overflow-hidden rounded-[22px] border border-white bg-white shadow-frenz-card dark:border-frenz-line dark:bg-frenz-fill/70">
            {orders.map((o) => (
              <li key={o.id}>
                <Link href={`/wallet/store/orders/${o.id}`} prefetch={false} className="flex min-h-14 touch-manipulation items-center gap-3 px-4 py-3 outline-none active:bg-frenz-fill focus-visible:bg-frenz-fill">
                  <ReceiptText size={18} className="shrink-0 text-frenz-muted" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-frenz-ink">{o.productName}</span>
                    <span className="block text-xs text-frenz-muted">
                      {new Date(o.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} · {o.stage === "delivered" ? "Delivered" : o.stage === "returned" ? "Coins returned" : o.stage === "needs_attention" ? "Being checked" : "Securing your code"}
                    </span>
                  </span>
                  <span className="text-sm font-bold text-frenz-ink">{usd(o.priceCents)}</span>
                  <ChevronRight size={16} className="text-frenz-muted" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <GlassSheetShell open={!!picked} onClose={close} title={picked?.name ?? ""}>
        {picked ? (
          <div className="space-y-4 px-4 pb-6">
            {stage && stage !== "returned" ? (
              <div className="rounded-2xl bg-frenz-fill p-4">
                <OrderProgress stage={stage} />
              </div>
            ) : (
              <>
                <dl className="divide-y divide-frenz-line rounded-2xl bg-frenz-fill text-sm">
                  {[
                    ["Price", usd(picked.priceCents)],
                    ...(faceValue(picked.faceValueMinor, picked.faceCurrency) ? [["Value", faceValue(picked.faceValueMinor, picked.faceCurrency)!]] : []),
                    ...(picked.redemptionCountry ? [["Redeem in", countryName(picked.redemptionCountry)]] : []),
                    ["Pay with", "Frenz Coin wallet"],
                  ].map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between px-4 py-3">
                      <dt className="text-frenz-muted">{k}</dt>
                      <dd className="font-semibold text-frenz-ink">{v}</dd>
                    </div>
                  ))}
                </dl>
                <p className="flex items-start gap-2 text-[13px] text-frenz-muted">
                  <Globe size={15} className="mt-0.5 shrink-0" aria-hidden />
                  {picked.redemptionCountry ? `This code works only in ${countryName(picked.redemptionCountry)}. ` : ""}Codes can&apos;t be exchanged once delivered.
                </p>
                {error ? (
                  <p role="alert" className="rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700 dark:bg-red-500/10 dark:text-red-300">
                    {error}
                  </p>
                ) : null}
                {short ? (
                  <Link href="/wallet/deposit" className="flex h-12 w-full touch-manipulation items-center justify-center rounded-full bg-frenz-ink text-[15px] font-bold text-white active:scale-[0.98] dark:bg-white dark:text-frenz-ink">
                    Add funds to buy this
                  </Link>
                ) : (
                  <button type="button" onClick={buy} disabled={!walletEnabled} className="flex h-12 w-full touch-manipulation items-center justify-center gap-2 rounded-full bg-frenz-ink text-[15px] font-bold text-white outline-none transition active:scale-[0.98] disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-frenz-blue dark:bg-white dark:text-frenz-ink">
                    <ShieldCheck size={18} aria-hidden />
                    Buy for {usd(picked.priceCents)}
                  </button>
                )}
              </>
            )}
          </div>
        ) : null}
      </GlassSheetShell>
    </section>
  );
}
