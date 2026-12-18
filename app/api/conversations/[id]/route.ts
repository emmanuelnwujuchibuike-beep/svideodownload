import { NextResponse } from "next/server";
import { z } from "zod";

import {
  CONVERSATION_THEMES,
  getConversation,
  GROUP_TITLE_MAX,
  renameGroup,
  setConversationTheme,
  setConversationWallpaper,
  setDisappearAfterSeconds,
  setGroupAvatar,
  setGroupSendPermission,
} from "@/lib/social/messages";
import { isOwnStorageUrl } from "@/lib/storage/own-url";
import { getRequestSupabase } from "@/lib/supabase/request-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const schema = z.object({
  title: z.string().trim().min(1).max(GROUP_TITLE_MAX).optional(),
  avatarUrl: z.string().url().refine(isOwnStorageUrl, "Upload the photo first.").nullable().optional(),
  onlyAdminsCanSend: z.boolean().optional(),
  /** Disappearing messages (Part 11b) — null/omit-with-explicit-null turns it off. */
  disappearAfterSeconds: z.number().int().positive().nullable().optional(),
  /** Chat Themes (inbox mockup completion) — null turns it off (app default). */
  theme: z.enum(CONVERSATION_THEMES).nullable().optional(),
  /** Chat wallpaper (migration 0073) — null removes the custom background. */
  // only a picture uploaded to our own storage: the other member's phone loads it (lib/storage/own-url.ts)
  wallpaperUrl: z.string().url().refine(isOwnStorageUrl, "Upload the wallpaper first.").nullable().optional(),
});

/**
 * GET /api/conversations/[id] — a chat's shared settings for its options sheet (the native app; the website reads them
 * while rendering the thread): type, the other member, the viewer's role, theme, disappearing messages, wallpaper.
 * Members only (getConversation returns null otherwise). A peek: reading settings never marks messages read.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  // "since now" keeps the message read empty: only the settings are wanted
  const view = await getConversation(id, user.id, new Date().toISOString(), { peek: true });
  if (!view) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const other = view.other ? { id: view.other.id, handle: view.other.handle, displayName: view.other.displayName, avatarUrl: view.other.avatarUrl, isVerified: view.other.isVerified } : null;
  return NextResponse.json(
    {
      id: view.id,
      type: view.type,
      title: view.title,
      avatarUrl: view.avatarUrl,
      other,
      viewerRole: view.viewerRole,
      onlyAdminsCanSend: view.onlyAdminsCanSend,
      disappearAfterSeconds: view.disappearAfterSeconds,
      theme: view.theme,
      wallpaperUrl: view.wallpaperUrl,
    },
    { headers: { "cache-control": "private, no-store" } },
  );
}

/** PATCH /api/conversations/[id] — rename/re-avatar/send-permission a group (owner/admin only). */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return NextResponse.json({ error: "Not found." }, { status: 404 });

  // Website cookie or the native app's Bearer token; the route resolves the member from either.
  const { user } = await getRequestSupabase(request);
  if (!user) return NextResponse.json({ error: "Sign in required." }, { status: 401 });

  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) return NextResponse.json({ error: "Invalid update." }, { status: 400 });
  if (
    parsed.data.title === undefined &&
    parsed.data.avatarUrl === undefined &&
    parsed.data.onlyAdminsCanSend === undefined &&
    parsed.data.disappearAfterSeconds === undefined &&
    parsed.data.theme === undefined &&
    parsed.data.wallpaperUrl === undefined
  ) {
    return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
  }

  if (parsed.data.title !== undefined) {
    const res = await renameGroup(id, user.id, parsed.data.title);
    if (!res.ok) return NextResponse.json({ error: "Couldn't rename the group." }, { status: 403 });
  }
  if (parsed.data.avatarUrl !== undefined) {
    const res = await setGroupAvatar(id, user.id, parsed.data.avatarUrl);
    if (!res.ok) return NextResponse.json({ error: "Couldn't update the group photo." }, { status: 403 });
  }
  if (parsed.data.onlyAdminsCanSend !== undefined) {
    const res = await setGroupSendPermission(id, user.id, parsed.data.onlyAdminsCanSend);
    if (!res.ok) return NextResponse.json({ error: "Couldn't update message permissions." }, { status: 403 });
  }
  if (parsed.data.disappearAfterSeconds !== undefined) {
    const res = await setDisappearAfterSeconds(id, user.id, parsed.data.disappearAfterSeconds);
    if (!res.ok) return NextResponse.json({ error: "Couldn't update disappearing messages." }, { status: 403 });
  }
  if (parsed.data.theme !== undefined) {
    const res = await setConversationTheme(id, user.id, parsed.data.theme);
    if (!res.ok) return NextResponse.json({ error: "Couldn't update the chat theme." }, { status: 403 });
  }
  if (parsed.data.wallpaperUrl !== undefined) {
    const res = await setConversationWallpaper(id, user.id, parsed.data.wallpaperUrl);
    if (!res.ok) return NextResponse.json({ error: "Couldn't update the chat wallpaper." }, { status: 403 });
  }
  return NextResponse.json({ ok: true });
}
