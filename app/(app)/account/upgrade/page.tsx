import type { Metadata } from "next";

import { UpgradeStart } from "@/features/monetization/upgrade-start";

export const metadata: Metadata = { title: "Upgrade to Pro", robots: { index: false, follow: false } };

/**
 * /account/upgrade — straight to Pro checkout (owner, 2026-12-01: the ad's "Skip forever with Pro" opens checkout directly; a
 * guest signs up first and lands here, then checkout opens by itself). Under /account, so a visitor who is not signed in is
 * sent to sign in first with this page as the way back (lib/auth/app-only-paths.ts).
 */
export default function UpgradePage() {
  return <UpgradeStart plan="pro" />;
}
