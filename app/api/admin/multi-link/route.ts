import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";

import { getAdminUser } from "@/lib/admin/guard";
import { getMultiLinkSettings, setMultiLinkSettings } from "@/lib/downloads/multi-link";
import { MAX_BATCH_SOURCES } from "@/lib/downloads/multi-link-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/*
  Bounds mirror the admin form's own `min`/`max`, because an HTML input's
  attributes are a hint to a browser, not a constraint on a request. The
  ceilings are deliberately generous — this is an admin choosing a product
  policy, not an untrusted caller — but finite, so a typo in the dashboard
  cannot set a 10,000-source limit that the batch endpoints would then honour.
*/
const schema = z.object({
  enabled: z.boolean(),
  // the batch API's own ceiling (lib/downloads/multi-link-config.ts) — never a hardcoded 20 (owner, 2026-11-27)
  freeSourceLimit: z.number().int().min(1).max(MAX_BATCH_SOURCES).optional(),
  proSourceLimit: z.number().int().min(1).max(MAX_BATCH_SOURCES),
  freeDailyBatches: z.number().int().min(0).max(100).optional(),
  rewardRequired: z.boolean(),
  proSkipsReward: z.boolean(),
  fetchConcurrency: z.number().int().min(1).max(6),
  upsellMessage: z.string().trim().max(200),
});

/** Admin-only: update the Multi-Link Batch Downloader settings (§34). */
export async function POST(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid settings." },
      { status: 400 },
    );
  }

  try {
    /*
      Owner 2026-12-01 ("the UI looks like it has duplicate functions"): free members' batches per day and links per batch
      are set ONLY in Admin → Batch limits (the anonymous / signed-in / country table). This form never changes them —
      the stored values are kept — so the two forms can never overwrite each other.
    */
    const current = await getMultiLinkSettings();
    await setMultiLinkSettings({ ...parsed.data, freeSourceLimit: current.freeSourceLimit, freeDailyBatches: current.freeDailyBatches });
    // the landing, every downloader page and /downloads are static and bake this switch in: drop their cached HTML
    revalidatePath("/", "layout");
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Couldn't save." }, { status: 500 });
  }
}
