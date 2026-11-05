import { NextResponse } from "next/server";

import { requireAdminApi } from "@/lib/admin/require-admin";
import { hasR2, putR2 } from "@/lib/storage/r2";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/admin/notification-campaigns/image — multipart `file`: the campaign email's picture, chosen from the
 * admin's phone or computer (owner, 2026-11-05: "uploading from phone or any device storage like Wallpaper upload,
 * not URL"). Re-encoded with sharp (EXIF stripped, no file stored as uploaded) to a 760 px-wide JPEG — the email shows
 * it at 380 px, so 2x for sharp phones, and JPEG because every mail client shows it. Stored in the PUBLIC R2 bucket,
 * which is one of the two hosts the email renderer accepts (lib/email/resend.ts allowedImage); a Supabase storage URL
 * would be silently dropped from the email.
 */
const ALLOWED = new Set(["image/png", "image/webp", "image/jpeg", "image/gif", "image/heic", "image/heif", "image/avif"]);
const MAX_BYTES = 15 * 1024 * 1024;
const WIDTH = 760;

const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

export async function POST(request: Request) {
  const gate = await requireAdminApi();
  if (!gate.ok) return gate.response;
  if (!hasR2) return bad("Image storage is not configured.", 503);
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return bad("Expected an image upload.");
  }
  const file = form.get("file");
  if (!(file instanceof File)) return bad("No image selected.");
  if (file.type && !ALLOWED.has(file.type)) return bad("Use a JPEG, PNG, WebP, HEIC or GIF image.");
  if (file.size > MAX_BYTES) return bad("That image is over 15 MB.");

  let out: Buffer;
  try {
    const sharp = (await import("sharp")).default;
    out = await sharp(Buffer.from(await file.arrayBuffer()), { pages: 1 })
      .rotate()
      .resize({ width: WIDTH, withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 82, mozjpeg: true })
      .toBuffer();
  } catch {
    return bad("That image could not be read. Try another file.", 422);
  }

  try {
    const key = `campaign-images/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
    const url = await putR2(key, out, "image/jpeg");
    return NextResponse.json({ ok: true, url });
  } catch {
    return bad("Couldn't store the image. Try again.", 502);
  }
}
