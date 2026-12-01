"use client";

import { useEffect, useState } from "react";

import { cleanSale, DEFAULT_SALE, percentOff, saleEndsAt, type SeasonSale } from "@/lib/monetization/sale";

/**
 * The Pro offer, as the daily-limit sheet and the earn-credits card both show it (owner, 2026-11-27): the price members
 * pay, the admin's original crossed out beside it, the season sale's label and % off, and the "ending soon" countdown —
 * this device's window, started again each time it ends. One hook, so the two places can never show different numbers
 * or different clocks. The prices are read once (GET /api/pricing, cached at the edge).
 */
export interface ProOffer {
  price: string;
  period: string;
  originalPrice: string;
  /** null = no real saving to show */
  off: number | null;
  sale: SeasonSale;
  /** the sale is on AND there is a real saving */
  showSale: boolean;
  /** ms left on the countdown; null when no countdown runs */
  leftMs: number | null;
}

const ENDS_KEY = "frenz:sale-ends:v1";

function storedEndsAt(): number | null {
  try {
    const v = Number(localStorage.getItem(ENDS_KEY));
    return Number.isFinite(v) && v > 0 ? v : null;
  } catch {
    return null;
  }
}

function store(at: number): void {
  try {
    localStorage.setItem(ENDS_KEY, String(at));
  } catch {
    /* the countdown still runs for this view */
  }
}

type BaseOffer = Omit<ProOffer, "leftMs">;
/*
  One read of /api/pricing per page, shared by every card and the limit sheet — and WARMABLE: a member at their limit
  has it fetched seconds after landing (features/downloads/limit-state.ts), so the limit sheet opens with its price
  already there instead of waiting on a request (owner 2026-12-01: "the download limit card is heavy and takes time").
*/
let offerCache: BaseOffer | null = null;
let offerLoad: Promise<BaseOffer | null> | null = null;

export function warmProOffer(): Promise<BaseOffer | null> {
  offerLoad ??= fetch("/api/pricing")
    .then((r) => (r.ok ? r.json() : null))
    .then((j: { pro?: { price: string; period: string; originalPrice?: string }; sale?: unknown } | null) => {
      if (!j?.pro) return null;
      const sale = cleanSale(j.sale ?? DEFAULT_SALE);
      const tier = { price: j.pro.price, originalPrice: j.pro.originalPrice ?? "" };
      const off = percentOff(tier);
      offerCache = { price: j.pro.price, period: j.pro.period, originalPrice: tier.originalPrice, off, sale, showSale: sale.enabled && off !== null };
      return offerCache;
    })
    .catch(() => {
      offerLoad = null;
      return null;
    });
  return offerLoad;
}

export function useProOffer(enabled = true): ProOffer | null {
  const [base, setBase] = useState<BaseOffer | null>(() => (enabled ? offerCache : null));
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    void warmProOffer().then((o) => {
      if (alive && o) setBase(o);
    });
    return () => {
      alive = false;
    };
  }, [enabled]);

  // the countdown: this device's window, started fresh when the last one has run out
  const showSale = !!base?.showSale;
  const hours = base?.sale.hours ?? DEFAULT_SALE.hours;
  useEffect(() => {
    if (!showSale) return;
    const at = saleEndsAt(storedEndsAt(), hours);
    store(at);
    setEndsAt(at);
  }, [showSale, hours]);
  useEffect(() => {
    if (!endsAt) return;
    const t = window.setInterval(() => {
      const n = Date.now();
      setNow(n);
      // finished → it starts again (owner, 2026-11-27: "the countdown should reset every time it finishes")
      if (n >= endsAt) {
        const next = saleEndsAt(null, hours, n);
        store(next);
        setEndsAt(next);
      }
    }, 1000);
    return () => window.clearInterval(t);
  }, [endsAt, hours]);

  if (!base) return null;
  return { ...base, leftMs: endsAt ? Math.max(0, endsAt - now) : null };
}
