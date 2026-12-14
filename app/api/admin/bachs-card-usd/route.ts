import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminApi } from "@/lib/admin/require-admin";
import { setCardUsdSwitch } from "@/lib/bachs/card-usd-switch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** PATCH /api/admin/bachs-card-usd { on } — show or hide "Pay by card in USD" on the payment sheet (lib/bachs/card-usd-switch.ts). */
const schema = z.object({ on: z.boolean() }).strict();

export async function PATCH(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  try {
    const on = await setCardUsdSwitch(parsed.data.on);
    console.info("[admin/bachs-card-usd] saved", { by: gate.user.id, on });
    return NextResponse.json({ ok: true, on });
  } catch (e) {
    console.error("[admin/bachs-card-usd] save failed", { error: String(e).slice(0, 200) });
    return NextResponse.json({ error: "Couldn't save that. Nothing changed." }, { status: 503 });
  }
}
