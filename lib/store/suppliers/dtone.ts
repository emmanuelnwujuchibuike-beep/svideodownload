import { dtOneConfig, SUPPLIER_TIMEOUT_MS, type DtOneConfig } from "@/lib/store/config";
import { decimalToMinor } from "@/lib/store/money";

import { httpFailureIsDefinite, SupplierHttpError, type CatalogItem, type SupplierAdapter, type SupplierOrderRef, type SupplierOutcome } from "./types";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  DT ONE — DVS API (https://developers.dtone.com/docs/, read 2026-12-14)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 *   auth       HTTP Basic, API key as the user, API secret as the password (keys from a DT Shop account)
 *   hosts      https://preprod-dvs-api.dtone.com/v1 · https://dvs-api.dtone.com/v1
 *   balance    GET  /balances → [{ id, unit_type, unit, available, holding, credit_limit }]
 *   products   GET  /products?type=FIXED_VALUE_PIN_PURCHASE&page&per_page (≤ 100) — gift cards are service 4
 *              product { id, name, type, operator { country { iso_code } }, destination { amount, unit },
 *              prices { wholesale { amount, unit } }, pin { usage_info[], validity, terms } }
 *   buy        POST /async/transactions { external_id (≤ 40), product_id, auto_confirm } → 201 the transaction
 *              duplicate external_id → HTTP 400, error code 1007001 "Transaction external ID has already been used"
 *   status     GET  /transactions/{id} · GET /transactions?external_id=… (an array)
 *              transaction { id, external_id, status { id, message, class { id, message } }, pin { code, serial },
 *              prices { wholesale { amount, unit } } }
 *              status.message CREATED, CONFIRMED, SUBMITTED, COMPLETED, CANCELLED, REVERSED, REJECTED(-…), DECLINED(-…).
 *              Final: COMPLETED, DECLINED, REJECTED, CANCELLED.
 *   top-ups    (0358) the same POST with credit_party_identifier { mobile_number (E.164) | account_number }; a
 *              top-up has no PIN — COMPLETED is the delivery. Lookup and plans live in lib/topups/dtone-topups.ts.
 *   webhooks   unsigned and single-attempt (docs) — NOT used. Orders are checked by polling only.
 *
 * Our reference (frzord_ + 32 hex = 39 chars) fits external_id. A duplicate is never a failure: it means the first
 * request landed, so the transaction is read back by external_id.
 */

type Fetch = typeof fetch;
interface Deps {
  cfg?: DtOneConfig;
  fetch?: Fetch;
}

export async function dtOneCall<T>(path: string, init: { method: "GET" | "POST"; body?: unknown }, deps: Deps): Promise<T> {
  const cfg = deps.cfg ?? dtOneConfig();
  if (!cfg.apiKey || !cfg.apiSecret) throw new SupplierHttpError("DT One is not configured", 400, "not_configured");
  const res = await (deps.fetch ?? fetch)(`${cfg.apiBase}${path}`, {
    method: init.method,
    headers: { Authorization: `Basic ${Buffer.from(`${cfg.apiKey}:${cfg.apiSecret}`).toString("base64")}`, Accept: "application/json", ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    signal: AbortSignal.timeout(SUPPLIER_TIMEOUT_MS),
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) {
    let code: string | null = null;
    let message = "";
    try {
      const j = JSON.parse(text) as { errors?: { code?: unknown; message?: unknown }[]; code?: unknown; message?: unknown };
      const e = j.errors?.[0];
      code = e?.code !== undefined ? String(e.code) : j.code !== undefined ? String(j.code) : null;
      message = String(e?.message ?? j.message ?? "").slice(0, 120);
    } catch {
      /* not JSON */
    }
    throw new SupplierHttpError(`DT One ${init.method} ${path.split("?")[0]?.replace(/\/transactions\/\d+/, "/transactions/:id")} failed (${res.status})${code ? ` ${code}` : ""}${message ? `: ${message}` : ""}`, res.status, code);
  }
  return (text ? JSON.parse(text) : {}) as T;
}

interface DtTransaction {
  id?: unknown;
  external_id?: unknown;
  status?: { id?: unknown; message?: unknown; class?: { id?: unknown; message?: unknown } };
  pin?: { code?: unknown; serial?: unknown } | null;
  prices?: { wholesale?: { amount?: unknown; unit?: unknown } | null } | null;
}

const FAILED = /^(DECLINED|REJECTED|CANCELLED|REVERSED)/;

/**
 * One transaction → the engine's outcome. A code order is delivered when COMPLETED with a PIN code, nothing less; a
 * top-up (0358, `expectsCode` false) is delivered when COMPLETED — the value went straight to the phone or account.
 */
export function dtOneOutcome(t: DtTransaction | null | undefined, expectsCode = true): SupplierOutcome {
  if (!t || (typeof t.id !== "number" && typeof t.id !== "string")) return { kind: "uncertain", reason: "DT One answered without a transaction" };
  const id = String(t.id);
  const status = String(t.status?.message ?? "").toUpperCase();
  const unit = t.prices?.wholesale?.unit;
  const amount = decimalToMinor(t.prices?.wholesale?.amount);
  const cost = amount !== null && typeof unit === "string" ? { minor: amount, currency: unit.toUpperCase() } : null;
  if (FAILED.test(status)) return { kind: "failed", reason: `DT One ${status}`, insufficientBalance: false, supplierOrderId: id, status };
  const code = t.pin && typeof t.pin.code === "string" && t.pin.code ? t.pin.code : null;
  if (status === "COMPLETED" && !expectsCode) return { kind: "delivered", code: null, supplierOrderId: id, supplierItemId: null, status, cost };
  if (status === "COMPLETED" && code) return { kind: "delivered", code: { code, serial: typeof t.pin?.serial === "string" && t.pin.serial ? t.pin.serial : null }, supplierOrderId: id, supplierItemId: null, status, cost };
  return { kind: "pending", supplierOrderId: id, supplierItemId: null, status: status || "CREATED", cost };
}

const isDuplicate = (e: unknown) => e instanceof SupplierHttpError && e.code === "1007001";

function classify(e: unknown): SupplierOutcome {
  if (e instanceof SupplierHttpError && httpFailureIsDefinite(e.httpStatus)) {
    // DT One's insufficient-balance code is not in the pages read: the wording is the only signal, and it only
    // decides whether the admin is alerted — the order is released either way, because nothing was created
    return { kind: "failed", reason: e.message.slice(0, 160), insufficientBalance: /balance|credit limit|insufficient/i.test(e.message), supplierOrderId: null, status: e.code };
  }
  return { kind: "uncertain", reason: e instanceof Error ? `${e.name}: ${e.message}`.slice(0, 160) : "unknown" };
}

export function dtOne(deps: Deps = {}): SupplierAdapter {
  const byExternalId = async (reference: string, expectsCode: boolean): Promise<SupplierOutcome> => {
    const list = await dtOneCall<DtTransaction[]>(`/transactions?external_id=${encodeURIComponent(reference)}`, { method: "GET" }, deps);
    const t = Array.isArray(list) ? list.find((x) => x?.external_id === reference) : undefined;
    return t ? dtOneOutcome(t, expectsCode) : { kind: "uncertain", reason: "DT One has no transaction under this reference yet" };
  };
  return {
    id: "dtone",
    async submit(order) {
      const productId = Number(order.supplierProductId);
      if (!Number.isSafeInteger(productId) || productId <= 0) return { kind: "failed", reason: "bad DT One product id", insufficientBalance: false, supplierOrderId: null, status: null };
      const expectsCode = !order.creditParty;
      // a top-up names its recipient (credit_party_identifier); a gift card names none
      const body = { external_id: order.reference, product_id: productId, auto_confirm: true, ...(order.creditParty ? { credit_party_identifier: order.creditParty } : {}) };
      try {
        return dtOneOutcome(await dtOneCall<DtTransaction>("/async/transactions", { method: "POST", body }, deps), expectsCode);
      } catch (e) {
        if (isDuplicate(e)) {
          try {
            return await byExternalId(order.reference, expectsCode);
          } catch (e2) {
            return { kind: "uncertain", reason: e2 instanceof Error ? e2.message.slice(0, 160) : "unknown" };
          }
        }
        return classify(e);
      }
    },
    async check(order: SupplierOrderRef) {
      try {
        const expectsCode = !order.creditParty;
        if (order.supplierOrderId && /^\d+$/.test(order.supplierOrderId)) return dtOneOutcome(await dtOneCall<DtTransaction>(`/transactions/${order.supplierOrderId}`, { method: "GET" }, deps), expectsCode);
        return await byExternalId(order.reference, expectsCode);
      } catch (e) {
        const c = classify(e);
        return c.kind === "failed" ? { kind: "uncertain", reason: c.reason } : c;
      }
    },
    async balance() {
      const list = await dtOneCall<{ unit_type?: unknown; unit?: unknown; available?: unknown }[]>("/balances", { method: "GET" }, deps);
      const row = (Array.isArray(list) ? list : []).find((b) => b.unit_type === "CURRENCY" && b.unit === "USD") ?? (Array.isArray(list) ? list.find((b) => b.unit_type === "CURRENCY") : undefined);
      const minor = decimalToMinor(row?.available);
      if (!row || minor === null || typeof row.unit !== "string") throw new SupplierHttpError("DT One balance unreadable", 502);
      return { minor, currency: row.unit.toUpperCase() };
    },
    async catalog() {
      const out: CatalogItem[] = [];
      for (let page = 1; page <= 20; page++) {
        const list = await dtOneCall<Record<string, unknown>[]>(`/products?type=FIXED_VALUE_PIN_PURCHASE&per_page=100&page=${page}`, { method: "GET" }, deps);
        if (!Array.isArray(list) || list.length === 0) break;
        for (const p of list) {
          if (typeof p.id !== "number" && typeof p.id !== "string") continue;
          const op = (p.operator ?? {}) as { name?: unknown; country?: { iso_code?: unknown } };
          const dest = (p.destination ?? {}) as { amount?: unknown; unit?: unknown };
          const whole = ((p.prices ?? {}) as { wholesale?: { amount?: unknown; unit?: unknown } }).wholesale ?? {};
          const pin = (p.pin ?? {}) as { usage_info?: unknown };
          const iso3 = typeof op.country?.iso_code === "string" ? op.country.iso_code.toUpperCase() : null;
          out.push({
            supplierProductId: String(p.id),
            name: String(p.name ?? p.id).slice(0, 120),
            brand: typeof op.name === "string" ? op.name.slice(0, 80) : null,
            faceValueMinor: decimalToMinor(dest.amount),
            faceCurrency: typeof dest.unit === "string" ? dest.unit.toUpperCase() : null,
            // DT One names the country by ISO code (alpha-3 in its examples): an admin confirms the 2-letter code
            redemptionCountry: iso3 && iso3.length === 2 ? iso3 : null,
            instructions: Array.isArray(pin.usage_info) ? pin.usage_info.filter((x): x is string => typeof x === "string").join("\n").slice(0, 1000) || null : null,
            wholesaleMinor: decimalToMinor(whole.amount),
            wholesaleCurrency: typeof whole.unit === "string" ? whole.unit.toUpperCase() : null,
          });
        }
        if (list.length < 100) break;
      }
      return out;
    },
  };
}
