import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminApi } from "@/lib/admin/require-admin";
import { setCounterSettings } from "@/lib/downloads/public-count";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * PATCH /api/admin/downloads-counter { sample } — the test switch of the download count under the paste box
 * (lib/downloads/public-count.ts): on, the page shows ×10 labelled "Sample total"; off, the real total. Rebuilds the
 * landing and the Download page so the change shows on the next request.
 */
const schema = z.object({ sample: z.boolean() }).strict();

export async function PATCH(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  try {
    const value = await setCounterSettings(parsed.data);
    console.info("[admin/downloads-counter] saved", { by: gate.user.id, sample: value.sample });
    revalidatePath("/", "layout");
    return NextResponse.json({ ok: true, ...value });
  } catch (e) {
    console.error("[admin/downloads-counter] save failed", { error: String(e).slice(0, 200) });
    return NextResponse.json({ error: "Couldn't save that. Nothing changed." }, { status: 503 });
  }
}
