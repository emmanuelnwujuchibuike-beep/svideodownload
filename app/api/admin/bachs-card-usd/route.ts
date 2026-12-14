import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminApi } from "@/lib/admin/require-admin";
import { CARD_USD_FEE_MAX_CENTS, saveCardUsd } from "@/lib/bachs/card-usd-switch";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** PATCH /api/admin/bachs-card-usd { on?, feeCents? } — show or hide "Pay by card in USD", and set its card fee (lib/bachs/card-usd-switch.ts). */
const schema = z
  .object({ on: z.boolean().optional(), feeCents: z.number().int().min(0).max(CARD_USD_FEE_MAX_CENTS).optional() })
  .strict()
  .refine((v) => v.on !== undefined || v.feeCents !== undefined);

export async function PATCH(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  try {
    const saved = await saveCardUsd(parsed.data);
    console.info("[admin/bachs-card-usd] saved", { by: gate.user.id, ...saved });
    return NextResponse.json({ ok: true, ...saved });
  } catch (e) {
    console.error("[admin/bachs-card-usd] save failed", { error: String(e).slice(0, 200) });
    return NextResponse.json({ error: "Couldn't save that. Nothing changed." }, { status: 503 });
  }
}
