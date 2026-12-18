import type { DeliveredCode } from "@/lib/store/code-vault";
import type { SupplierId } from "@/lib/store/config";

/**
 * One supplier, as the fulfilment engine sees it. Every adapter is built ONLY from the supplier's published API
 * documentation (read 2026-12-14) — nothing here is a guessed endpoint.
 *
 * The order's own reference (frzord_<32 hex>, 39 chars) is the supplier's idempotency key / external id for its
 * whole life: a retry, a timeout recovery or a status check all name the SAME reference, so no path can buy twice.
 */
export interface SupplierOrderRef {
  /** our reference — the idempotency key */
  reference: string;
  supplierProductId: string;
  /** what the supplier already told us, when it did */
  supplierOrderId: string | null;
  supplierItemId: string | null;
  /**
   * 0358: who receives a top-up — DT One's credit_party_identifier (a mobile number in E.164 or an account number).
   * Absent for a code order. A top-up has no code: it is delivered when the supplier says COMPLETED.
   */
  creditParty?: { mobile_number: string } | { account_number: string } | null;
}

export type SupplierOutcome =
  /** the code is in hand — or, for a top-up (0358), the supplier says COMPLETED and there is no code */
  | { kind: "delivered"; code: DeliveredCode | null; supplierOrderId: string | null; supplierItemId: string | null; status: string; cost: { minor: number; currency: string } | null }
  /** accepted, not delivered yet: check again later */
  | { kind: "pending"; supplierOrderId: string | null; supplierItemId: string | null; status: string; cost: { minor: number; currency: string } | null }
  /** the supplier says, for certain, that nothing was or will be delivered */
  | { kind: "failed"; reason: string; insufficientBalance: boolean; supplierOrderId: string | null; status: string | null }
  /** we cannot tell (timeout, 5xx, an unreadable answer): ask again by the same reference, never re-buy */
  | { kind: "uncertain"; reason: string };

export interface CatalogItem {
  supplierProductId: string;
  name: string;
  brand: string | null;
  faceValueMinor: number | null;
  faceCurrency: string | null;
  redemptionCountry: string | null;
  instructions: string | null;
  wholesaleMinor: number | null;
  wholesaleCurrency: string | null;
}

export interface SupplierAdapter {
  id: SupplierId;
  /** buy one unit — the reference is the idempotency key */
  submit(order: SupplierOrderRef): Promise<SupplierOutcome>;
  /** what happened to an order already submitted (or possibly submitted) under this reference */
  check(order: SupplierOrderRef): Promise<SupplierOutcome>;
  /** the prepaid balance as the supplier reports it */
  balance(): Promise<{ minor: number; currency: string }>;
  /** the supplier's catalogue (gift cards only) */
  catalog(): Promise<CatalogItem[]>;
}

export class SupplierHttpError extends Error {
  constructor(
    message: string,
    readonly httpStatus: number,
    readonly code: string | null = null,
  ) {
    super(message);
    this.name = "SupplierHttpError";
  }
}

/** A refusal that created nothing at the supplier: a 4xx other than timeout / conflict / rate limit. */
export const httpFailureIsDefinite = (status: number) => status >= 400 && status < 500 && ![408, 409, 425, 429].includes(status);
