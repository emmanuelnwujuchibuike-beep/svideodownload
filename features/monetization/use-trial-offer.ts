"use client";

import { useEffect, useState } from "react";

import { hasAuthCookie } from "@/lib/auth/has-auth-cookie";
import { rememberDeviceZone } from "@/lib/geo/remember-device-zone";
import type { ProTrialOffer } from "@/lib/trial/pro-trial";

/*
  The Pro free trial offer for the Pro cards and buttons — for EVERYONE in a trial country, signed in or not (owner
  2026-12-01: "anonymous should see the claim free trial everywhere"). A member gets their own offer (the one
  /api/payments/options computes, with the personal checks); a guest gets the country's offer from the light
  /api/trial/offer (browser-cached 10 min) and signs up when they tap it.

  Tiny on purpose: these cards render on cold-entry pages, so this never pulls in the payment picker (the /home budget
  caught +3 kB, 2026-12-01). One shared request per page, after hydration and never before the first paint settles.
*/
let shared: Promise<ProTrialOffer | null> | null = null;

function fetchOffer(): Promise<ProTrialOffer | null> {
  rememberDeviceZone();
  const url = hasAuthCookie() ? "/api/payments/options" : "/api/trial/offer";
  shared ??= fetch(url, { cache: url === "/api/trial/offer" ? "default" : "no-store" })
    .then((r) => (r.ok ? (r.json() as Promise<{ proTrial?: ProTrialOffer | null }>) : null))
    .then((o) => o?.proTrial ?? null)
    .catch(() => {
      shared = null;
      return null;
    });
  return shared;
}

export function useTrialOffer(enabled: boolean): ProTrialOffer | null {
  const [offer, setOffer] = useState<ProTrialOffer | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    // after the page has painted: the trial never competes with the first frame
    const t = window.setTimeout(() => {
      void fetchOffer().then((o) => {
        if (live) setOffer(o);
      });
    }, 800);
    return () => {
      live = false;
      window.clearTimeout(t);
    };
  }, [enabled]);
  return enabled ? offer : null;
}
