"use client";

import { useEffect, useState } from "react";

import { rememberDeviceZone } from "@/lib/geo/remember-device-zone";
import type { ProTrialOffer } from "@/lib/trial/pro-trial";

/*
  The member's Pro free trial offer, for the Pro CARDS (the result banner, "Everything Pro gives you"). Tiny on purpose:
  these cards render on cold-entry pages, so they must not pull in the payment picker (the /home budget caught +3 kB,
  2026-12-01). One shared request per page, whatever the number of cards, and only for a signed-in free member.
*/
let shared: Promise<ProTrialOffer | null> | null = null;

function fetchOffer(): Promise<ProTrialOffer | null> {
  rememberDeviceZone();
  shared ??= fetch("/api/payments/options", { cache: "no-store" })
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
    void fetchOffer().then((o) => {
      if (live) setOffer(o);
    });
    return () => {
      live = false;
    };
  }, [enabled]);
  return enabled ? offer : null;
}
