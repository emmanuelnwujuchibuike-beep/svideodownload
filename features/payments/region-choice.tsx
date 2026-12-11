"use client";

import { Coins, Earth, Globe2 } from "lucide-react";
import { useEffect } from "react";

import { rememberDeviceZone } from "@/lib/geo/remember-device-zone";
import { haptic } from "@/lib/motion/haptics";
import type { PaymentRegion } from "@/lib/payments/region";
import { cn } from "@/lib/utils";

/**
 * "Where are you paying from?" — the region page every paid button opens first (owner 2026-12-11).
 *
 *   Africa             → Korapay: card, bank transfer, mobile money, in the member's own currency.
 *   Rest of the world  → crypto (USDT · USDC) through the Frenz Coin wallet.
 *
 * Nothing is pre-selected: the member picks by hand every time ("users should also choose manually"). The pick is only a
 * request — the server checks an Africa pick against the DEVICE's own location (lib/payments/region.ts), so a VPN can
 * neither open Korapay from outside Africa nor shut it for a member inside it. Mounting this writes the device's time
 * zone cookie that check reads (lib/geo/remember-device-zone.ts).
 */
export type { PaymentRegion };

const COPY: Record<PaymentRegion, { title: string; hint: string; Icon: typeof Earth }> = {
  africa: { title: "Africa", hint: "Korapay · card, bank transfer, mobile money in your currency", Icon: Earth },
  world: { title: "Rest of the world", hint: "Crypto · USDT or USDC through your wallet", Icon: Globe2 },
};

export function RegionChoice({
  value,
  onChange,
  disabled,
  africaAvailable = true,
  worldAvailable = true,
  light = false,
  className,
}: {
  value: PaymentRegion | null;
  onChange: (r: PaymentRegion) => void;
  disabled?: boolean;
  /** Korapay is configured on the server (false: the Africa card says it isn't available yet) */
  africaAvailable?: boolean;
  /** crypto deposits are switched on (false: the world card says so) */
  worldAvailable?: boolean;
  /** on a dark / coloured sheet */
  light?: boolean;
  className?: string;
}) {
  useEffect(() => {
    rememberDeviceZone();
  }, []);
  return (
    <div className={className}>
      <p className={cn("mb-2 text-[13px] font-bold", light ? "text-white" : "text-foreground")} id="region-choice-label">
        Where are you paying from?
      </p>
      <div role="radiogroup" aria-labelledby="region-choice-label" className="grid grid-cols-1 gap-2">
        {(["africa", "world"] as const).map((r) => {
          const available = r === "africa" ? africaAvailable : worldAvailable;
          const active = value === r;
          const { title, hint, Icon } = COPY[r];
          return (
            <button
              key={r}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled || !available}
              onClick={() => {
                haptic("selection");
                onChange(r);
              }}
              className={cn(
                "flex min-h-[60px] items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-55",
                light ? (active ? "border-white bg-white text-indigo-700" : "border-white/40 text-white") : active ? "border-foreground bg-foreground text-background" : "border-border/70 bg-background hover:border-foreground/25",
              )}
            >
              <span className={cn("grid size-9 shrink-0 place-items-center rounded-full", active ? (light ? "bg-indigo-600/10" : "bg-background/15") : light ? "bg-white/15" : "bg-muted")} aria-hidden>
                <Icon className="size-[18px]" strokeWidth={2.2} />
              </span>
              <span className="min-w-0">
                <span className="block text-[14px] font-bold">{title}</span>
                <span className={cn("block text-[11.5px] leading-snug", active ? "opacity-80" : light ? "text-white/75" : "text-muted-foreground")}>{available ? hint : r === "africa" ? "Not available yet" : "Crypto isn't switched on yet"}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The line under a world pick: what happens next. */
export function CryptoWalletHint({ className }: { className?: string }) {
  return (
    <p className={cn("flex items-start gap-1.5 text-[12px] text-muted-foreground", className)}>
      <Coins className="mt-px size-3.5 shrink-0" aria-hidden />
      Outside Africa you pay from your Frenz Coin wallet. Top it up with USDT or USDC, then pay with one tap.
    </p>
  );
}
