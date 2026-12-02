import { formatMoney, type Currency, type FromOffer } from "@/lib/ads-platform/offer";
import { cn } from "@/lib/utils";

/**
 * "from $X" with the slash (owner, 2026-12-01): while a promotion is live the list price is crossed out, the discounted price
 * leads, and the % off sits beside it; with none, the plain "from $X" as before. Used by every place that lists what a slot costs
 * — the campaign wizard's format step first of all (the most important page), and the public /advertise lists.
 */
export function FromPrice({ offer, currency, className }: { offer: FromOffer | null; currency: Currency; className?: string }) {
  if (!offer) return null;
  if (offer.percent <= 0) {
    return <span className={cn("whitespace-nowrap text-[12px] font-semibold text-muted-foreground", className)}>from {formatMoney(offer.list, currency)}</span>;
  }
  return (
    <span className={cn("inline-flex flex-col items-end gap-0.5 whitespace-nowrap text-[12px] font-semibold text-muted-foreground", className)}>
      <span>
        from{" "}
        <s className="font-medium opacity-70" aria-label={`was ${formatMoney(offer.list, currency)}`}>
          {formatMoney(offer.list, currency)}
        </s>
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className="text-[14px] font-bold text-foreground">{formatMoney(offer.price, currency)}</span>
        <span className="rounded-full bg-emerald-600 px-1.5 py-0.5 text-[10px] font-extrabold leading-none text-white">-{offer.percent}%</span>
      </span>
    </span>
  );
}
