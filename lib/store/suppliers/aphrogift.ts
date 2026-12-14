import { createHmac, timingSafeEqual } from "node:crypto";

import { aphroGiftConfig, SUPPLIER_TIMEOUT_MS, type AphroGiftConfig } from "@/lib/store/config";
import { wholeMinor } from "@/lib/store/money";

import { httpFailureIsDefinite, SupplierHttpError, type CatalogItem, type SupplierAdapter, type SupplierOrderRef, type SupplierOutcome } from "./types";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  APHRO GIFT — reseller API (https://aphrogift.com/developers.html, api-guide.html, read 2026-12-14)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 *   auth       Authorization: Bearer <key> (key created after 2FA + accepting the API Agreement)
 *   balance    GET  /balance                       → { balanceMinor, currency }            (an NGN wallet)
 *   products   GET  /products?category&q&limit&cursor → items { id, sku, name, category, priceMinor, yourPriceMinor,
 *                                                         discountBps, currency, variableAmount }
 *   order      POST /orders { idempotencyKey (≥ 8), items: [{ productId, quantity }] }
 *              → 201 { order: { id, paymentStatus, currency, totalMinor, items: [{ id, name, fulfillmentStatus }] }, replayed }
 *              "Resending the same idempotencyKey returns the original order (replayed: true)" — so a lost answer is
 *              recovered by sending the SAME key again, which is never charged twice.
 *   status     GET  /orders/:id — items[].fulfillmentStatus: pending | sourcing | delivered | failed | refunded
 *   code       POST /orders/:id/items/:itemId/reveal → { itemId, deliveredAt, delivery: { codes: [{ code, pin }] } }
 *              404 not_delivered before delivery. Codes are never in order responses or webhooks.
 *   errors     402 insufficient_balance · 400 idempotency_required · 400 product_not_supported
 *   webhooks   X-Aphro-Signature: t=<unix>,v1=<hex>, v1 = HMAC-SHA256(secret, t + "." + rawBody), ~5 min tolerance.
 *              Body { id, type, createdAt, data: { order, itemId } }. Events order.paid, order.item.preparing,
 *              order.item.shipped, order.item.delivered, order.item.refunded, order.item.failed, order.item.cancelled, ping.
 *
 * NOT documented (so not assumed): a face value, a redemption country or redemption instructions on a product — an
 * admin sets those on the Products tab before a product can be switched on. The list response's wrapper key and cursor
 * name are not shown either, so the parser accepts the plain shapes and nothing else.
 */

type Fetch = typeof fetch;
interface Deps {
  cfg?: AphroGiftConfig;
  fetch?: Fetch;
}

async function call<T>(path: string, init: { method: "GET" | "POST"; body?: unknown }, deps: Deps): Promise<T> {
  const cfg = deps.cfg ?? aphroGiftConfig();
  if (!cfg.apiKey) throw new SupplierHttpError("Aphro Gift is not configured", 400, "not_configured");
  const res = await (deps.fetch ?? fetch)(`${cfg.apiBase}${path}`, {
    method: init.method,
    headers: { Authorization: `Bearer ${cfg.apiKey}`, Accept: "application/json", ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(SUPPLIER_TIMEOUT_MS),
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) {
    let code: string | null = null;
    try {
      const j = JSON.parse(text) as { error?: unknown; code?: unknown };
      const e = j.error;
      code = typeof e === "string" ? e : e && typeof e === "object" && typeof (e as { code?: unknown }).code === "string" ? String((e as { code: string }).code) : typeof j.code === "string" ? j.code : null;
    } catch {
      /* not JSON */
    }
    throw new SupplierHttpError(`Aphro Gift ${init.method} ${path.replace(/\/orders\/[^/]+/, "/orders/:id")} failed (${res.status})${code ? ` ${code}` : ""}`, res.status, code);
  }
  return (text ? JSON.parse(text) : {}) as T;
}

interface AphroItem {
  id?: unknown;
  name?: unknown;
  fulfillmentStatus?: unknown;
}
interface AphroOrder {
  id?: unknown;
  paymentStatus?: unknown;
  currency?: unknown;
  totalMinor?: unknown;
  items?: AphroItem[];
}

const str = (v: unknown) => (typeof v === "string" && v ? v : typeof v === "number" ? String(v) : null);

/** Reads an order answer (the create wrapper { order } or the order itself). */
function readOrder(raw: unknown): AphroOrder | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { order?: unknown };
  const o = (r.order && typeof r.order === "object" ? r.order : raw) as AphroOrder;
  return str(o.id) ? o : null;
}

async function reveal(orderId: string, itemId: string, deps: Deps): Promise<{ code: string; pin: string | null } | null> {
  try {
    const out = await call<{ delivery?: { codes?: { code?: unknown; pin?: unknown }[] } }>(`/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(itemId)}/reveal`, { method: "POST" }, deps);
    const c = out.delivery?.codes?.[0];
    if (!c || typeof c.code !== "string" || !c.code) return null;
    return { code: c.code, pin: typeof c.pin === "string" && c.pin ? c.pin : null };
  } catch (e) {
    if (e instanceof SupplierHttpError && e.httpStatus === 404) return null; // not_delivered yet
    throw e;
  }
}

/** One order answer → the engine's outcome. Delivered means the code was revealed, nothing less. */
export async function aphroOutcome(raw: unknown, deps: Deps = {}): Promise<SupplierOutcome> {
  const o = readOrder(raw);
  if (!o) return { kind: "uncertain", reason: "Aphro Gift answered without an order" };
  const orderId = str(o.id)!;
  const item = o.items?.[0];
  const itemId = str(item?.id);
  const status = String(item?.fulfillmentStatus ?? o.paymentStatus ?? "").toLowerCase();
  const total = wholeMinor(o.totalMinor);
  const cost = total !== null && typeof o.currency === "string" ? { minor: total, currency: o.currency.toUpperCase() } : null;
  if (status === "failed" || status === "refunded" || status === "cancelled") return { kind: "failed", reason: `Aphro Gift item ${status}`, insufficientBalance: false, supplierOrderId: orderId, status };
  if (status === "delivered" && itemId) {
    const code = await reveal(orderId, itemId, deps);
    if (code) return { kind: "delivered", code, supplierOrderId: orderId, supplierItemId: itemId, status, cost };
  }
  return { kind: "pending", supplierOrderId: orderId, supplierItemId: itemId, status: status || "pending", cost };
}

function classify(e: unknown): SupplierOutcome {
  if (e instanceof SupplierHttpError) {
    if (e.httpStatus === 402 || e.code === "insufficient_balance") return { kind: "failed", reason: "Aphro Gift wallet balance too low", insufficientBalance: true, supplierOrderId: null, status: e.code };
    if (httpFailureIsDefinite(e.httpStatus)) return { kind: "failed", reason: e.message.slice(0, 160), insufficientBalance: false, supplierOrderId: null, status: e.code };
    return { kind: "uncertain", reason: e.message.slice(0, 160) };
  }
  return { kind: "uncertain", reason: e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 160) : "unknown" };
}

export function aphroGift(deps: Deps = {}): SupplierAdapter {
  const submit = async (order: SupplierOrderRef): Promise<SupplierOutcome> => {
    try {
      const out = await call<unknown>("/orders", { method: "POST", body: { idempotencyKey: order.reference, items: [{ productId: order.supplierProductId, quantity: 1 }] } }, deps);
      return await aphroOutcome(out, deps);
    } catch (e) {
      return classify(e);
    }
  };
  return {
    id: "aphrogift",
    submit,
    async check(order) {
      // no order id known (the create answer was lost): the documented recovery is the SAME idempotency key again
      if (!order.supplierOrderId) return submit(order);
      try {
        return await aphroOutcome(await call<unknown>(`/orders/${encodeURIComponent(order.supplierOrderId)}`, { method: "GET" }, deps), deps);
      } catch (e) {
        const c = classify(e);
        // a status read that is refused proves nothing about the order itself
        return c.kind === "failed" ? { kind: "uncertain", reason: c.reason } : c;
      }
    },
    async balance() {
      const b = await call<{ balanceMinor?: unknown; currency?: unknown }>("/balance", { method: "GET" }, deps);
      const minor = wholeMinor(b.balanceMinor);
      if (minor === null || typeof b.currency !== "string") throw new SupplierHttpError("Aphro Gift balance unreadable", 502);
      return { minor, currency: b.currency.toUpperCase() };
    },
    async catalog() {
      const out: CatalogItem[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 20; page++) {
        const q: string = `/products?category=gift_card&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
        const res: unknown = await call<unknown>(q, { method: "GET" }, deps);
        const r = (res ?? {}) as { items?: unknown; data?: unknown; products?: unknown; nextCursor?: unknown; cursor?: unknown };
        const list = (Array.isArray(res) ? res : Array.isArray(r.items) ? r.items : Array.isArray(r.data) ? r.data : Array.isArray(r.products) ? r.products : []) as Record<string, unknown>[];
        for (const p of list) {
          const id = str(p.id);
          if (!id || p.variableAmount === true) continue; // variable-amount products are not sold yet
          const price = wholeMinor(p.yourPriceMinor) ?? wholeMinor(p.priceMinor);
          out.push({
            supplierProductId: id,
            name: String(p.name ?? p.sku ?? id).slice(0, 120),
            brand: null,
            faceValueMinor: null,
            faceCurrency: null,
            redemptionCountry: null,
            instructions: null,
            wholesaleMinor: price,
            wholesaleCurrency: typeof p.currency === "string" ? p.currency.toUpperCase() : null,
          });
        }
        cursor = Array.isArray(res) ? null : str(r.nextCursor) ?? (typeof r.cursor === "string" ? r.cursor : null);
        if (!cursor || list.length === 0) break;
      }
      return out;
    },
  };
}

/** X-Aphro-Signature: t=<unix>,v1=<hex> — HMAC-SHA256(secret, t + "." + raw body), constant time, 300 s tolerance. */
export function verifyAphroSignature(rawBody: string, header: string | null, secret: string, nowMs: number = Date.now()): boolean {
  if (!header || !secret) return false;
  const parts = header.split(",").map((p) => p.trim());
  const t = parts.find((p) => p.startsWith("t="))?.slice(2);
  const sigs = parts.filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  if (!t || !/^\d+$/.test(t) || sigs.length === 0) return false;
  if (Math.abs(nowMs / 1000 - Number(t)) > 300) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest();
  return sigs.some((s) => {
    if (!/^[0-9a-f]+$/i.test(s)) return false;
    const got = Buffer.from(s, "hex");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}
