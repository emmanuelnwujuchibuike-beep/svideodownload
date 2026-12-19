import { NextResponse } from "next/server";
import { z } from "zod";

import { requireAdminApi } from "@/lib/admin/require-admin";
import { adminProducts, updateProduct } from "@/lib/store/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/admin/store/products — the whole catalogue with wholesale cost and retail price (admins only). */
export async function GET() {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  return NextResponse.json({ products: await adminProducts() }, { headers: { "cache-control": "private, no-store" } });
}

const schema = z
  .object({
    id: z.string().uuid(),
    name: z.string().trim().min(1).max(120).optional(),
    brand: z.string().trim().max(80).nullable().optional(),
    category: z.enum(["gift_card", "subscription", "gaming", "other"]).optional(),
    // 0362 (Q4): only digital_voucher is sold in the iPhone app, paid with Apple-bought coins
    iosClass: z.enum(["digital_voucher", "telecom", "physical", "review"]).optional(),
    faceValueMinor: z.number().int().positive().max(1e12).nullable().optional(),
    faceCurrency: z.string().regex(/^[A-Za-z]{3}$/).nullable().optional(),
    redemptionCountry: z.string().regex(/^[A-Za-z]{2}$/).nullable().optional(),
    instructions: z.string().max(1000).nullable().optional(),
    priceCents: z.number().int().positive().max(100_000_00).nullable().optional(),
    priceAuto: z.literal(true).optional(),
    enabled: z.boolean().optional(),
    sort: z.number().int().min(-10_000).max(10_000).optional(),
    imageUrl: z.string().url().startsWith("https://").max(500).nullable().optional(),
  })
  .strict();

/** PATCH — edit a product, set its retail price, switch it on or off, or put it back on the automatic price. On needs a price. */
export async function PATCH(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  const { id, ...patch } = parsed.data;
  const r = await updateProduct(id, patch, gate.user.id);
  return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: 400 });
}
