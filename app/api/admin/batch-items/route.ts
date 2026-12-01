import { NextResponse } from "next/server";

import { getAdminUser } from "@/lib/admin/guard";
import { getBatchItemCaps, saveBatchItemCaps, validateBatchItemCaps } from "@/lib/downloads/batch-items-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* Admin → Batch limits: items one download may take at once, for Free, Pro and Business (owner 2026-12-01). */
export async function GET() {
  if (!(await getAdminUser())) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return NextResponse.json(await getBatchItemCaps());
}

export async function POST(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const body = await request.json().catch(() => null);
  const checked = validateBatchItemCaps(body);
  if (!checked.ok) return NextResponse.json({ error: checked.errors.join(" ") }, { status: 400 });
  try {
    await saveBatchItemCaps(checked.value, admin.id);
    return NextResponse.json({ ok: true, caps: checked.value });
  } catch {
    return NextResponse.json({ error: "Couldn't save. Nothing changed." }, { status: 500 });
  }
}
