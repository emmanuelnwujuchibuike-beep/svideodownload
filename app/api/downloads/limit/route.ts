import { NextResponse } from "next/server";

import { freeLimitHit } from "@/lib/downloads/free-limit-hit";
import { deviceParam } from "@/lib/downloads/guest-pass";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/*
  Is this signed-in FREE member already at their daily or weekly download limit? (owner 2026-12-01: "during a limit the
  download button still pressed and showed an ad for 3 seconds before the modal — it should show the limit immediately,
  and load a few seconds after landing on accounts at their limit".) Read-only: it counts nothing and spends nothing —
  the download route is still what enforces. Pro / Business and anyone signed out answer { limited: false } (a guest's
  allowance is held on the device, lib/downloads/guest-gate.ts). Called at most once a few minutes per device.
*/
type Answer = { limited: false } | { limited: true; period: "day" | "week" };

const reply = (a: Answer) => NextResponse.json(a, { headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request) {
  if (!(request.headers.get("cookie") ?? "").includes("-auth-token")) return reply({ limited: false });
  let userId: string | null = null;
  try {
    const { data } = await (await createClient()).auth.getUser();
    userId = data.user?.id ?? null;
  } catch {
    userId = null;
  }
  if (!userId) return reply({ limited: false });
  // the same counters as the preview and the download: the account, and the phone when the page names it (?d=&f=)
  const q = new URL(request.url).searchParams;
  const period = await freeLimitHit({ request, userId, device: deviceParam(q.get("d")), fingerprint: q.get("f")?.slice(0, 128) || null });
  if (period) return reply({ limited: true, period });
  return reply({ limited: false });
}
