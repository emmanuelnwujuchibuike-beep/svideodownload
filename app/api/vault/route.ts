import { NextResponse } from "next/server";
import { z } from "zod";

import { headPrivate, presignPrivateGet } from "@/lib/storage/r2";
import { createClient } from "@/lib/supabase/server";
import { privateUnlocked, privateVaultKeys } from "@/lib/private-history/server";
import { deleteVaultItems, purgeVault, vaultEnabled, vaultKey } from "@/lib/vault/vault";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The signed-in member's download vault (lib/vault/vault.ts).
 *
 * GET    /api/vault?url&formatId&kind → { url } — a 10-minute private link to their kept copy of that download, or
 *        404 when there is none (History then falls back to the original link, as before). Only ever their OWN key:
 *        the key is built from the verified user id, never taken from the request.
 * DELETE /api/vault { items: [{ url, formatId, kind }] } | { all: true } — their Remove / Clear history.
 *
 * 🔴 PRIVATE HISTORY (0354): a private item's copy is answered ONLY with a live unlock session (otherwise the same
 * 404 as "not kept", so a locked browser learns nothing), and neither Remove nor Clear history here ever deletes one —
 * only the private item's own Delete (POST /api/history/private) does.
 */

async function memberId(): Promise<string | null> {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    return user?.id ?? null;
  } catch {
    return null;
  }
}

const item = z.object({ url: z.string().min(1).max(4096), formatId: z.string().min(1).max(256), kind: z.string().min(1).max(16) });
const noStore = { "Cache-Control": "no-store" };

export async function GET(request: Request) {
  if (!vaultEnabled()) return NextResponse.json({ error: "Not kept." }, { status: 404, headers: noStore });
  const sp = new URL(request.url).searchParams;
  const parsed = item.safeParse({ url: sp.get("url"), formatId: sp.get("formatId"), kind: sp.get("kind") });
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400, headers: noStore });
  const uid = await memberId();
  if (!uid) return NextResponse.json({ error: "Sign in required." }, { status: 401, headers: noStore });
  const key = vaultKey(uid, parsed.data.url, parsed.data.formatId, parsed.data.kind);
  const priv = await privateVaultKeys(uid);
  if (!priv) return NextResponse.json({ error: "Not kept." }, { status: 404, headers: noStore }); // can't tell: fail closed
  if (priv.has(key) && !(await privateUnlocked(uid))) return NextResponse.json({ error: "Not kept." }, { status: 404, headers: noStore });
  const kept = await headPrivate(key);
  if (!kept || kept.size <= 0) return NextResponse.json({ error: "Not kept." }, { status: 404, headers: noStore });
  return NextResponse.json({ url: await presignPrivateGet(key, 600), size: kept.size, contentType: kept.contentType }, { headers: noStore });
}

const del = z.union([z.object({ all: z.literal(true) }).strict(), z.object({ items: z.array(item).min(1).max(500) }).strict()]);

export async function DELETE(request: Request) {
  const parsed = del.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400, headers: noStore });
  const uid = await memberId();
  if (!uid) return NextResponse.json({ error: "Sign in required." }, { status: 401, headers: noStore });
  if (!vaultEnabled()) return NextResponse.json({ ok: true, removed: 0 }, { headers: noStore });
  const priv = await privateVaultKeys(uid);
  if (!priv) return NextResponse.json({ error: "Couldn't remove the kept copies. Try again." }, { status: 503, headers: noStore });
  try {
    if ("all" in parsed.data) return NextResponse.json({ ok: true, removed: await purgeVault(uid, priv) }, { headers: noStore });
    const items = parsed.data.items.filter((it) => !priv.has(vaultKey(uid, it.url, it.formatId, it.kind)));
    await deleteVaultItems(uid, items);
    return NextResponse.json({ ok: true, removed: items.length }, { headers: noStore });
  } catch (e) {
    console.error("[vault] delete failed", { error: e instanceof Error ? e.message.slice(0, 200) : "unknown" });
    return NextResponse.json({ error: "Couldn't remove the kept copies. Try again." }, { status: 503, headers: noStore });
  }
}
