import { roundIcon } from "@/lib/media/round-icon";
import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A profile photo is small; anything bigger is not one, and is not read. */
const MAX_BYTES = 8 * 1024 * 1024;
const FETCH_MS = 6000;

/**
 * GET /api/v1/app/avatar-icon?u=<profile id>&v=<version>
 *
 * The member's profile photo as a round PNG for the app's "Me" tab (owner,
 * 2026-12-19: "make users profile avatar to show on the Profile button like
 * WhatsApp"). The system tab bar draws a picture as given — it cannot round
 * one — so the circle is cut here.
 *
 * Drawn with sharp, not next/og (owner, 2026-12-19: "the profile me button is showing blank"): next/og cannot read
 * a WebP photo, and the app's own uploads are WebP, so most faces came back as nothing. sharp reads WebP, JPEG, PNG,
 * AVIF and GIF.
 *
 * The photo's address is read from the profile row, never taken from the
 * request, so this cannot be pointed at another host. A profile photo is
 * already public on the profile page; `v` changes when the photo does, so the
 * picture is cached for a year. No photo, or one that can't be read → 404, and
 * the app keeps its symbol.
 */
export async function GET(request: Request) {
  const u = new URL(request.url).searchParams.get("u") ?? "";
  if (!UUID.test(u)) return notFound();
  let avatar: string | null = null;
  try {
    const { data } = await createAdminClient().from("profiles").select("avatar_url").eq("id", u).maybeSingle();
    avatar = (data?.avatar_url as string | null) ?? null;
  } catch {
    avatar = null;
  }
  if (!avatar || !/^https:\/\//.test(avatar)) return notFound();
  try {
    const res = await fetch(avatar, { signal: AbortSignal.timeout(FETCH_MS) });
    if (!res.ok) return notFound();
    const declared = Number(res.headers.get("content-length") ?? "0");
    if (declared > MAX_BYTES) return notFound();
    const bytes = Buffer.from(await res.arrayBuffer());
    if (!bytes.length || bytes.length > MAX_BYTES) return notFound();
    const body = await roundIcon(bytes);
    return new Response(new Uint8Array(body), {
      headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=31536000, immutable" },
    });
  } catch {
    return notFound();
  }
}

function notFound(): Response {
  // never cached: a photo added a minute later must show
  return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
}
