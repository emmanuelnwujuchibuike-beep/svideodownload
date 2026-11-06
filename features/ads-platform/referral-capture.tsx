"use client";

import { useEffect } from "react";

import { AD_REF_STORE, cleanRefCode } from "@/lib/ads-platform/referral-rules";

/**
 * Remembers a creator's referral code from /advertise?ref=CODE until this browser submits a campaign. The page itself is
 * static and reads no query. Renders nothing, makes no request, and the first link followed stands.
 */
export function ReferralCapture() {
  useEffect(() => {
    const code = cleanRefCode(new URLSearchParams(window.location.search).get("ref"));
    if (!code) return;
    try {
      if (!localStorage.getItem(AD_REF_STORE)) localStorage.setItem(AD_REF_STORE, code);
    } catch {
      /* storage blocked: this visit goes unreferred */
    }
  }, []);
  return null;
}

export function storedRefCode(): string | null {
  try {
    return cleanRefCode(localStorage.getItem(AD_REF_STORE));
  } catch {
    return null;
  }
}
