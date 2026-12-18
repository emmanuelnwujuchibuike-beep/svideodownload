import "server-only";

import { marketRate } from "@/lib/ai/character-replace/fx-rate-server";
import { sealCode } from "@/lib/store/code-vault";
import { isSupplierId, ORDER_REVIEW_AFTER_MS, storeCodeKey, supplierConfigured, type SupplierId } from "@/lib/store/config";
import { minorLabel, minorToUsdCents, usdLabel } from "@/lib/store/money";
import { alertStoreAdmins, notifyOrderDelivered, notifyOrderReturned } from "@/lib/store/notify";
import { decide } from "@/lib/store/outcome";
import { supplierAdapter } from "@/lib/store/suppliers";
import type { SupplierOutcome } from "@/lib/store/suppliers/types";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE FULFILMENT ENGINE (0351, owner spec 2026-12-14 Phases 5, 6 and 8)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * advanceOrder(id) moves ONE order one step, and is safe to call from anywhere at any time — the purchase request,
 * the member's status checks, a supplier webhook, the 10-minute sweep, an admin recheck:
 *
 *   1. A LEASE (a compare-and-set on lease_until) means only one caller works an order at a time.
 *   2. reserved  → marked submitted FIRST (so a crash afterwards is known to be "maybe bought"), then the supplier is
 *                  asked to buy under the order's reference (its idempotency key / external id).
 *      submitted / processing / uncertain → the supplier is ASKED about that same reference. Never a new purchase.
 *   3. The answer goes through decide() (lib/store/outcome.ts): settle, release, wait or review.
 *
 * A code is sealed (AES-256-GCM) and written BEFORE the reservation is settled, so a delivered order always has its
 * code. Nothing here logs a code.
 */

export interface OrderRow {
  id: string;
  reference: string;
  user_id: string;
  product_id: string | null;
  supplier_id: string;
  /** 0358: 'code' (a gift card) or 'topup' (airtime, data, a bill — delivered to `recipient`, no code) */
  kind: string;
  service: string | null;
  recipient_kind: string | null;
  recipient: string | null;
  supplier_product_id: string;
  product_name: string;
  price_cents: number;
  status: string;
  supplier_order_id: string | null;
  supplier_item_id: string | null;
  attempts: number;
  next_check_at: string | null;
  lease_until: string | null;
  created_at: string;
  submitted_at: string | null;
}
export const ORDER_COLS = "id, reference, user_id, product_id, supplier_id, kind, service, recipient_kind, recipient, supplier_product_id, product_name, price_cents, status, supplier_order_id, supplier_item_id, attempts, next_check_at, lease_until, created_at, submitted_at";
export const OPEN_STATUSES = ["reserved", "submitted", "processing", "uncertain"] as const;
const LEASE_MS = 45_000;

async function event(orderId: string, kind: string, detail: Record<string, unknown>): Promise<void> {
  await createAdminClient().from("store_order_events").insert({ order_id: orderId, kind, detail });
}

async function claim(o: OrderRow): Promise<boolean> {
  const db = createAdminClient();
  const now = new Date();
  let q = db.from("store_orders").update({ lease_until: new Date(now.getTime() + LEASE_MS).toISOString(), updated_at: now.toISOString() }).eq("id", o.id).in("status", [...OPEN_STATUSES]);
  q = o.lease_until ? q.eq("lease_until", o.lease_until) : q.is("lease_until", null);
  // an expired lease is taken over by matching its old value (the caller already saw it had run out)
  const { data } = await q.select("id");
  return !!data?.length;
}

async function readOrder(id: string): Promise<OrderRow | null> {
  const { data } = await createAdminClient().from("store_orders").select(ORDER_COLS).eq("id", id).maybeSingle();
  return (data as OrderRow | null) ?? null;
}

/** The cost in US cents, from the supplier's own figure (or the catalogue's), at the market rate when not USD. */
async function costUsd(cost: { minor: number; currency: string } | null, productId: string | null): Promise<{ minor: number | null; currency: string | null; usdCents: number | null; note: string | null }> {
  let c = cost;
  if (!c && productId) {
    const { data } = await createAdminClient().from("store_products").select("wholesale_minor, wholesale_currency").eq("id", productId).maybeSingle();
    const p = data as { wholesale_minor: number | null; wholesale_currency: string | null } | null;
    if (p?.wholesale_minor != null && p.wholesale_currency) c = { minor: Number(p.wholesale_minor), currency: p.wholesale_currency };
  }
  if (!c) return { minor: null, currency: null, usdCents: null, note: "no cost reported" };
  if (c.currency === "USD") return { minor: c.minor, currency: "USD", usdCents: c.minor, note: null };
  const rate = await marketRate(c.currency).catch(() => null);
  const perUsd = rate?.rate.perUsd ?? null;
  const usd = minorToUsdCents(c.minor, c.currency, perUsd);
  return { minor: c.minor, currency: c.currency, usdCents: usd, note: perUsd ? `${c.currency} ${perUsd}/USD (${rate?.source})` : `no ${c.currency} rate — USD cost not recorded` };
}

async function pauseSupplier(supplierId: string, reason: string): Promise<void> {
  await createAdminClient().from("store_suppliers").update({ paused_reason: reason.slice(0, 120), paused_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", supplierId).is("paused_reason", null);
}

async function release(o: OrderRow, reason: string): Promise<void> {
  const { data, error } = await createAdminClient().rpc("store_release_order", { p_order: o.id, p_status: "failed", p_reason: reason, p_actor: null });
  const r = (data ?? {}) as { ok?: boolean; already?: boolean };
  if (error || !r.ok) {
    console.error("[store] release failed — the sweep retries", { order: o.id, code: error?.code ?? null });
    return;
  }
  if (!r.already) await notifyOrderReturned(o, reason);
}

/** 0358: a top-up names its recipient to the supplier and is delivered without a code. */
export const isTopup = (o: Pick<OrderRow, "kind">) => o.kind === "topup";
export function creditPartyOf(o: Pick<OrderRow, "kind" | "recipient_kind" | "recipient">): { mobile_number: string } | { account_number: string } | null {
  if (!isTopup(o) || !o.recipient) return null;
  return o.recipient_kind === "account_number" ? { account_number: o.recipient } : { mobile_number: o.recipient };
}

async function settle(o: OrderRow, out: Extract<SupplierOutcome, { kind: "delivered" }>): Promise<boolean> {
  if (!isTopup(o)) {
    if (!out.code) return false;
    if (!(await storeSealedCode(o, out.code))) return false;
  }
  return settleLedger(o, out);
}

async function storeSealedCode(o: OrderRow, code: NonNullable<Extract<SupplierOutcome, { kind: "delivered" }>["code"]>): Promise<boolean> {
  const key = storeCodeKey();
  if (!key) {
    // cannot happen for an order that was submitted (submit checks the key) — kept waiting, never logged with the code
    await createAdminClient().from("store_orders").update({ status: "uncertain", last_error: "STORE_CODE_KEY missing at delivery", next_check_at: new Date(Date.now() + 60_000).toISOString(), lease_until: null }).eq("id", o.id);
    return false;
  }
  const db = createAdminClient();
  const sealed = sealCode(code, o.id, key);
  const { error: codeErr } = await db.from("store_order_codes").upsert({ order_id: o.id, ciphertext: sealed, key_version: 1 }, { onConflict: "order_id", ignoreDuplicates: true });
  if (codeErr) {
    console.error("[store] code not stored — the order stays open", { order: o.id, code: codeErr.code });
    return false;
  }
  return true;
}

async function settleLedger(o: OrderRow, out: Extract<SupplierOutcome, { kind: "delivered" }>): Promise<boolean> {
  const db = createAdminClient();
  const cost = await costUsd(out.cost, o.product_id);
  const { data, error } = await db.rpc("store_settle_order", {
    p_order: o.id,
    p_supplier_order_id: out.supplierOrderId,
    p_supplier_item_id: out.supplierItemId,
    p_supplier_status: out.status,
    p_cost_minor: cost.minor,
    p_cost_currency: cost.currency,
    p_cost_usd_cents: cost.usdCents,
    p_fx_note: cost.note,
  });
  const r = (data ?? {}) as { ok?: boolean; already?: boolean };
  if (error || !r.ok) {
    console.error("[store] settle failed — the sweep retries", { order: o.id, code: error?.code ?? null });
    return false;
  }
  if (!r.already) await notifyOrderDelivered(o);
  return true;
}

export type AdvanceResult = { status: string; changed: boolean };

/** Move one order one step. Never throws. */
export async function advanceOrder(orderId: string, opts: { force?: boolean } = {}): Promise<AdvanceResult> {
  const o = await readOrder(orderId);
  if (!o) return { status: "missing", changed: false };
  if (!(OPEN_STATUSES as readonly string[]).includes(o.status)) return { status: o.status, changed: false };
  if (!opts.force && o.next_check_at && Date.parse(o.next_check_at) > Date.now() && o.status !== "reserved") return { status: o.status, changed: false };
  if (o.lease_until && Date.parse(o.lease_until) > Date.now()) return { status: o.status, changed: false };
  if (!(await claim(o))) return { status: o.status, changed: false };

  const db = createAdminClient();
  try {
    if (!isSupplierId(o.supplier_id)) throw new Error("unknown supplier");
    const supplier: SupplierId = o.supplier_id;
    const adapter = supplierAdapter(supplier);
    const ref = { reference: o.reference, supplierProductId: o.supplier_product_id, supplierOrderId: o.supplier_order_id, supplierItemId: o.supplier_item_id, creditParty: creditPartyOf(o) };
    let out: SupplierOutcome;

    if (o.status === "reserved") {
      // nothing has been sent yet: anything missing here is a clean refusal, the coins go straight back
      const { data: sup } = await db.from("store_suppliers").select("enabled, paused_reason, last_balance_minor, currency").eq("id", supplier).maybeSingle();
      const s = sup as { enabled: boolean; paused_reason: string | null; last_balance_minor: number | null; currency: string } | null;
      const blocked = !s?.enabled ? "This supplier is switched off." : s.paused_reason ? "This supplier is paused." : !supplierConfigured(supplier) ? "This supplier is not connected." : !isTopup(o) && !storeCodeKey() ? "The store cannot store codes right now." : null;
      if (blocked) {
        await release(o, blocked);
        return { status: "failed", changed: true };
      }
      await db.from("store_orders").update({ status: "submitted", submitted_at: new Date().toISOString(), attempts: o.attempts + 1, updated_at: new Date().toISOString() }).eq("id", o.id).eq("status", "reserved");
      await event(o.id, "submitted", { supplier });
      out = await adapter.submit(ref);
    } else {
      out = await adapter.check(ref);
      await db.from("store_orders").update({ attempts: o.attempts + 1 }).eq("id", o.id);
    }

    const action = decide(out, { attempts: o.attempts, ageMs: Date.now() - Date.parse(o.created_at), reviewAfterMs: ORDER_REVIEW_AFTER_MS });
    await event(o.id, `supplier_${out.kind}`, { status: "status" in out ? out.status : null, reason: "reason" in out ? out.reason : null });

    if (action.act === "settle" && out.kind === "delivered") {
      const ok = await settle(o, out);
      if (!ok) {
        // the code is safe (or still at the supplier): try again shortly, by the same reference
        await db.from("store_orders").update({ status: "processing", supplier_order_id: out.supplierOrderId ?? o.supplier_order_id, supplier_item_id: out.supplierItemId ?? o.supplier_item_id, next_check_at: new Date(Date.now() + 30_000).toISOString(), lease_until: null }).eq("id", o.id).in("status", [...OPEN_STATUSES]);
      }
      return { status: ok ? "delivered" : "processing", changed: ok };
    }
    if (action.act === "release") {
      if (action.pauseSupplier) {
        await pauseSupplier(supplier, "insufficient_balance");
        await alertStoreAdmins(`Supplier balance too low — ${supplier}`, `A purchase was refused for an insufficient ${supplier} balance. The supplier is paused until you top it up and clear the pause.`, [{ label: "Order", value: o.reference }, { label: "Product", value: o.product_name }], o.user_id);
      }
      await release(o, action.reason);
      return { status: "failed", changed: true };
    }
    const supplierIds = "supplierOrderId" in out ? { supplier_order_id: out.supplierOrderId ?? o.supplier_order_id, supplier_item_id: ("supplierItemId" in out ? out.supplierItemId : null) ?? o.supplier_item_id } : {};
    if (action.act === "review") {
      await db.from("store_orders").update({ status: "review", ...supplierIds, last_error: action.reason.slice(0, 200), next_check_at: null, lease_until: null, updated_at: new Date().toISOString() }).eq("id", o.id);
      await event(o.id, "review", { reason: action.reason });
      await alertStoreAdmins("A digital code order needs review", `Order ${o.reference} is unresolved after hours of checks. The member's coins are still reserved.`, [{ label: "Product", value: o.product_name }, { label: "Supplier", value: supplier }, { label: "Price", value: usdLabel(o.price_cents) }, { label: "Last answer", value: action.reason.slice(0, 120) }], o.user_id);
      return { status: "review", changed: true };
    }
    // only "wait" is left here ("settle" always comes with a delivered outcome, handled above)
    if (action.act !== "wait") return { status: o.status, changed: false };
    await db
      .from("store_orders")
      .update({ status: action.status, ...supplierIds, supplier_status: "status" in out ? String(out.status ?? "").slice(0, 60) : null, last_error: action.reason?.slice(0, 200) ?? null, next_check_at: new Date(Date.now() + action.nextCheckInMs).toISOString(), lease_until: null, updated_at: new Date().toISOString() })
      .eq("id", o.id)
      .in("status", [...OPEN_STATUSES]);
    return { status: action.status, changed: true };
  } catch (e) {
    console.error("[store] advance failed — the order stays open", { order: o.id, error: e instanceof Error ? e.name : "unknown" });
    await db.from("store_orders").update({ lease_until: null, last_error: e instanceof Error ? e.message.slice(0, 200) : "unknown", next_check_at: new Date(Date.now() + 60_000).toISOString() }).eq("id", o.id);
    return { status: o.status, changed: false };
  }
}

/**
 * The purchase request's fast path: work the order until it is delivered, failed, or `budgetMs` passes — then the
 * order is handed to the status checks and the sweep (an HTTP request is never held open indefinitely).
 */
export async function driveOrder(orderId: string, budgetMs = 20_000): Promise<string> {
  const deadline = Date.now() + budgetMs;
  let status = (await advanceOrder(orderId, { force: true })).status;
  while ((status === "processing" || status === "submitted") && Date.now() + 5_000 < deadline) {
    await new Promise((r) => setTimeout(r, 3_000));
    status = (await advanceOrder(orderId, { force: true })).status;
  }
  return status;
}

/**
 * The 10-minute sweep (ai-reconcile cron): open orders whose next check is due, oldest first, bounded. Also retries a
 * delivered-at-supplier order whose settle failed (it stays open with its code until it settles). Aggregates only.
 */
export async function sweepStoreOrders(opts: { limit?: number; budgetMs?: number } = {}): Promise<{ examined: number; delivered: number; failed: number }> {
  const out = { examined: 0, delivered: 0, failed: 0 };
  const deadline = Date.now() + (opts.budgetMs ?? 25_000);
  const { data, error } = await createAdminClient()
    .from("store_orders")
    .select("id")
    .in("status", [...OPEN_STATUSES])
    .lte("next_check_at", new Date().toISOString())
    .order("next_check_at", { ascending: true })
    .limit(Math.max(1, Math.min(50, opts.limit ?? 20)));
  if (error || !data?.length) return out;
  for (const row of data as { id: string }[]) {
    if (Date.now() > deadline) break;
    out.examined += 1;
    const r = await advanceOrder(row.id);
    if (r.status === "delivered") out.delivered += 1;
    else if (r.status === "failed") out.failed += 1;
  }
  return out;
}

/* ─────────────────────────── supplier balances ─────────────────────────── */

/** Read a supplier's prepaid balance from its API, keep a snapshot, and alert once when it falls under the threshold. */
export async function refreshSupplierBalance(id: SupplierId): Promise<{ minor: number; currency: string; at: string } | null> {
  if (!supplierConfigured(id)) return null;
  const db = createAdminClient();
  try {
    const b = await supplierAdapter(id).balance();
    const at = new Date().toISOString();
    const { data: prev } = await db.from("store_suppliers").select("low_balance_minor, last_balance_minor").eq("id", id).maybeSingle();
    await db.from("store_supplier_balance_snapshots").insert({ supplier_id: id, balance_minor: b.minor, currency: b.currency, source: "api", taken_at: at });
    await db.from("store_suppliers").update({ last_balance_minor: b.minor, last_balance_at: at, updated_at: at }).eq("id", id);
    const p = prev as { low_balance_minor: number; last_balance_minor: number | null } | null;
    const threshold = Number(p?.low_balance_minor ?? 0);
    // crossing under the threshold (not every reading below it)
    if (threshold > 0 && b.minor < threshold && (p?.last_balance_minor == null || Number(p.last_balance_minor) >= threshold)) {
      await alertStoreAdmins(`Low supplier balance — ${id}`, `The ${id} prepaid balance is ${minorLabel(b.minor, b.currency)}, under your alert level of ${minorLabel(threshold, b.currency)}. Top it up to keep orders instant.`, [{ label: "Supplier", value: id }, { label: "Balance (from the supplier API)", value: minorLabel(b.minor, b.currency) }, { label: "Read at", value: at }]);
    }
    return { minor: b.minor, currency: b.currency, at };
  } catch (e) {
    console.warn("[store] supplier balance read failed", { supplier: id, error: e instanceof Error ? e.message.slice(0, 120) : "unknown" });
    return null;
  }
}

/** The sweep's balance pass: each enabled supplier at most once an hour. */
export async function sweepSupplierBalances(): Promise<number> {
  const { data } = await createAdminClient().from("store_suppliers").select("id, enabled, last_balance_at").eq("enabled", true);
  let n = 0;
  for (const s of (data ?? []) as { id: string; enabled: boolean; last_balance_at: string | null }[]) {
    if (!isSupplierId(s.id)) continue;
    if (s.last_balance_at && Date.now() - Date.parse(s.last_balance_at) < 60 * 60_000) continue;
    if (await refreshSupplierBalance(s.id)) n += 1;
  }
  return n;
}
