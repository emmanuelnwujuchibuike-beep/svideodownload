import "server-only";

import { marketRate } from "@/lib/ai/character-replace/fx-rate-server";
import { isSupplierId, SUPPLIER_IDS, supplierConfigured, type SupplierId } from "@/lib/store/config";
import { refreshSupplierBalance } from "@/lib/store/fulfil";
import { autoPriceCents } from "@/lib/store/money";
import { supplierAdapter } from "@/lib/store/suppliers";
import { createAdminClient } from "@/lib/supabase/admin";
import { paginatedSelect } from "@/lib/supabase/paginate";

/**
 * Admin → Digital Services (0351). Supplier finance, the catalogue and the order desk. Every figure is read from our
 * own records or from a supplier API, and says which: a supplier balance carries its reading time; an admin-recorded
 * top-up is "recorded" until evidence is attached and an admin verifies it, and is never added to a balance.
 */
export interface SupplierFinance {
  id: SupplierId;
  name: string;
  enabled: boolean;
  configured: boolean;
  pausedReason: string | null;
  currency: string;
  lowBalanceMinor: number;
  /** the automatic price margin over wholesale, in basis points (0352) */
  marginBps: number;
  /** the flat profit added to every sale, in US cents (0353, default $1) */
  markupCents: number;
  /** 0358: airtime, data and bills (DT One only) — the switch and their own price rule */
  topupsEnabled: boolean;
  topupMarginBps: number;
  topupMarkupCents: number;
  catalogSyncedAt: string | null;
  balance: { minor: number; currency: string; at: string; source: "supplier API" } | null;
  purchases: { count: number; costMinor: number; costCurrency: string | null; costUsdCents: number; salesCents: number };
  fundings: { verifiedMinor: number; recordedMinor: number; currency: string | null };
  failed30d: number;
}

export async function supplierFinance(): Promise<SupplierFinance[]> {
  const db = createAdminClient();
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const [sups, orders, funds, failed] = await Promise.all([
    db.from("store_suppliers").select("id, name, enabled, paused_reason, currency, low_balance_minor, margin_bps, markup_cents, topups_enabled, topup_margin_bps, topup_markup_cents, catalog_synced_at, last_balance_minor, last_balance_at"),
    // PostgREST stops at 1000 rows with error:null — every total is read page by page
    paginatedSelect<Record<string, unknown>>((a, b) => db.from("store_orders").select("supplier_id, cost_minor, cost_currency, cost_usd_cents, price_cents").eq("status", "delivered").order("id").range(a, b), 200_000),
    paginatedSelect<Record<string, unknown>>((a, b) => db.from("store_supplier_fundings").select("supplier_id, amount_minor, currency, status").order("id").range(a, b), 50_000),
    paginatedSelect<{ supplier_id: string }>((a, b) => db.from("store_orders").select("supplier_id").eq("status", "failed").gte("created_at", since).order("id").range(a, b), 100_000),
  ]);
  const out: SupplierFinance[] = [];
  for (const s of (sups.data ?? []) as Record<string, unknown>[]) {
    if (!isSupplierId(s.id)) continue;
    const mine = orders.rows.filter((o) => o.supplier_id === s.id);
    const f = funds.rows.filter((x) => x.supplier_id === s.id);
    out.push({
      id: s.id,
      name: String(s.name),
      enabled: !!s.enabled,
      configured: supplierConfigured(s.id),
      pausedReason: (s.paused_reason as string | null) ?? null,
      currency: String(s.currency),
      lowBalanceMinor: Number(s.low_balance_minor ?? 0),
      marginBps: Number(s.margin_bps ?? 0),
      markupCents: Number(s.markup_cents ?? 100),
      topupsEnabled: s.topups_enabled !== false,
      topupMarginBps: Number(s.topup_margin_bps ?? 600),
      topupMarkupCents: Number(s.topup_markup_cents ?? 0),
      catalogSyncedAt: typeof s.catalog_synced_at === "string" ? s.catalog_synced_at : null,
      balance: s.last_balance_minor != null && s.last_balance_at ? { minor: Number(s.last_balance_minor), currency: String(s.currency), at: String(s.last_balance_at), source: "supplier API" } : null,
      purchases: {
        count: mine.length,
        costMinor: mine.reduce((a, o) => a + Number(o.cost_minor ?? 0), 0),
        costCurrency: (mine.find((o) => o.cost_currency)?.cost_currency as string | undefined) ?? null,
        costUsdCents: mine.reduce((a, o) => a + Number(o.cost_usd_cents ?? 0), 0),
        salesCents: mine.reduce((a, o) => a + Number(o.price_cents ?? 0), 0),
      },
      fundings: {
        verifiedMinor: f.filter((x) => x.status === "verified").reduce((a, x) => a + Number(x.amount_minor), 0),
        recordedMinor: f.filter((x) => x.status === "recorded").reduce((a, x) => a + Number(x.amount_minor), 0),
        currency: (f[0]?.currency as string | undefined) ?? null,
      },
      failed30d: failed.rows.filter((x) => x.supplier_id === s.id).length,
    });
  }
  return out.sort((a, b) => SUPPLIER_IDS.indexOf(a.id) - SUPPLIER_IDS.indexOf(b.id));
}

export async function updateSupplier(id: SupplierId, patch: { enabled?: boolean; lowBalanceMinor?: number; marginBps?: number; markupCents?: number; topupsEnabled?: boolean; topupMarginBps?: number; topupMarkupCents?: number; clearPause?: boolean }, adminId: string): Promise<boolean> {
  const db = createAdminClient();
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.enabled !== undefined) row.enabled = patch.enabled;
  if (patch.lowBalanceMinor !== undefined) row.low_balance_minor = patch.lowBalanceMinor;
  if (patch.marginBps !== undefined) row.margin_bps = patch.marginBps;
  if (patch.markupCents !== undefined) row.markup_cents = patch.markupCents;
  // top-ups are priced live at every request, so a new rule applies at once (no re-pricing sweep)
  if (patch.topupsEnabled !== undefined) row.topups_enabled = patch.topupsEnabled;
  if (patch.topupMarginBps !== undefined) row.topup_margin_bps = patch.topupMarginBps;
  if (patch.topupMarkupCents !== undefined) row.topup_markup_cents = patch.topupMarkupCents;
  // a new margin or profit re-prices the automatic prices at the next cron sweep (within 10 minutes)
  if (patch.marginBps !== undefined || patch.markupCents !== undefined) row.catalog_synced_at = null;
  if (patch.clearPause) {
    row.paused_reason = null;
    row.paused_at = null;
  }
  const { error } = await db.from("store_suppliers").update(row).eq("id", id);
  if (error) return false;
  await db.from("financial_audit_log").insert({ action: "store_supplier_updated", target_type: "store_supplier", target_id: id, actor_id: adminId, details: patch });
  return true;
}

/**
 * Pull a supplier’s catalogue into store_products (0352, owner 2026-12-14: the store runs by itself). A new product
 * goes live at once with the automatic price (wholesale in US cents + the supplier margin, rounded up), and a product
 * still on the automatic price is re-priced on every sync. A product an admin priced by hand keeps that price.
 * `actorId` is null when the cron sweep runs it.
 */
export async function syncCatalog(id: SupplierId, actorId: string | null): Promise<{ ok: true; seen: number; added: number; delisted: number } | { ok: false; error: string }> {
  if (!supplierConfigured(id)) return { ok: false, error: "This supplier has no API keys yet." };
  const db = createAdminClient();
  let items;
  try {
    items = await supplierAdapter(id).catalog();
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message.slice(0, 160) : "The supplier did not answer." };
  }
  const now = new Date().toISOString();
  const { data: sup } = await db.from("store_suppliers").select("margin_bps, markup_cents").eq("id", id).maybeSingle();
  const marginBps = Number((sup as { margin_bps?: unknown } | null)?.margin_bps ?? 0);
  const markupCents = Number((sup as { markup_cents?: unknown } | null)?.markup_cents ?? 100);
  const rates = new Map<string, number | null>();
  const perUsd = async (cur: string | null) => {
    if (!cur || cur === "USD") return null;
    if (!rates.has(cur)) rates.set(cur, (await marketRate(cur).catch(() => null))?.rate.perUsd ?? null);
    return rates.get(cur) ?? null;
  };
  const existing = await paginatedSelect<{ id: string; supplier_product_id: string; price_auto: boolean }>((a, b) => db.from("store_products").select("id, supplier_product_id, price_auto").eq("supplier_id", id).order("id").range(a, b), 100_000);
  if (existing.error) return { ok: false, error: "Couldn’t read the current catalogue." };
  const known = new Map(existing.rows.map((p) => [p.supplier_product_id, p]));
  let added = 0;
  for (const it of items) {
    const price = autoPriceCents(it.wholesaleMinor, it.wholesaleCurrency, await perUsd(it.wholesaleCurrency), marginBps, markupCents);
    const base = { wholesale_minor: it.wholesaleMinor, wholesale_currency: it.wholesaleCurrency, supplier_listed: true, synced_at: now, updated_at: now };
    const prior = known.get(it.supplierProductId);
    if (prior) {
      // an automatic price follows the cost, and a product that can’t be priced is taken off sale until it can
      await db.from("store_products").update(prior.price_auto ? { ...base, price_cents: price, ...(price === null ? { enabled: false } : {}) } : base).eq("id", prior.id);
    } else {
      const { error } = await db.from("store_products").insert({
        ...base,
        supplier_id: id,
        supplier_product_id: it.supplierProductId,
        name: it.name,
        brand: it.brand,
        face_value_minor: it.faceValueMinor,
        face_currency: it.faceCurrency,
        redemption_country: it.redemptionCountry,
        redemption_instructions: it.instructions,
        price_cents: price,
        price_auto: true,
        enabled: price !== null,
      });
      if (!error) added += 1;
    }
  }
  // products the supplier no longer lists can’t be bought (kept for history)
  const seen = new Set(items.map((i) => i.supplierProductId));
  const gone = [...known.keys()].filter((k) => !seen.has(k));
  if (gone.length) await db.from("store_products").update({ supplier_listed: false, updated_at: now }).eq("supplier_id", id).in("supplier_product_id", gone.slice(0, 1000));
  await db.from("store_suppliers").update({ catalog_synced_at: now }).eq("id", id);
  await db.from("financial_audit_log").insert({ action: "store_catalog_synced", target_type: "store_supplier", target_id: id, actor_id: actorId, details: { seen: items.length, added, delisted: gone.length, margin_bps: marginBps, markup_cents: markupCents } });
  return { ok: true, seen: items.length, added, delisted: gone.length };
}

/** The cron sweep: re-read each keyed, unpaused supplier’s catalogue every 6 hours (no keys = no call at all). */
export async function sweepSupplierCatalogs(): Promise<number> {
  const { data } = await createAdminClient().from("store_suppliers").select("id, enabled, paused_reason, catalog_synced_at").eq("enabled", true);
  let n = 0;
  for (const s of (data ?? []) as { id: string; paused_reason: string | null; catalog_synced_at: string | null }[]) {
    if (!isSupplierId(s.id) || s.paused_reason || !supplierConfigured(s.id)) continue;
    if (s.catalog_synced_at && Date.now() - Date.parse(s.catalog_synced_at) < 6 * 60 * 60_000) continue;
    if ((await syncCatalog(s.id, null)).ok) n += 1;
  }
  return n;
}

export interface AdminProduct {
  id: string;
  supplierId: string;
  supplierProductId: string;
  name: string;
  brand: string | null;
  category: string;
  /** how the iPhone app may sell it (0362): digital_voucher | telecom | physical | review */
  iosClass: string;
  faceValueMinor: number | null;
  faceCurrency: string | null;
  redemptionCountry: string | null;
  instructions: string | null;
  wholesaleMinor: number | null;
  wholesaleCurrency: string | null;
  priceCents: number | null;
  /** true = the automatic price (0352), false = set by an admin */
  priceAuto: boolean;
  enabled: boolean;
  supplierListed: boolean;
  sort: number;
  imageUrl: string | null;
  syncedAt: string | null;
}

export async function adminProducts(): Promise<AdminProduct[]> {
  const db = createAdminClient();
  const { rows } = await paginatedSelect<Record<string, unknown>>((a, b) => db.from("store_products").select("*").order("supplier_id").order("sort").order("name").order("id").range(a, b), 100_000);
  return rows.map((p) => ({
    id: String(p.id),
    supplierId: String(p.supplier_id),
    supplierProductId: String(p.supplier_product_id),
    name: String(p.name),
    brand: (p.brand as string | null) ?? null,
    category: String(p.category),
    iosClass: typeof p.ios_class === "string" ? p.ios_class : "review",
    faceValueMinor: p.face_value_minor == null ? null : Number(p.face_value_minor),
    faceCurrency: (p.face_currency as string | null) ?? null,
    redemptionCountry: (p.redemption_country as string | null) ?? null,
    instructions: (p.redemption_instructions as string | null) ?? null,
    wholesaleMinor: p.wholesale_minor == null ? null : Number(p.wholesale_minor),
    wholesaleCurrency: (p.wholesale_currency as string | null) ?? null,
    priceCents: p.price_cents == null ? null : Number(p.price_cents),
    priceAuto: p.price_auto !== false,
    enabled: !!p.enabled,
    supplierListed: !!p.supplier_listed,
    sort: Number(p.sort ?? 0),
    imageUrl: (p.image_url as string | null) ?? null,
    syncedAt: (p.synced_at as string | null) ?? null,
  }));
}

export interface ProductPatch {
  name?: string;
  brand?: string | null;
  category?: "gift_card" | "subscription" | "gaming" | "other";
  iosClass?: "digital_voucher" | "telecom" | "physical" | "review";
  faceValueMinor?: number | null;
  faceCurrency?: string | null;
  redemptionCountry?: string | null;
  instructions?: string | null;
  priceCents?: number | null;
  /** back on the automatic price (0352) */
  priceAuto?: boolean;
  enabled?: boolean;
  sort?: number;
  imageUrl?: string | null;
}

/** Save a product. Switching on needs a retail price (the database checks too). A price set here replaces the automatic one. */
export async function updateProduct(id: string, patch: ProductPatch, adminId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
  const map: [keyof ProductPatch, string][] = [
    ["name", "name"],
    ["brand", "brand"],
    ["category", "category"],
    ["iosClass", "ios_class"],
    ["faceValueMinor", "face_value_minor"],
    ["faceCurrency", "face_currency"],
    ["redemptionCountry", "redemption_country"],
    ["instructions", "redemption_instructions"],
    ["priceCents", "price_cents"],
    ["priceAuto", "price_auto"],
    ["enabled", "enabled"],
    ["sort", "sort"],
    ["imageUrl", "image_url"],
  ];
  for (const [k, col] of map) if (patch[k] !== undefined) row[col] = typeof patch[k] === "string" && (k === "redemptionCountry" || k === "faceCurrency") ? (patch[k] as string).toUpperCase() : patch[k];
  // a price set by hand stops the automatic price for this product (0352)
  if (patch.priceCents !== undefined && patch.priceAuto === undefined) row.price_auto = false;
  const db = createAdminClient();
  const { error } = await db.from("store_products").update(row).eq("id", id);
  if (error) return { ok: false, error: error.code === "23514" ? "To switch a product on it needs a price." : "Couldn't save that." };
  if (patch.priceAuto) {
    // back on the automatic price: the next cron sweep (≤ 10 min) re-reads this supplier's catalogue and re-prices it
    const { data: prod } = await db.from("store_products").select("supplier_id").eq("id", id).maybeSingle();
    if (prod) await db.from("store_suppliers").update({ catalog_synced_at: null }).eq("id", (prod as { supplier_id: string }).supplier_id);
  }
  await db.from("financial_audit_log").insert({ action: "store_product_updated", target_type: "store_product", target_id: id, actor_id: adminId, details: patch });
  return { ok: true };
}

export async function syncAllBalances(): Promise<Record<string, boolean>> {
  const out: Record<string, boolean> = {};
  for (const id of SUPPLIER_IDS) out[id] = !!(await refreshSupplierBalance(id));
  return out;
}

/* ─────────────────────────────── the order desk ─────────────────────────────── */

export interface AdminOrder {
  id: string;
  reference: string;
  userId: string;
  productName: string;
  supplierId: string;
  priceCents: number;
  status: string;
  supplierOrderId: string | null;
  supplierStatus: string | null;
  costMinor: number | null;
  costCurrency: string | null;
  costUsdCents: number | null;
  attempts: number;
  lastError: string | null;
  failureReason: string | null;
  createdAt: string;
  deliveredAt: string | null;
}

export async function adminOrders(filter: { status?: string | null; limit?: number } = {}): Promise<AdminOrder[]> {
  let q = createAdminClient()
    .from("store_orders")
    .select("id, reference, user_id, product_name, supplier_id, price_cents, status, supplier_order_id, supplier_status, cost_minor, cost_currency, cost_usd_cents, attempts, last_error, failure_reason, created_at, delivered_at")
    .order("created_at", { ascending: false })
    .limit(Math.max(1, Math.min(500, filter.limit ?? 200)));
  if (filter.status) q = q.eq("status", filter.status);
  const { data } = await q;
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    reference: String(r.reference),
    userId: String(r.user_id),
    productName: String(r.product_name),
    supplierId: String(r.supplier_id),
    priceCents: Number(r.price_cents),
    status: String(r.status),
    supplierOrderId: (r.supplier_order_id as string | null) ?? null,
    supplierStatus: (r.supplier_status as string | null) ?? null,
    costMinor: r.cost_minor == null ? null : Number(r.cost_minor),
    costCurrency: (r.cost_currency as string | null) ?? null,
    costUsdCents: r.cost_usd_cents == null ? null : Number(r.cost_usd_cents),
    attempts: Number(r.attempts ?? 0),
    lastError: (r.last_error as string | null) ?? null,
    failureReason: (r.failure_reason as string | null) ?? null,
    createdAt: String(r.created_at),
    deliveredAt: (r.delivered_at as string | null) ?? null,
  }));
}

/**
 * An admin's hand on one order:
 *   recheck  ask the supplier again by the SAME reference (a review order goes back to "uncertain" first)
 *   release  give the coins back for an order that is not delivered (the admin confirmed at the supplier that nothing
 *            was delivered — if the supplier delivers later, the code is not shown to the member)
 *   refund   give the coins back for a DELIVERED order (a compensating ledger entry, the original stays)
 */
export async function adminOrderAction(id: string, action: "recheck" | "release" | "refund", adminId: string, note: string): Promise<{ ok: true; status: string } | { ok: false; error: string }> {
  const db = createAdminClient();
  const { data } = await db.from("store_orders").select("id, status").eq("id", id).maybeSingle();
  const o = data as { id: string; status: string } | null;
  if (!o) return { ok: false, error: "Not found." };
  if (action === "recheck") {
    if (o.status === "review") await db.from("store_orders").update({ status: "uncertain", next_check_at: new Date().toISOString(), lease_until: null, updated_at: new Date().toISOString() }).eq("id", id).eq("status", "review");
    const { advanceOrder } = await import("@/lib/store/fulfil");
    const r = await advanceOrder(id, { force: true });
    await db.from("store_order_events").insert({ order_id: id, kind: "admin_recheck", detail: { actor: adminId, result: r.status } });
    return { ok: true, status: r.status };
  }
  if (action === "release" && o.status === "delivered") return { ok: false, error: "This order was delivered — use Refund." };
  if (action === "refund" && o.status !== "delivered") return { ok: false, error: "Only a delivered order is refunded. Use Release for an undelivered one." };
  if (o.status === "reserved" || o.status === "submitted") return { ok: false, error: "This order is being worked right now. Check again in a minute." };
  const { data: r, error } = await db.rpc("store_release_order", { p_order: id, p_status: action === "refund" ? "refunded" : "failed", p_reason: `${action === "refund" ? "Refunded" : "Released"} by an admin: ${note}`.slice(0, 200), p_actor: adminId });
  const out = (r ?? {}) as { ok?: boolean; reason?: string; status?: string };
  if (error || !out.ok) return { ok: false, error: out.reason ? `Refused: ${out.reason}` : "Couldn't do that." };
  const { data: full } = await db.from("store_orders").select("id, reference, user_id, product_name, price_cents").eq("id", id).maybeSingle();
  if (full && !(r as { already?: boolean }).already) {
    const { notifyOrderReturned } = await import("@/lib/store/notify");
    await notifyOrderReturned(full as { id: string; reference: string; user_id: string; product_name: string; price_cents: number }, "Your order was reviewed by our team.");
  }
  return { ok: true, status: out.status ?? (action === "refund" ? "refunded" : "failed") };
}
