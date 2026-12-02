import { after, NextResponse } from "next/server";

import { getAdminUser } from "@/lib/admin/guard";
import { imageSizeOf } from "@/lib/media/image-size";
import { makeThumbnail } from "@/lib/media/thumbnail";
import { warmWallpaperImage } from "@/lib/wallpapers-warm";
import { wallpaperTitle } from "@/lib/wallpaper-title";
import { createAdminClient } from "@/lib/supabase/admin";
import { isWallpaperAccess } from "@/lib/wallpapers-limits";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** the most wallpapers one "mark selected" may change (the library is read 1000 at a time) */
const MAX_BULK = 1000;

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Wallpapers are full-resolution images; the default body limit is too small.
export const maxDuration = 60;

/**
 * Admin wallpaper management.
 *
 * POST (multipart) — upload one or more images into the public `wallpapers`
 *   bucket and publish a row for each. Multi-file on purpose: an operator
 *   curating a set is uploading ten at a time, not one.
 * PATCH  — retitle, recategorise, reorder, or hide/publish a wallpaper.
 * DELETE — remove a wallpaper and its object.
 *
 * Everything is behind `getAdminUser`. Uploads go through the service role, so
 * they land outside the `members/<uid>/` folder that member shares are confined
 * to, and the storage RLS policies never come into it.
 */

/** The short edge below which a wallpaper can't look sharp on a phone (1080×1920 and up is the target). */
const LOW_RES_SHORT_EDGE = 1080;
const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);
const MAX_BYTES = 50 * 1024 * 1024; // matches lib/wallpapers-upload WALLPAPER_MAX_BYTES (4K stays 4K)

function bad(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function POST(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return bad("Not authorised.", 403);

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return bad("Expected a file upload.");
  }

  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  if (files.length === 0) return bad("No images selected.");

  const category = (form.get("category") as string | null)?.trim() || "Abstract";
  // An operator-supplied name for this batch. With one file it IS the name;
  // with several it becomes "Name 1", "Name 2", … so a batch upload still ends
  // up with real names instead of camera filenames.
  const batchName = (form.get("name") as string | null)?.trim().slice(0, 120) || "";
  const db = createAdminClient();
  const created: string[] = [];
  const warm: string[] = [];
  const failed: string[] = [];
  const lowRes: string[] = [];
  let index = 0;

  for (const file of files) {
    if (!ALLOWED.has(file.type)) {
      failed.push(`${file.name}: unsupported type`);
      continue;
    }
    if (file.size > MAX_BYTES) {
      failed.push(`${file.name}: over 50 MB`);
      continue;
    }

    const ext = file.type.split("/")[1]?.replace("jpeg", "jpg") ?? "jpg";
    const key = `curated/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

    try {
      const { error: upErr } = await db.storage.from("wallpapers").upload(key, file, {
        contentType: file.type,
        cacheControl: "31536000",
        upsert: false,
      });
      if (upErr) {
        failed.push(`${file.name}: ${upErr.message}`);
        continue;
      }
      const { data: pub } = db.storage.from("wallpapers").getPublicUrl(key);

      index += 1;
      const title = wallpaperTitle({
        batchName,
        batchSize: files.length,
        index,
        filename: file.name,
        category,
      });

      /*
        Measured from the header bytes we are already holding — never asked for,
        never assumed. This is what the "4K · Ultra HD" badge is derived from,
        and a file whose header we can't parse stores nulls and shows no badge
        rather than a flattering guess. Costs a 32-byte read; cannot fail the
        upload.
      */
      const size = await imageSizeOf(file);

      /*
        A real small copy for the grid, deck and reels-viewer thumbnail — see
        `lib/media/thumbnail.ts`. Best-effort: a failure here (or the object
        upload below failing) leaves `thumb_url` null, and `toWallpaper` already
        falls back to the full image, which is exactly today's behaviour.
      */
      let thumbUrl: string | null = null;
      const thumb = await makeThumbnail(new Uint8Array(await file.arrayBuffer()));
      if (thumb) {
        const thumbKey = `curated/thumbs/${key.slice("curated/".length).replace(/\.[^.]+$/, "")}.${thumb.ext}`;
        const { error: thumbErr } = await db.storage.from("wallpapers").upload(thumbKey, thumb.buffer, {
          contentType: thumb.contentType,
          cacheControl: "31536000",
          upsert: false,
        });
        if (!thumbErr) {
          thumbUrl = db.storage.from("wallpapers").getPublicUrl(thumbKey).data.publicUrl;
        }
      }

      const { error: rowErr } = await db.from("wallpapers").insert({
        title,
        category,
        image_url: pub.publicUrl,
        thumb_url: thumbUrl,
        bytes: file.size,
        width: size?.width ?? null,
        height: size?.height ?? null,
        status: "published",
        source: "admin",
        uploaded_by: admin.id,
      });
      if (rowErr) {
        // Don't leave an orphaned object behind if the row didn't land.
        await db.storage.from("wallpapers").remove([key]);
        failed.push(`${file.name}: ${rowErr.message}`);
        continue;
      }
      created.push(title);
      warm.push(pub.publicUrl);
      // 2026-10-24: too small to look sharp on a phone (1080×1920 is the floor for a Pro wallpaper) — stored, but the admin is told
      if (size && Math.min(size.width, size.height) < LOW_RES_SHORT_EDGE) lowRes.push(`${title} (${size.width}×${size.height})`);
    } catch (e) {
      failed.push(`${file.name}: ${e instanceof Error ? e.message : "failed"}`);
    }
  }

  // 2026-10-09 landing speed test: the newest wallpaper is the landing LCP — warm its optimized variants now, not on a visitor's phone
  if (warm.length) after(() => Promise.all(warm.map(warmWallpaperImage)));
  return NextResponse.json({ ok: true, created: created.length, failed, lowRes });
}

export async function PATCH(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return bad("Not authorised.", 403);

  let body: {
    id?: string;
    /** 0336: several at once — with `access` only (the Wallpapers page's "select and mark") */
    ids?: string[];
    access?: string;
    title?: string;
    category?: string;
    status?: string;
    sortOrder?: number;
    viewsBoost?: number;
    likesBoost?: number;
    savesBoost?: number;
  };
  try {
    body = await request.json();
  } catch {
    return bad("Malformed request.");
  }
  /*
    🔴 WHO MAY DOWNLOAD IT, FOR MANY AT ONCE (0336 — owner, 2026-12-02: "admin can mark and select multiple to be only downloaded
    by pro users above"). { ids, access } sets Free / Pro / the 4K rule on every selected wallpaper, existing ones included.
  */
  if (Array.isArray(body.ids)) {
    if (!isWallpaperAccess(body.access)) return bad("Choose Free, Pro or Auto.");
    const ids = [...new Set(body.ids.filter((x): x is string => typeof x === "string" && UUID.test(x)))].slice(0, MAX_BULK);
    if (!ids.length) return bad("Select at least one wallpaper.");
    const { data, error } = await createAdminClient().from("wallpapers").update({ access: body.access }).in("id", ids).select("id");
    if (error) return bad(/access/.test(error.message) ? "Free / Pro choices need the latest database update (0336)." : error.message, error.message.includes("access") ? 503 : 500);
    return NextResponse.json({ ok: true, updated: (data ?? []).length });
  }
  if (!body.id) return bad("Missing wallpaper.");


  const patch: Record<string, unknown> = {};
  if (typeof body.title === "string") patch.title = body.title.trim().slice(0, 120) || "Wallpaper";
  if (typeof body.category === "string") patch.category = body.category.trim().slice(0, 40) || "Abstract";
  if (body.status === "published" || body.status === "hidden") patch.status = body.status;
  if (typeof body.sortOrder === "number") patch.sort_order = Math.trunc(body.sortOrder);
  if (isWallpaperAccess(body.access)) patch.access = body.access;

  // Engagement adjustments (0108). These are SIGNED and land in their own
  // columns — the trigger-maintained real counters are never written here, so
  // an adjustment can always be undone by setting it back to 0, and the real
  // number stays recoverable. Bounded so a typo can't set a nine-digit count.
  const BOOST_LIMIT = 10_000_000;
  const boost = (v: unknown): number | undefined =>
    typeof v === "number" && Number.isFinite(v)
      ? Math.max(-BOOST_LIMIT, Math.min(BOOST_LIMIT, Math.trunc(v)))
      : undefined;
  const adjustments: Record<string, unknown> = {};
  const views = boost(body.viewsBoost);
  const likes = boost(body.likesBoost);
  const saves = boost(body.savesBoost);
  if (views !== undefined) adjustments.views_boost = views;
  if (likes !== undefined) adjustments.likes_boost = likes;
  if (saves !== undefined) adjustments.saves_boost = saves;

  if (Object.keys(patch).length === 0 && Object.keys(adjustments).length === 0) return bad("Nothing to change.");

  const db = createAdminClient();
  if (Object.keys(patch).length > 0) {
    const { error } = await db.from("wallpapers").update(patch).eq("id", body.id);
    if (error) return bad(error.message, 500);
  }
  if (Object.keys(adjustments).length > 0) {
    const { error } = await db.from("wallpapers").update(adjustments).eq("id", body.id);
    // Separated so a missing 0108 can't fail a rename, and reported honestly
    // rather than swallowed — an operator who nudged a count must not be told
    // it saved when the column isn't there.
    if (error) {
      return bad("Engagement adjustments need the latest database update (0108).", 503);
    }
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return bad("Not authorised.", 403);

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return bad("Missing wallpaper.");

  const db = createAdminClient();
  try {
    const { data } = await db.from("wallpapers").select("image_url").eq("id", id).maybeSingle();
    const { error } = await db.from("wallpapers").delete().eq("id", id);
    if (error) return bad(error.message, 500);

    // Best-effort object cleanup: derive the key back out of the public URL.
    const url = data?.image_url as string | undefined;
    const marker = "/wallpapers/";
    if (url?.includes(marker)) {
      const key = decodeURIComponent(url.slice(url.lastIndexOf(marker) + marker.length));
      await db.storage.from("wallpapers").remove([key]);
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return bad(e instanceof Error ? e.message : "Failed.", 500);
  }
}
