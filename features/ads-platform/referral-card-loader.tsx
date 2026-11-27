"use client";

import { useEffect, useState } from "react";

import { useUser } from "@/features/auth/use-user";
import type { ReferralSummary } from "@/lib/ads-platform/referral-rules";

import { ReferralCard } from "./referral-card";

/**
 * The "Earn from businesses you refer" card on the ads page (owner, 2026-11-27: it "shouldn't be in the creator lounge
 * page, it should be in the ad page"). The page is static, so the member's own figures are asked for once, on open, and
 * only when someone is signed in. Nothing while the programme is off.
 */
export function ReferralCardLoader() {
  const { user } = useUser();
  const [r, setR] = useState<ReferralSummary | null>(null);
  useEffect(() => {
    if (!user) return;
    let alive = true;
    fetch("/api/ads/referral", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<{ referral: ReferralSummary | null }>) : null))
      .then((j) => alive && setR(j?.referral ?? null))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [user]);
  return r ? <ReferralCard r={r} /> : null;
}
