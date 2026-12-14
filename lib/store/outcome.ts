import type { SupplierOutcome } from "@/lib/store/suppliers/types";

/**
 * What the engine does with one supplier answer — pure, so every branch of the failure table is tested
 * (lib/store/store.test.ts). The owner's table (spec Phase 8):
 *
 *   delivered               → store the code, settle the reservation, tell the member
 *   failed (definite)       → release the reservation (a compensating refund), tell the member
 *   failed + no balance     → the same, AND pause the supplier and alert the admins
 *   pending                 → keep the reservation, check again with backoff
 *   uncertain (timeout …)   → keep the reservation, ask again by the SAME reference — never buy again
 *   unresolved for too long → review: an admin decides (the reservation still holds)
 */
export type EngineAction =
  | { act: "settle" }
  | { act: "release"; reason: string; pauseSupplier: boolean }
  | { act: "wait"; status: "processing" | "uncertain"; nextCheckInMs: number; reason: string | null }
  | { act: "review"; reason: string };

/** Seconds between checks: quick at first (the member is watching), then backing off. */
const BACKOFF_MS = [5_000, 10_000, 20_000, 30_000, 60_000, 120_000, 300_000, 600_000];
export const backoffMs = (attempts: number) => BACKOFF_MS[Math.min(Math.max(0, attempts), BACKOFF_MS.length - 1)]!;

export function decide(outcome: SupplierOutcome, ctx: { attempts: number; ageMs: number; reviewAfterMs: number }): EngineAction {
  switch (outcome.kind) {
    case "delivered":
      return { act: "settle" };
    case "failed":
      return { act: "release", reason: outcome.insufficientBalance ? "The supplier balance was too low." : "The supplier could not deliver this code.", pauseSupplier: outcome.insufficientBalance };
    case "pending":
      if (ctx.ageMs > ctx.reviewAfterMs) return { act: "review", reason: `still ${outcome.status} at the supplier` };
      return { act: "wait", status: "processing", nextCheckInMs: backoffMs(ctx.attempts), reason: null };
    case "uncertain":
      if (ctx.ageMs > ctx.reviewAfterMs) return { act: "review", reason: outcome.reason };
      return { act: "wait", status: "uncertain", nextCheckInMs: backoffMs(ctx.attempts), reason: outcome.reason };
  }
}

/** The member-facing step for an order status (the four stages the spec names). */
export type OrderStage = "confirming_payment" | "processing" | "securing_code" | "delivered" | "returned" | "needs_attention";
export function stageOf(status: string): OrderStage {
  switch (status) {
    case "reserved":
      return "confirming_payment";
    case "submitted":
      return "processing";
    case "processing":
    case "uncertain":
      return "securing_code";
    case "delivered":
      return "delivered";
    case "failed":
    case "refunded":
      return "returned";
    default:
      return "needs_attention";
  }
}
