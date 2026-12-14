import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminApi } from "@/lib/admin/require-admin";
import { listFundings, recordFunding, reviewFunding } from "@/lib/store/fundings";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/admin/store/fundings — every recorded supplier top-up, newest first. */
export async function GET() {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  return NextResponse.json({ fundings: await listFundings() }, { headers: { "cache-control": "private, no-store" } });
}

const recordSchema = z
  .object({
    supplierId: z.enum(["aphrogift", "dtone"]),
    amountMinor: z.coerce.number().int().positive().max(1e13),
    currency: z.string().regex(/^[A-Za-z]{3}$/),
    fundingReference: z.string().trim().min(3).max(120),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

/** POST (multipart) — record a supplier top-up with its reference and, optionally, its evidence file. */
export async function POST(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "Expected a form." }, { status: 400 });
  const evidence = form.get("evidence");
  const fields = Object.fromEntries([...form.entries()].filter(([k, v]) => k !== "evidence" && typeof v === "string"));
  const parsed = recordSchema.safeParse(fields);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const r = await recordFunding({ ...parsed.data, note: parsed.data.note || null, evidence: evidence instanceof File && evidence.size > 0 ? evidence : null, adminId: gate.user.id });
  return r.ok ? NextResponse.json(r) : NextResponse.json({ error: r.error }, { status: 400 });
}

/** PATCH (multipart) — id + action: evidence (with a file), verify, or reject. */
export async function PATCH(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const form = await request.formData().catch(() => null);
  const id = form?.get("id");
  const action = form?.get("action");
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id) || (action !== "evidence" && action !== "verify" && action !== "reject")) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const file = form?.get("evidence");
  if (action === "evidence" && !(file instanceof File)) return NextResponse.json({ error: "Attach a file." }, { status: 400 });
  const r = await reviewFunding(id, action === "evidence" ? { kind: "evidence", file: file as File } : { kind: action }, gate.user.id);
  return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: 400 });
}
