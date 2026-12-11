import { Gift } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * The Gift Coin as a small icon (owner, 2026-12-10: "use a small gift coin icon here instead of FGC") — a gold coin with
 * a gift on its face. Sized by `className` (default 14 px); `label` names it for screen readers.
 */
export function GiftCoinIcon({ className, label = "Gift Coins" }: { className?: string; label?: string }) {
  return (
    <span
      role="img"
      aria-label={label}
      className={cn("inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 ring-1 ring-amber-600/40", className)}
    >
      <Gift className="h-[62%] w-[62%]" strokeWidth={2.6} aria-hidden />
    </span>
  );
}
