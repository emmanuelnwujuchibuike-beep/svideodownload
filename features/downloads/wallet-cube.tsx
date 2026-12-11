import Link from "next/link";

import { CUBE_CELL, CUBE_ICON, CubeFace } from "@/features/downloads/hero-tiles";

/**
 * The Wallet cube — the first cube of the Download page's hero row (owner, 2026-12-11: "replace studio button and slot
 * with the wallet button, and take the studio button upwards where the wallet was"). Studio's door moved to the top bar
 * (app-topbar.tsx); its sheet still renders in the page. Server-rendered, so the row is whole in the first paint (no cube
 * popping in) and it adds no client code. Prefetches /wallet like the top-bar wallet button did ("open fast", 2026-10-28).
 */
export function WalletCube() {
  return (
    <Link href="/wallet" prefetch aria-label="Frenz Coin wallet" data-track="wallet_cube_opened" className={CUBE_CELL}>
      <CubeFace
        label="Wallet"
        icon={
          <svg aria-hidden width={CUBE_ICON.size} height={CUBE_ICON.size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={CUBE_ICON.strokeWidth} strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H17a1 1 0 0 1 1 1v2" />
            <rect x="3.5" y="8" width="17" height="11.5" rx="2.6" />
            <path d="M20.5 12h-3.25a1.75 1.75 0 0 0 0 3.5h3.25" />
            <circle cx="17.4" cy="13.75" r="0.9" fill="currentColor" stroke="none" />
          </svg>
        }
      />
    </Link>
  );
}
