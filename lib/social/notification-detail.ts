import "server-only";

import { hrefForNotification } from "@/lib/notifications/destinations";
import { categoryForType, getNotifications, type NotificationCategory, type NotificationType } from "@/lib/platform/notifications-registry";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * ONE notification, whole (owner, 2026-11-27: notifications "just go to the feed page instead of opening the
 * notification in full … so users can read clearly and see details of it"). Read with the service role but ONLY for
 * the signed-in member's own row — the id from the URL is a pointer, never a permission. Opening it marks it read.
 */
export interface NotificationDetail {
  id: string;
  type: NotificationType;
  label: string;
  category: NotificationCategory;
  createdAt: string;
  read: boolean;
  title: string | null;
  body: string | null;
  actor: { handle: string; displayName: string; avatarUrl: string | null } | null;
  postId: string | null;
  conversationId: string | null;
  /** Where "Open …" goes — the page this notification relates to. Null when that would be the notifications list. */
  destination: string | null;
  delivery: string | null;
  deliveryReason: string | null;
}

const FULL = "id, actor_id, type, post_id, conversation_id, read, created_at, data, delivery, delivery_reason";
const BASE = "id, actor_id, type, post_id, conversation_id, read, created_at";

export async function getNotificationDetail(userId: string, id: string): Promise<NotificationDetail | null> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return null;
  const db = createAdminClient();
  let res = await db.from("notifications").select(FULL).eq("id", id).eq("user_id", userId).maybeSingle();
  // a database without 0094/0233's columns still opens the notification, with what it has
  if (res.error) res = await db.from("notifications").select(BASE).eq("id", id).eq("user_id", userId).maybeSingle();
  const row = res.data as {
    id: string;
    actor_id: string | null;
    type: NotificationType;
    post_id: string | null;
    conversation_id: string | null;
    read: boolean;
    created_at: string;
    data?: { title?: string; body?: string; url?: string | null } | null;
    delivery?: string | null;
    delivery_reason?: string | null;
  } | null;
  if (!row) return null;

  const [actorRes] = await Promise.all([
    row.actor_id ? db.from("profiles").select("handle, display_name, avatar_url").eq("id", row.actor_id).maybeSingle() : Promise.resolve({ data: null }),
    // opening it is reading it
    row.read ? Promise.resolve(null) : db.from("notifications").update({ read: true }).eq("id", id).eq("user_id", userId).then(() => null, () => null),
  ]);
  const a = actorRes.data as { handle: string | null; display_name: string | null; avatar_url: string | null } | null;
  const def = getNotifications().find((d) => d.id === row.type);
  const destination = hrefForNotification(row.type, row.data?.url);

  return {
    id: row.id,
    type: row.type,
    label: def?.label ?? row.type.replace(/_/g, " "),
    category: categoryForType(row.type),
    createdAt: row.created_at,
    read: true,
    title: row.data?.title?.trim() || null,
    body: row.data?.body?.trim() || null,
    actor: a?.handle ? { handle: a.handle, displayName: a.display_name || `@${a.handle}`, avatarUrl: a.avatar_url } : null,
    postId: row.post_id,
    conversationId: row.conversation_id,
    destination: destination === "/notifications" ? null : destination,
    delivery: row.delivery ?? null,
    deliveryReason: row.delivery_reason ?? null,
  };
}

/** "Open admin dashboard", "Open devices" — the button names the page it opens. */
export function destinationLabel(href: string): string {
  const path = href.split(/[?#]/)[0] ?? href;
  const known: Record<string, string> = {
    "/admin": "Open admin dashboard",
    "/account/devices": "Open your devices",
    "/account/security": "Open security settings",
    "/account/password": "Open password settings",
    "/account/plan": "Open your plan",
    "/account/appeals": "Open your appeals",
    "/account/analytics": "Open your analytics",
    "/downloads": "Open downloads",
    "/home": "Open Frenz",
    "/": "Open Frenz",
    "/friends": "Open friends",
    "/messages": "Open messages",
    "/wallpapers": "Open wallpapers",
    "/ai": "Open Frenz AI",
    "/ai/usage": "Open AI usage",
    "/explore": "Open Explore",
    "/members": "Open members",
    "/network": "Open your network",
  };
  return known[path] ?? "Open";
}
