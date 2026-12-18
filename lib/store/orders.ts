import "server-only";

import { openCode, type DeliveredCode } from "@/lib/store/code-vault";
import { storeCodeKey } from "@/lib/store/config";
import { stageOf, type OrderStage } from "@/lib/store/outcome";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * What a MEMBER may see of the store (0351). Never wholesale prices, supplier ids or a code — a code leaves the
 * server only through revealCode, to the order's own member (or an admin), and every reveal is logged.
 */
export interface StoreProduct {
  id: string;
  name: string;
  brand: string | null;
  category: string;
  faceValueMinor: number | null;
  faceCurrency: string | null;
  /** null when the supplier names none (0352) */
  redemptionCountry: string | null;
  instructions: string | null;
  priceCents: number;
  imageUrl: string | null;
}

export async function listStoreProducts(): Promise<StoreProduct[] | null> {
  const db = createAdminClient();
  const [{ data, error }, { data: sups }] = await Promise.all([
    db.from("store_products").select("id, supplier_id, name, brand, category, face_value_minor, face_currency, redemption_country, redemption_instructions, price_cents, image_url, supplier_listed").eq("enabled", true).eq("supplier_listed", true).order("sort", { ascending: true }).order("name", { ascending: true }).limit(500),
    db.from("store_suppliers").select("id").eq("enabled", true).is("paused_reason", null),
  ]);
  if (error) return null;
  const live = new Set(((sups ?? []) as { id: string }[]).map((s) => s.id));
  return ((data ?? []) as Record<string, unknown>[])
    .filter((p) => live.has(String(p.supplier_id)) && p.price_cents != null)
    .map((p) => ({
      id: String(p.id),
      name: String(p.name),
      brand: (p.brand as string | null) ?? null,
      category: String(p.category),
      faceValueMinor: p.face_value_minor == null ? null : Number(p.face_value_minor),
      faceCurrency: (p.face_currency as string | null) ?? null,
      redemptionCountry: typeof p.redemption_country === "string" && p.redemption_country ? p.redemption_country : null,
      instructions: (p.redemption_instructions as string | null) ?? null,
      priceCents: Number(p.price_cents),
      imageUrl: (p.image_url as string | null) ?? null,
    }));
}

export interface MemberOrder {
  id: string;
  reference: string;
  productName: string;
  faceValueMinor: number | null;
  faceCurrency: string | null;
  /** null when the supplier names none (0352) */
  redemptionCountry: string | null;
  instructions: string | null;
  priceCents: number;
  status: string;
  stage: OrderStage;
  createdAt: string;
  deliveredAt: string | null;
  failureReason: string | null;
  /** 0358: "code" (a gift card — open it with reveal) or "topup" (airtime, data, a bill — nothing to open) */
  kind: "code" | "topup";
  /** a top-up's service, recipient and operator; null for a code */
  service: "airtime" | "data" | "bill" | null;
  recipient: string | null;
  operatorName: string | null;
}

const MEMBER_COLS = "id, reference, product_name, face_value_minor, face_currency, redemption_country, instructions, price_cents, status, created_at, delivered_at, failure_reason, kind, service, recipient, operator_name";

function toMember(r: Record<string, unknown>): MemberOrder {
  const status = String(r.status);
  return {
    id: String(r.id),
    reference: String(r.reference),
    productName: String(r.product_name),
    faceValueMinor: r.face_value_minor == null ? null : Number(r.face_value_minor),
    faceCurrency: (r.face_currency as string | null) ?? null,
    redemptionCountry: typeof r.redemption_country === "string" && r.redemption_country ? r.redemption_country : null,
    instructions: (r.instructions as string | null) ?? null,
    priceCents: Number(r.price_cents),
    status,
    stage: stageOf(status),
    createdAt: String(r.created_at),
    deliveredAt: (r.delivered_at as string | null) ?? null,
    failureReason: status === "failed" || status === "refunded" ? ((r.failure_reason as string | null) ?? null) : null,
    kind: r.kind === "topup" ? "topup" : "code",
    service: r.service === "airtime" || r.service === "data" || r.service === "bill" ? r.service : null,
    recipient: typeof r.recipient === "string" ? r.recipient : null,
    operatorName: typeof r.operator_name === "string" ? r.operator_name : null,
  };
}

export async function memberOrder(userId: string, orderId: string): Promise<MemberOrder | null> {
  const { data } = await createAdminClient().from("store_orders").select(MEMBER_COLS).eq("id", orderId).eq("user_id", userId).maybeSingle();
  return data ? toMember(data as Record<string, unknown>) : null;
}

export async function memberOrders(userId: string, limit = 50): Promise<MemberOrder[] | null> {
  const { data, error } = await createAdminClient().from("store_orders").select(MEMBER_COLS).eq("user_id", userId).order("created_at", { ascending: false }).limit(Math.max(1, Math.min(100, limit)));
  if (error) return null;
  return ((data ?? []) as Record<string, unknown>[]).map(toMember);
}

/**
 * Open a delivered code for the member who bought it (`userId`) or, with `admin`, for an administrator. Ownership is
 * checked here against the order row, never taken from the caller. Every reveal is logged (no code in the log).
 */
export async function revealCode(orderId: string, who: { userId: string; admin: boolean }): Promise<{ ok: true; code: DeliveredCode } | { ok: false; reason: "not_found" | "not_delivered" | "unavailable" }> {
  const db = createAdminClient();
  const { data } = await db.from("store_orders").select("id, user_id, status, kind").eq("id", orderId).maybeSingle();
  const o = data as { id: string; user_id: string; status: string; kind?: string } | null;
  // a top-up (0358) has no code to open
  if (!o || o.kind === "topup" || (!who.admin && o.user_id !== who.userId)) return { ok: false, reason: "not_found" };
  if (o.status !== "delivered" && !(who.admin && o.status === "refunded")) return { ok: false, reason: "not_delivered" };
  const key = storeCodeKey();
  if (!key) return { ok: false, reason: "unavailable" };
  const { data: c } = await db.from("store_order_codes").select("ciphertext").eq("order_id", o.id).maybeSingle();
  const sealed = (c as { ciphertext?: string } | null)?.ciphertext;
  if (!sealed) return { ok: false, reason: "unavailable" };
  try {
    const code = openCode(sealed, o.id, key);
    await db.from("store_code_access_log").insert({ order_id: o.id, actor_id: who.userId, role: who.admin ? "admin" : "member" });
    return { ok: true, code };
  } catch {
    console.error("[store] a sealed code failed to open", { order: o.id });
    return { ok: false, reason: "unavailable" };
  }
}

/** The words a member sees for a refusal from store_reserve_order / coin_wallet_block_reason. */
export function reserveMessage(reason: string): string {
  switch (reason) {
    case "insufficient":
      return "Your wallet doesn't have enough Frenz Coin for this. Add funds first.";
    case "price_changed":
      return "The price just changed. Check the new price and try again.";
    case "country_mismatch":
      return "This code only works in its own country.";
    case "unavailable":
    case "supplier_paused":
      return "This code isn't available right now.";
    case "idempotency_conflict":
      return "This order changed while it was being sent. Please try again.";
    case "invalid":
      return "This order isn't valid. Please try again.";
    default:
      return "Your wallet can't make purchases right now.";
  }
}
