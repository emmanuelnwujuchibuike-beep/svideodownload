"use client";

import { useEffect, useState } from "react";

import { useEntitlements } from "@/features/auth/use-entitlements";
import { batchItemCapFor, DEFAULT_BATCH_ITEM_CAPS, readBatchItemCaps, type BatchItemCaps } from "@/lib/downloads/batch-items";
import type { BillingPlan } from "@/lib/monetization/types";

/*
  This member's BATCH LIMIT — the most items one download may take at once (owner 2026-12-01: Admin → Batch limits, a
  number each for Free, Pro and Business; empty = unlimited). Read once per page (edge-cached for everyone) and only when
  a link actually has more than one item. While the plan is still unknown the answer is "unlimited" — the card's
  long-standing optimism (it reconciles the moment the plan lands), so a paying member is never shown a cap by mistake.
*/
let cached: BatchItemCaps | null = null;
let loading: Promise<BatchItemCaps> | null = null;

function loadCaps(): Promise<BatchItemCaps> {
  loading ??= fetch("/api/downloads/batch-items")
    .then((r) => (r.ok ? r.json() : null))
    .then((v) => (cached = readBatchItemCaps(v)))
    .catch(() => {
      loading = null;
      return DEFAULT_BATCH_ITEM_CAPS;
    });
  return loading;
}

export function useBatchItemCap(enabled: boolean): { cap: number | null; plan: BillingPlan; known: boolean } {
  const { plan, ready } = useEntitlements();
  const [caps, setCaps] = useState<BatchItemCaps | null>(cached);
  useEffect(() => {
    if (!enabled || caps) return;
    let live = true;
    void loadCaps().then((c) => {
      if (live) setCaps(c);
    });
    return () => {
      live = false;
    };
  }, [enabled, caps]);
  if (!ready) return { cap: null, plan, known: false };
  return { cap: batchItemCapFor(plan, caps ?? DEFAULT_BATCH_ITEM_CAPS), plan, known: true };
}
