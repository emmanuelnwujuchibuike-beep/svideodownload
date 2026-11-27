import { NextResponse } from "next/server";
import { z } from "zod";

import { getAdminUser } from "@/lib/admin/guard";
import { personRefFrom } from "@/lib/admin/person-ref";
import { banPerson, unbanPerson } from "@/lib/security/person-bans";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/admin/person/ban { user | visitor, reason? } — ban a member or an anonymous visitor by every device,
 * fingerprint and address-with-browser they were seen with (and suspend the account); DELETE lifts it
 * (owner, 2026-11-27 — lib/security/person-bans.ts). Admin-gated like every admin route.
 */
const banSchema = z.object({ user: z.string().optional(), visitor: z.string().optional(), reason: z.string().trim().max(500).optional() }).strict();
const liftSchema = z.object({ user: z.string().optional(), visitor: z.string().optional() }).strict();
const noStore = { "Cache-Control": "private, no-store" };

async function body(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = banSchema.safeParse(await body(request));
  const ref = parsed.success ? personRefFrom(parsed.data) : null;
  if (!parsed.success || !ref) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  if (ref.kind === "user" && ref.id === admin.id) return NextResponse.json({ error: "You can't ban yourself." }, { status: 409 });
  const res = await banPerson(ref, admin.id, parsed.data.reason || null);
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status, headers: noStore });
  return NextResponse.json({ ok: true, rows: res.rows }, { headers: noStore });
}

export async function DELETE(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const parsed = liftSchema.safeParse(await body(request));
  const ref = parsed.success ? personRefFrom(parsed.data) : null;
  if (!ref) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const res = await unbanPerson(ref, admin.id);
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status, headers: noStore });
  return NextResponse.json({ ok: true }, { headers: noStore });
}
