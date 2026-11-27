import { NextResponse } from "next/server";

import { getAdminUser } from "@/lib/admin/guard";
import { fetchPerson } from "@/lib/admin/person";
import { personRefFrom } from "@/lib/admin/person-ref";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/admin/person?user=<uuid>|visitor=<id>&hours=168 — one person, signed in or anonymous: devices, network
 * addresses, network, location, visits and how long they lasted, pages and what was done on each, the timeline, and
 * whether they are banned (owner, 2026-11-27 — lib/admin/person.ts). Fetched once when a person is opened; never polled.
 */
export async function GET(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  const params = new URL(request.url).searchParams;
  const ref = personRefFrom({ user: params.get("user"), visitor: params.get("visitor") });
  if (!ref) return NextResponse.json({ error: "Bad person id" }, { status: 400 });
  const hoursRaw = Number(params.get("hours"));
  const profile = await fetchPerson(ref, Number.isFinite(hoursRaw) && hoursRaw > 0 ? hoursRaw : undefined);
  return NextResponse.json(profile, { headers: { "Cache-Control": "no-store" } });
}
