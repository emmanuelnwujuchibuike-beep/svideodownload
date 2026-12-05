"use client";

import { useEffect } from "react";

import { AD_REF_STORE, cleanRefCode } from "@/lib/ads-platform/referral-rules";

/**
 * A creator's referral code across the two domains (2026-12-04). A creator's link (lib/ads-platform/referrals.ts,
 * frenzsave.com/advertise?ref=CODE) now lands on ad.frenzsave.com with the code in the address — but this host's
 * storage is not frenzsave.com's, so the code is carried, not shared:
 *
 *   · on arrival, the code is saved on THIS host (the first link followed stands, as on frenzsave.com);
 *   · a tap on any link to the self-serve steps on frenzsave.com (/advertise/…) gets `?ref=CODE` added, where
 *     /advertise/create's own ReferralCapture saves it and the wizard sends it with the campaign (attachReferral).
 *
 * One delegated click listener; no request, nothing rendered.
 */
export function RefCarry() {
  useEffect(() => {
    try {
      const fromUrl = cleanRefCode(new URLSearchParams(window.location.search).get("ref"));
      if (fromUrl && !localStorage.getItem(AD_REF_STORE)) localStorage.setItem(AD_REF_STORE, fromUrl);
    } catch {
      /* storage blocked: this visit goes unreferred */
    }
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a) return;
      let url: URL;
      try {
        url = new URL(a.href);
      } catch {
        return;
      }
      if (!/^(www\.)?frenzsave\.com$|^localhost(:\d+)?$/i.test(url.host) || !url.pathname.startsWith("/advertise/") || url.searchParams.has("ref")) return;
      let code: string | null = null;
      try {
        code = cleanRefCode(localStorage.getItem(AD_REF_STORE));
      } catch {
        return;
      }
      if (!code) return;
      url.searchParams.set("ref", code);
      a.href = url.toString();
    };
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, []);
  return null;
}
