import { NextResponse } from "next/server";

import { getAdminUser } from "@/lib/admin/guard";
import { fetchSiteComparison } from "@/lib/admin/site-comparison";

export const dynamic = "force-dynamic";

/** Admin → Activity → Download sites: frenzsave.com vs download.frenzsave.com (+ ad.), 1h / 6h / 12h / 24h. */
export async function GET() {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ ok: false, error: "Not authorised." }, { status: 403 });
  try {
    return NextResponse.json({ ok: true, ...(await fetchSiteComparison()) });
  } catch {
    return NextResponse.json({ ok: false, error: "Couldn't read the figures. Try again." }, { status: 500 });
  }
}
