import { NextResponse } from "next/server";

import { getAdminUser } from "@/lib/admin/guard";
import { getAudienceLimitsView, LIMIT_MAX, saveAudienceLimits, SOURCES_MAX, validateAudienceLimits } from "@/lib/downloads/audience-limits-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/*
  Admin → Download limits and Admin → Batch limits (owner 2026-12-01): anonymous, signed-in and per-country limits.
  GET: what both tabs show. POST: { audience, signedInDownloads?, signedInBatches?, signedInSources? } — validated in full
  (nothing rounded or clamped), saved and audited. Pro / Business limits are not here (Download limits → Plan limits).
*/

export async function GET() {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  return NextResponse.json(await getAudienceLimitsView());
}

const base = (v: unknown, max: number): number | null | undefined => (v === undefined ? undefined : typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max ? v : null);

export async function POST(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const checked = validateAudienceLimits(body?.audience);
  const signedInDownloads = base(body?.signedInDownloads, LIMIT_MAX);
  const signedInBatches = base(body?.signedInBatches, LIMIT_MAX);
  const signedInSources = base(body?.signedInSources, SOURCES_MAX);
  const errors = checked.ok ? [] : [...checked.errors];
  if (signedInDownloads === null) errors.push(`Signed-in downloads per day must be a whole number from 0 to ${LIMIT_MAX}.`);
  if (signedInBatches === null) errors.push(`Signed-in batches per day must be a whole number from 0 to ${LIMIT_MAX}.`);
  if (signedInSources === null || signedInSources === 0) errors.push(`Signed-in sources per batch must be a whole number from 1 to ${SOURCES_MAX}.`);
  if (!checked.ok || errors.length) return NextResponse.json({ error: errors.join(" "), errors }, { status: 400 });
  try {
    await saveAudienceLimits(
      checked.value,
      { signedInDownloads: signedInDownloads ?? undefined, signedInBatches: signedInBatches ?? undefined, signedInSources: signedInSources ?? undefined },
      admin.id,
    );
    return NextResponse.json({ ok: true, view: await getAudienceLimitsView() });
  } catch {
    return NextResponse.json({ error: "Couldn't save the limits. Nothing changed." }, { status: 500 });
  }
}
