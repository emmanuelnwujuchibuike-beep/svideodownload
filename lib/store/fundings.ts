import "server-only";

import { randomUUID } from "node:crypto";

import type { SupplierId } from "@/lib/store/config";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Supplier top-ups an admin records (owner spec Phase 9). Initially every top-up is an admin-approved manual
 * replenishment made OUTSIDE FrenzSave (never a Bachs payout to a supplier account unless Bachs approved it).
 *
 *   recorded  entered by an admin — a claim, not a proven balance
 *   verified  evidence attached (private bucket store-evidence) and confirmed by an admin — the database refuses
 *             "verified" without evidence (store_supplier_fundings_verify_chk)
 *   rejected  the admin found it wrong
 *
 * No funding amount is ever added to a supplier balance: the balance is the supplier API's reading, full stop.
 */
export const EVIDENCE_BUCKET = "store-evidence";
const EVIDENCE_TYPES: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "application/pdf": "pdf" };
export const EVIDENCE_MAX_BYTES = 10 * 1024 * 1024;

export interface FundingRow {
  id: string;
  supplierId: string;
  amountMinor: number;
  currency: string;
  fundingReference: string;
  hasEvidence: boolean;
  note: string | null;
  status: "recorded" | "verified" | "rejected";
  createdAt: string;
  verifiedAt: string | null;
}

export async function listFundings(limit = 200): Promise<FundingRow[]> {
  const { data } = await createAdminClient().from("store_supplier_fundings").select("id, supplier_id, amount_minor, currency, funding_reference, evidence_path, note, status, created_at, verified_at").order("created_at", { ascending: false }).limit(Math.min(500, limit));
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    supplierId: String(r.supplier_id),
    amountMinor: Number(r.amount_minor),
    currency: String(r.currency),
    fundingReference: String(r.funding_reference),
    hasEvidence: !!r.evidence_path,
    note: (r.note as string | null) ?? null,
    status: r.status as FundingRow["status"],
    createdAt: String(r.created_at),
    verifiedAt: (r.verified_at as string | null) ?? null,
  }));
}

async function storeEvidence(supplierId: string, file: File): Promise<string | { error: string }> {
  const ext = EVIDENCE_TYPES[file.type];
  if (!ext) return { error: "Evidence must be a PNG, JPEG, WebP image or a PDF." };
  if (file.size <= 0 || file.size > EVIDENCE_MAX_BYTES) return { error: "Evidence must be under 10 MB." };
  const path = `${supplierId}/${new Date().toISOString().slice(0, 10)}/${randomUUID()}.${ext}`;
  const { error } = await createAdminClient().storage.from(EVIDENCE_BUCKET).upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false });
  return error ? { error: "The evidence could not be stored." } : path;
}

export async function recordFunding(input: { supplierId: SupplierId; amountMinor: number; currency: string; fundingReference: string; note: string | null; evidence: File | null; adminId: string }): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  let evidencePath: string | null = null;
  if (input.evidence) {
    const r = await storeEvidence(input.supplierId, input.evidence);
    if (typeof r !== "string") return { ok: false, error: r.error };
    evidencePath = r;
  }
  const db = createAdminClient();
  const { data, error } = await db
    .from("store_supplier_fundings")
    .insert({ supplier_id: input.supplierId, amount_minor: input.amountMinor, currency: input.currency.toUpperCase(), funding_reference: input.fundingReference, note: input.note, evidence_path: evidencePath, status: "recorded", recorded_by: input.adminId })
    .select("id")
    .single();
  if (error) return { ok: false, error: error.code === "23505" ? "That funding reference is already recorded for this supplier." : "Couldn't record that." };
  await db.from("financial_audit_log").insert({ action: "store_supplier_funding_recorded", target_type: "store_supplier", target_id: input.supplierId, reference: input.fundingReference, actor_id: input.adminId, details: { amount_minor: input.amountMinor, currency: input.currency, evidence: !!evidencePath } });
  return { ok: true, id: String((data as { id: string }).id) };
}

/** Attach evidence to a recorded top-up, verify it, or reject it. */
export async function reviewFunding(id: string, action: { kind: "evidence"; file: File } | { kind: "verify" } | { kind: "reject" }, adminId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const db = createAdminClient();
  const { data } = await db.from("store_supplier_fundings").select("id, supplier_id, status, evidence_path, funding_reference").eq("id", id).maybeSingle();
  const f = data as { id: string; supplier_id: string; status: string; evidence_path: string | null; funding_reference: string } | null;
  if (!f) return { ok: false, error: "Not found." };
  if (f.status !== "recorded") return { ok: false, error: `This top-up is already ${f.status}.` };
  let patch: Record<string, unknown>;
  if (action.kind === "evidence") {
    if (f.evidence_path) return { ok: false, error: "Evidence is already attached." };
    const r = await storeEvidence(f.supplier_id, action.file);
    if (typeof r !== "string") return { ok: false, error: r.error };
    patch = { evidence_path: r };
  } else if (action.kind === "verify") {
    if (!f.evidence_path) return { ok: false, error: "Attach evidence before verifying a top-up." };
    patch = { status: "verified", verified_by: adminId, verified_at: new Date().toISOString() };
  } else {
    patch = { status: "rejected", verified_by: adminId, verified_at: new Date().toISOString() };
  }
  const { error } = await db.from("store_supplier_fundings").update(patch).eq("id", id).eq("status", "recorded");
  if (error) return { ok: false, error: "Couldn't save that." };
  await db.from("financial_audit_log").insert({ action: `store_supplier_funding_${action.kind}`, target_type: "store_supplier", target_id: f.supplier_id, reference: f.funding_reference, actor_id: adminId, details: { funding: id } });
  return { ok: true };
}

/** A short-lived link for an admin to open the evidence. */
export async function evidenceUrl(id: string): Promise<string | null> {
  const db = createAdminClient();
  const { data } = await db.from("store_supplier_fundings").select("evidence_path").eq("id", id).maybeSingle();
  const path = (data as { evidence_path?: string | null } | null)?.evidence_path;
  if (!path) return null;
  const { data: s } = await db.storage.from(EVIDENCE_BUCKET).createSignedUrl(path, 300);
  return s?.signedUrl ?? null;
}
