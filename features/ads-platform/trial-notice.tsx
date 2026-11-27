"use client";

import { Gift, MailCheck } from "lucide-react";
import { useEffect, useState } from "react";

import { priceFor, type AdCatalog } from "@/lib/ads-platform/offer";
import { trialLine } from "@/lib/ads-platform/public-offer";

import { Notice } from "./advertise-ui";

type Trial = { eligible: boolean; creditCents: number; reason: string | null };
let pending: Promise<Trial | null> | null = null;

function loadTrial(): Promise<Trial | null> {
  pending ??= fetch("/api/ads/trial", { cache: "no-store" })
    .then((r) => (r.ok ? (r.json() as Promise<Trial>) : null))
    .catch(() => null);
  return pending;
}

/** The member's trial (one request per page, shared with the notice). Null until known, or for a guest. */
export function useTrial(enabled: boolean): Trial | null {
  const [t, setT] = useState<Trial | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void loadTrial().then((v) => alive && setT(v));
    return () => {
      alive = false;
    };
  }, [enabled]);
  return t;
}

/**
 * What the unused free trial takes off THIS total before checkout (owner, 2026-11-27: "make the ad estimated and
 * checkout of users who haven't used their free trial show minus their free trial balance and not the full payment
 * amount"). The server's own rule (`ad_trial_apply`, advertiser-server.ts): the credit, never more than the total, and
 * never on a guaranteed-views campaign. The server still decides — the locked quote's figure replaces this.
 */
export function trialOff(trial: Trial | null, total: number, viewsBased: boolean): number {
  if (!trial?.eligible || viewsBased || !(trial.creditCents > 0) || !(total > 0)) return 0;
  return Math.min(trial.creditCents, total);
}

/** The 2-day price of what they picked (every chosen slot together), or the cheapest 2 days on sale when nothing is picked. */
export function twoDayPrice(cat: AdCatalog, placementCodes: readonly string[]): number | null {
  const two = cat.durations.find((d) => d.days === 2);
  if (!two) return null;
  if (placementCodes.length) {
    const each = placementCodes.map((p) => priceFor(cat, p, two.id));
    return each.every((x): x is number => x !== null) ? each.reduce((a, b) => a + b, 0) : null;
  }
  const all = cat.placements.map((p) => priceFor(cat, p.code, two.id)).filter((x): x is number => x !== null);
  return all.length ? Math.min(...all) : null;
}

/**
 * "Your first 2 days are free." (owner, 2026-11-06), said only to a signed-in member the database says may have the credit,
 * and only as far as the credit really goes (`trialLine`). A guaranteed-views campaign never uses it, so it says so.
 */
export function TrialNotice({ cat, placementCodes, viewsBased }: { cat: AdCatalog; placementCodes: readonly string[]; viewsBased: boolean }) {
  const [t, setT] = useState<Trial | null>(null);
  useEffect(() => {
    let alive = true;
    void loadTrial().then((v) => alive && setT(v));
    return () => {
      alive = false;
    };
  }, []);
  if (!t) return null;
  if (!t.eligible) {
    return t.reason === "email_unverified" && t.creditCents > 0 ? (
      <div className="mt-4">
        <Notice icon={MailCheck} tone="amber">Verify your email address to get the free credit for your first campaign.</Notice>
      </div>
    ) : null;
  }
  const line = trialLine(t.creditCents, twoDayPrice(cat, placementCodes));
  if (!line) return null;
  return (
    <div className="mt-4">
      <Notice icon={Gift} tone="emerald">
        <strong className="font-semibold">{line}</strong>{" "}
        {viewsBased
          ? "The free credit is for campaigns bought by days, not guaranteed views."
          : "It comes off your total at checkout. A campaign using it is checked by our team before it goes live."}
      </Notice>
    </div>
  );
}
