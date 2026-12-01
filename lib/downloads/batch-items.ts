/**
 * BATCH LIMITS — how many items ONE download may take at once (owner 2026-12-01: "when I asked for a batch limit I meant
 * the 20 at once in a single download. I want to be able to set the limit for it for free and pro and business").
 *
 * A link with many photos / videos (a Story, a carousel, a slideshow) is downloaded as one batch; this is the most
 * items that batch may carry, per plan. Not Multi-Link (several LINKS at once — Admin → Multi-Link limits).
 *
 * Pure and client-safe. Until the admin saves: Free 20 (what the download card always allowed), Pro and Business
 * unlimited (null) — so nothing changes on deploy.
 */
import type { BillingPlan } from "@/lib/monetization/types";

export interface BatchItemCaps {
  free: number;
  /** null = unlimited */
  pro: number | null;
  business: number | null;
}

export const DEFAULT_BATCH_ITEM_CAPS: BatchItemCaps = { free: 20, pro: null, business: null };

/** A free batch is paid for by a reward ad, whose session carries at most 50 items (reward-sessions MAX_ITEMS.batch). */
export const FREE_BATCH_ITEMS_MAX = 50;
/** The most any plan's number may be (a typo cannot set 100,000). */
export const PAID_BATCH_ITEMS_MAX = 1000;

/** The cap for a plan; null = unlimited. */
export function batchItemCapFor(plan: BillingPlan, caps: BatchItemCaps = DEFAULT_BATCH_ITEM_CAPS): number | null {
  return plan === "business" ? caps.business : plan === "pro" ? caps.pro : caps.free;
}

export type BatchItemCheck = { ok: true; value: BatchItemCaps } | { ok: false; errors: string[] };

const whole = (v: unknown, min: number, max: number) => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;

/** Strict: whole numbers only, nothing rounded or clamped. */
export function validateBatchItemCaps(input: unknown): BatchItemCheck {
  const o = (input ?? {}) as Record<string, unknown>;
  const errors: string[] = [];
  if (!whole(o.free, 1, FREE_BATCH_ITEMS_MAX)) errors.push(`Free must be a whole number from 1 to ${FREE_BATCH_ITEMS_MAX}.`);
  for (const p of ["pro", "business"] as const) {
    const v = o[p];
    if (v !== null && v !== undefined && !whole(v, 1, PAID_BATCH_ITEMS_MAX)) errors.push(`${p === "pro" ? "Pro" : "Business"} must be empty (unlimited) or a whole number from 1 to ${PAID_BATCH_ITEMS_MAX}.`);
  }
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { free: o.free as number, pro: (o.pro as number | null | undefined) ?? null, business: (o.business as number | null | undefined) ?? null } };
}

/** A stored value read safely: anything invalid falls back to the defaults. */
export function readBatchItemCaps(stored: unknown): BatchItemCaps {
  if (!stored || typeof stored !== "object") return DEFAULT_BATCH_ITEM_CAPS;
  const v = validateBatchItemCaps({ ...DEFAULT_BATCH_ITEM_CAPS, ...(stored as Record<string, unknown>) });
  return v.ok ? v.value : DEFAULT_BATCH_ITEM_CAPS;
}
