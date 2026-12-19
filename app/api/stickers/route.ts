import { NextResponse } from "next/server";
import { z } from "zod";

import { isStickerId } from "@/lib/social/stickers";
import { videoStickerUuid } from "@/lib/social/video-stickers";
import { loadVideoStickers, videoStickerUsable } from "@/lib/social/video-stickers-server";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** GET /api/stickers — the signed-in member's saved sticker ids. */
export async function GET(request: Request) {
  // cookie on the website, Bearer in the native app
  const { supabase, user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ saved: [], video: [] });

  try {
    const { data } = await supabase
      .from("user_stickers")
      .select("sticker")
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });
    const saved = ((data ?? []) as { sticker: string }[]).map((r) => r.sticker);
    // 0303: the clips behind the saved video stickers (newest first, the library's order)
    const clips = await loadVideoStickers(saved);
    return NextResponse.json(
      { saved: saved.filter((id) => !videoStickerUuid(id) || clips.has(id)), video: saved.map((id) => clips.get(id)).filter(Boolean) },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    return NextResponse.json({ saved: [], video: [] });
  }
}

const schema = z.object({ sticker: z.string().max(40) });

/** POST /api/stickers — save a sticker to your collection. */
export async function POST(request: Request) {
  // cookie on the website, Bearer in the native app
  const { supabase, user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  // an emoji sticker, or a video sticker that exists and is not hidden — anyone's (saving from a comment)
  if (!parsed.success || !(isStickerId(parsed.data.sticker) || (videoStickerUuid(parsed.data.sticker) && (await videoStickerUsable(parsed.data.sticker))))) {
    return NextResponse.json({ error: "Unknown sticker." }, { status: 400 });
  }

  const { error } = await supabase
    .from("user_stickers")
    .upsert({ user_id: user.id, sticker: parsed.data.sticker }, { onConflict: "user_id,sticker", ignoreDuplicates: true });
  if (error) return NextResponse.json({ error: "Couldn't save sticker." }, { status: 500 });
  return NextResponse.json({ ok: true });
}

/** DELETE /api/stickers?sticker=id — remove a saved sticker. */
export async function DELETE(request: Request) {
  // cookie on the website, Bearer in the native app
  const { supabase, user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  const sticker = new URL(request.url).searchParams.get("sticker") ?? "";
  if (!sticker) return NextResponse.json({ error: "Missing sticker." }, { status: 400 });

  const { error } = await supabase.from("user_stickers").delete().eq("user_id", user.id).eq("sticker", sticker);
  if (error) return NextResponse.json({ error: "Couldn't remove sticker." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
