import "server-only";

import { verifyBachsByReference } from "@/lib/bachs/client";
import { verifyFlutterwaveByReference } from "@/lib/flutterwave/client";
import { verifyKorapayByReference } from "@/lib/korapay/client";
import type { VerifiedCharge } from "@/lib/payments/charge";
import { hostedReference, type HostedRail } from "@/lib/payments/references";

/**
 * Ask the rail that minted this reference what happened to it (2026-12-11, Korapay beside Flutterwave). The rail comes
 * from the reference's own prefix — never from a row, a body or a browser — so a Korapay reference is only ever checked
 * with Korapay. Throws for a reference that is neither (callers check `hostedReference` first).
 */
export async function verifyHostedByReference(reference: string): Promise<VerifiedCharge> {
  const ref = hostedReference(reference);
  if (!ref) throw new Error("not a hosted-checkout reference");
  return ref.rail === "bachs" ? verifyBachsByReference(reference) : ref.rail === "korapay" ? verifyKorapayByReference(reference) : verifyFlutterwaveByReference(reference);
}

/** The rail of one of our hosted references (null: Paystack, crypto, a forgery). */
export function hostedRailOf(reference: string): HostedRail | null {
  return hostedReference(reference)?.rail ?? null;
}
