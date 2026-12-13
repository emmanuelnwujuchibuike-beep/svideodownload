import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { z } from "zod";

import { getAdminUser } from "@/lib/admin/guard";
import {
  HERO_POSTER_MAX_BYTES,
  HERO_POSTER_TYPES,
  HERO_SOURCE_MAX_BYTES,
  HERO_SOURCE_PREFIX,
  HERO_SOURCE_SUPABASE_MAX_BYTES,
  HERO_SOURCE_TYPES,
  HERO_VIDEO_MAX_BYTES,
  HERO_VIDEO_PREFIX,
  HERO_VIDEO_SLIDES,
  HERO_VIDEO_TYPES,
  getHeroVideos,
  heroSlotLabel,
  normalizeHeroVideos,
  probeMedia,
  setHeroVideos,
  settingsProblem,
} from "@/lib/hero-video/server";
import { recordConfigChange } from "@/lib/platform/config-audit";
import { POST_BUCKET } from "@/lib/storage/buckets";
import { deleteR2, hasR2, presignR2Put, r2KeyOfPublicUrl } from "@/lib/storage/r2";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Admin → Landing → Hero videos (features/admin/hero-videos-editor.tsx). Only an admin reaches it (getAdminUser);
 * visitors never call it — the videos reach them inside the static HTML (lib/hero-video/server.ts).
 *
 * POST { kind: "video" | "poster", contentType, size, backend? } — a signed upload link. The browser sends the file
 *   STRAIGHT to storage (a Vercel function refuses bodies over 4.5 MB, and a 30 s video is tens of MB).
 *   R2 FIRST: every landing visitor streams these files, and R2 has no egress charge. SUPABASE STORAGE AS THE FALLBACK
 *   (owner, 2026-12-04: "the storage can also be supabase as fallback incase r2 is full or something") — when R2 is not
 *   configured, cannot sign, or the editor's PUT to R2 failed (it then asks again with backend "supabase"). The public
 *   `post-media` bucket (0014: public, 100 MB, MP4/WebM/WebP/JPEG/PNG) under hero-videos/, through a server-signed
 *   upload. ⚠️ Supabase bills egress, so a video served from there costs per view — the editor says which store a file
 *   landed in. Nothing is live until Save.
 * PUT  { enabled, slides } — every link is PROBED (a 4 kB range read: a real video/image, byte ranges for iPhones, not
 *   a web page), then stored, audited, and the static pages are dropped (revalidatePath("/", "layout")) so the next
 *   visitor gets the new hero with no timer running in between. Uploads the new settings no longer use are deleted —
 *   only under hero-videos/, after the save.
 */

const presignSchema = z.object({
  // "source": an original the worker converts (an iPhone's MOV/HEVC — app/api/admin/hero-videos/convert)
  kind: z.enum(["video", "poster", "source"]),
  contentType: z.string().max(100),
  size: z.number().int().positive(),
  backend: z.enum(["r2", "supabase"]).optional(),
});

const slideSchema = z.object({
  kind: z.enum(["video", "image"]).optional(),
  video: z.string().max(2048),
  poster: z.string().max(2048),
  width: z.number().min(0).max(16384),
  height: z.number().min(0).max(16384),
  duration: z.number().min(0).max(3600),
});
// `target` (2026-12-13): "landing" = the landing + /downloads hero, "ai" = the Frenz AI page's own
const saveSchema = z.object({ enabled: z.boolean(), slides: z.array(slideSchema).max(HERO_VIDEO_SLIDES), target: z.enum(["landing", "ai"]).default("landing") });

const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

export async function POST(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return bad("Not authorised.", 403);
  const parsed = presignSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return bad("Malformed request.");
  const { kind, size } = parsed.data;
  const type = parsed.data.contentType.split(";")[0]!.trim().toLowerCase();

  if (kind === "source") {
    if (!(HERO_SOURCE_TYPES as readonly string[]).includes(type)) return bad("Pick a video (MP4, MOV or WebM).");
    if (size > HERO_SOURCE_MAX_BYTES) return bad(`That video is over ${Math.round(HERO_SOURCE_MAX_BYTES / (1024 * 1024))} MB.`);
  } else if (kind === "video") {
    if (!(HERO_VIDEO_TYPES as readonly string[]).includes(type)) return bad("Use an MP4 (H.264) or WebM video.");
    if (size > HERO_VIDEO_MAX_BYTES) return bad(`That video is over ${Math.round(HERO_VIDEO_MAX_BYTES / (1024 * 1024))} MB.`);
  } else {
    if (!(HERO_POSTER_TYPES as readonly string[]).includes(type)) return bad("Use a WebP, JPEG, PNG or AVIF poster.");
    // post-media (the fallback store) takes no AVIF; the editor makes WebP or JPEG posters anyway
    if (type === "image/avif" && (parsed.data.backend === "supabase" || !hasR2)) return bad("Use a WebP, JPEG or PNG poster.");
    if (size > HERO_POSTER_MAX_BYTES) return bad(`That poster is over ${Math.round(HERO_POSTER_MAX_BYTES / 1024)} kB.`);
  }

  const ext = ({ "video/quicktime": "mov", "video/x-m4v": "m4v", "image/jpeg": "jpg" } as Record<string, string>)[type] ?? type.split("/")[1]!;
  const prefix = kind === "source" ? HERO_SOURCE_PREFIX : HERO_VIDEO_PREFIX;
  const key = `${prefix}${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${kind}.${ext}`;
  // post-media (the fallback store) takes up to 100 MB a file (0014)
  const supabaseFits = size <= HERO_SOURCE_SUPABASE_MAX_BYTES;
  if (hasR2 && (parsed.data.backend !== "supabase" || !supabaseFits)) {
    try {
      const { uploadUrl, publicUrl } = await presignR2Put(key);
      return NextResponse.json({ ok: true, backend: "r2", uploadUrl, publicUrl });
    } catch {
      /* R2 can't sign right now — Supabase below */
    }
  }
  if (!supabaseFits) return bad("That original is over 100 MB, which the fallback store can't take. Trim it, or try again when R2 answers.", 413);
  const db = createAdminClient();
  const { data, error } = await db.storage.from(POST_BUCKET).createSignedUploadUrl(key);
  if (error || !data?.signedUrl) return bad("Couldn't start the upload on either store. Try again.", 502);
  return NextResponse.json({
    ok: true,
    backend: "supabase",
    uploadUrl: data.signedUrl.startsWith("http") ? data.signedUrl : `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1${data.signedUrl}`,
    publicUrl: db.storage.from(POST_BUCKET).getPublicUrl(key).data.publicUrl,
  });
}

/** The Supabase `post-media` key of one of OUR fallback uploads, or null. */
function supabaseKeyOf(url: string): string | null {
  const marker = `/storage/v1/object/public/${POST_BUCKET}/`;
  const at = url.indexOf(marker);
  if (at === -1 || !process.env.NEXT_PUBLIC_SUPABASE_URL || !url.startsWith(process.env.NEXT_PUBLIC_SUPABASE_URL)) return null;
  try {
    const key = decodeURIComponent(url.slice(at + marker.length).split("?")[0]!);
    return key.startsWith(HERO_VIDEO_PREFIX) ? key : null;
  } catch {
    return null;
  }
}

export async function PUT(request: Request) {
  const admin = await getAdminUser();
  if (!admin) return bad("Not authorised.", 403);

  const parsed = saveSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return bad("Malformed request.");
  const next = normalizeHeroVideos(parsed.data);
  const problem = settingsProblem(next);
  if (problem) return bad(problem);

  // Every link a visitor would load, checked for real — in parallel, so a save takes one round of checks.
  const checks = next.slides.flatMap((s, i) => [
    ...(s.video ? [probeMedia(s.video, "video").then((r) => (r.ok ? null : `${heroSlotLabel(i)}: ${r.error}`))] : []),
    ...(s.poster ? [probeMedia(s.poster, "poster").then((r) => (r.ok ? null : `${heroSlotLabel(i)}${s.kind === "image" ? "" : " poster"}: ${r.error}`))] : []),
  ]);
  const failed = (await Promise.all(checks)).find((e) => e !== null);
  if (failed) return bad(failed, 422);

  const target = parsed.data.target;
  const other = target === "ai" ? "landing" : "ai";
  const before = await getHeroVideos(target);
  let saved;
  try {
    saved = await setHeroVideos(next, target);
  } catch {
    return bad("Couldn't save. Try again.", 500);
  }
  recordConfigChange({ actorId: admin.id, surface: target === "ai" ? "hero_videos_ai" : "hero_videos", targetId: "settings", action: "settings.update", before, after: saved });

  // the landing, /downloads and both Frenz AI doors, now (every page under the root layout — the landing settings' call)
  revalidatePath("/", "layout");

  // our own uploads nothing points at any more; best-effort and AFTER the save, so a failed delete never costs the save
  const urls = (s: typeof saved) => s.slides.flatMap((x) => [x.video, x.poster]).filter(Boolean);
  // a file the OTHER hero still shows is never deleted (the AI page may borrow the landing's, or reuse an upload)
  const kept = new Set([...urls(saved), ...urls(await getHeroVideos(other))]);
  const dropped = urls(before).filter((u) => !kept.has(u));
  const goneR2 = dropped.map((u) => (hasR2 ? r2KeyOfPublicUrl(u) : null)).filter((k): k is string => !!k && k.startsWith(HERO_VIDEO_PREFIX));
  const goneSupabase = dropped.map(supabaseKeyOf).filter((k): k is string => !!k);
  await Promise.all([
    ...goneR2.map((k) => deleteR2(k).catch(() => false)),
    goneSupabase.length ? createAdminClient().storage.from(POST_BUCKET).remove(goneSupabase).catch(() => undefined) : Promise.resolve(),
  ]);

  return NextResponse.json({ ok: true, settings: saved });
}
