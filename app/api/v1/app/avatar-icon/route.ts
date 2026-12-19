import { ImageResponse } from "next/og";
import { createElement } from "react";

import { createAdminClient } from "@/lib/supabase/admin";

export const runtime = "nodejs";

/** 30 pt at @3x: the size iOS draws a tab bar picture. */
const SIZE = 90;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/v1/app/avatar-icon?u=<profile id>&v=<version>
 *
 * The member's profile photo as a round PNG for the app's "Me" tab (owner,
 * 2026-12-19: "make users profile avatar to show on the Profile button like
 * WhatsApp"). The system tab bar draws a picture as given — it cannot round
 * one — so the circle is cut here.
 *
 * The photo's address is read from the profile row, never taken from the
 * request, so this cannot be pointed at another host. A profile photo is
 * already public on the profile page; `v` changes when the photo does, so the
 * picture is cached for a year. No photo → 404, and the app keeps its symbol.
 */
export async function GET(request: Request) {
  const u = new URL(request.url).searchParams.get("u") ?? "";
  if (!UUID.test(u)) return new Response("Not found", { status: 404 });
  let avatar: string | null = null;
  try {
    const { data } = await createAdminClient().from("profiles").select("avatar_url").eq("id", u).maybeSingle();
    avatar = (data?.avatar_url as string | null) ?? null;
  } catch {
    avatar = null;
  }
  if (!avatar || !/^https:\/\//.test(avatar)) return new Response("Not found", { status: 404 });
  try {
    const image = new ImageResponse(
      // next/og draws plain elements (no JSX here: the registry keeps routes in route.ts)
      createElement(
        "div",
        { style: { width: SIZE, height: SIZE, display: "flex" } },
        createElement("img", { src: avatar, width: SIZE, height: SIZE, alt: "", style: { width: SIZE, height: SIZE, borderRadius: SIZE / 2, objectFit: "cover" } }),
      ),
      { width: SIZE, height: SIZE },
    );
    const body = await image.arrayBuffer();
    return new Response(body, {
      headers: { "Content-Type": "image/png", "Cache-Control": "public, max-age=31536000, immutable" },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
