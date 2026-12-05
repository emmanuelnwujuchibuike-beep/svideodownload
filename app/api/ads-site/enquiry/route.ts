import { createHash } from "node:crypto";

import { NextResponse } from "next/server";

import { ENQUIRIES_PER_HOUR, enquiryRow, enquirySchema, looksAutomated } from "@/lib/ads-site/enquiry";
import { requestIp } from "@/lib/security/app-bans";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/ads-site/enquiry — a managed-campaign application or a business enquiry from ad.frenzsave.com (0340).
 *
 * Validated by the same schema the form uses; spam is turned away three ways: the hidden honeypot field, a form sent
 * faster than a person can fill it, and at most ENQUIRIES_PER_HOUR sends an hour from one network address (counted on
 * a salted hash — the address itself is never stored). An automated send is answered "ok" and dropped, so a script
 * learns nothing. Written with the service key; the table is closed to the browser (RLS, no grants).
 */
export async function POST(request: Request) {
  // a form on our own pages only: a cross-site POST has an Origin that isn't ours
  const origin = request.headers.get("origin");
  if (origin) {
    let host = "";
    try {
      host = new URL(origin).host;
    } catch {
      /* unreadable → refused below */
    }
    const self = request.headers.get("host") ?? "";
    if (!host || (host !== self && !/(^|\.)frenzsave\.com$/i.test(host))) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  }

  const parsed = enquirySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return NextResponse.json({ error: issue?.message ?? "Check the form and try again.", field: issue?.path[0] ?? null }, { status: 400 });
  }
  if (looksAutomated(parsed.data)) return NextResponse.json({ ok: true });

  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return NextResponse.json({ error: "Sending isn't available right now. Please email us instead." }, { status: 503 });
  }
  const ip = requestIp(request.headers);
  const ipHash = ip ? createHash("sha256").update(`frenzsave-ad-enquiry|${ip}`).digest("hex") : null;
  const db = createAdminClient();
  try {
    if (ipHash) {
      const since = new Date(Date.now() - 3_600_000).toISOString();
      const { count } = await db.from("ad_enquiries").select("id", { count: "exact", head: true }).eq("ip_hash", ipHash).gte("created_at", since);
      if ((count ?? 0) >= ENQUIRIES_PER_HOUR) return NextResponse.json({ error: "Too many messages from this connection. Please try again in an hour." }, { status: 429 });
    }
    const { error } = await db.from("ad_enquiries").insert(enquiryRow(parsed.data, ipHash));
    if (error) throw error;
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[ads-site/enquiry] save failed", { error: String((e as { message?: string })?.message ?? e).slice(0, 200) });
    return NextResponse.json({ error: "We couldn't send that just now. Please try again in a minute." }, { status: 503 });
  }
}
