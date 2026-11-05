import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { campaignByKey } from "@/lib/notifications/campaigns/registry";
import { safeInternalHref } from "@/lib/notifications/destinations";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Click tracking for engagement EMAILS (Phase 3, 2026-11-03) — `notification_campaign_sends.clicked_at` (0322).
 *
 * The email's button points at /api/n/<send id>.<signature> instead of the page itself. That link carries ONE
 * thing: which ledger row it belongs to, signed with a server key (HMAC-SHA256, truncated to 128 bits). The
 * route checks the signature, stamps `clicked_at` the first time only, and redirects to the page the SERVER
 * derives for that row — from the campaign registry and the row's own `ref` — never to anything in the request.
 * So the link cannot be turned into an open redirect, a forged link cannot stamp anyone's row, and nothing in it
 * names a member, an address or a conversation.
 *
 * Pushes are NOT routed through it: a push's link is also the Notification Center row's link, and sending the
 * in-app card through a redirect would turn an in-app tap into a full page load. Push opens stay uncounted
 * (see the Phase 3 report) rather than slower.
 *
 * The key: EMAIL_CLICK_SECRET when set (≥ 32 characters), else derived from the service-role key — the same
 * arrangement as the unsubscribe token (lib/email/consent.ts), under its own label so the two never collide.
 */

const SEND_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{22})$/;

function clickKey(): Buffer | null {
  const own = process.env.EMAIL_CLICK_SECRET;
  if (own && own.length >= 32) return Buffer.from(own, "utf8");
  const base = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return base ? createHash("sha256").update(`frenz-click-key-v1:${base}`, "utf8").digest() : null;
}

function sign(sendId: string, key: Buffer): string {
  return createHmac("sha256", key).update(`frenz-click-v1:${sendId.toLowerCase()}`, "utf8").digest().subarray(0, 16).toString("base64url");
}

/** The in-app path an email button uses for this send, or null (no key / not a send id) — the caller then links the page directly. */
export function clickPath(sendId: string): string | null {
  const key = clickKey();
  if (!key || !SEND_ID.test(sendId)) return null;
  return `/api/n/${sendId.toLowerCase()}.${sign(sendId, key)}`;
}

/** The send id a token names, if its signature is right. Constant-time comparison; anything malformed is null. */
export function verifyClickToken(token: unknown): string | null {
  if (typeof token !== "string") return null;
  const m = TOKEN.exec(token);
  const key = clickKey();
  if (!m || !key || !SEND_ID.test(m[1]!)) return null;
  const want = Buffer.from(sign(m[1]!, key), "utf8");
  const got = Buffer.from(m[2]!, "utf8");
  return want.length === got.length && timingSafeEqual(want, got) ? m[1]!.toLowerCase() : null;
}

type Db = ReturnType<typeof createAdminClient>;

/**
 * Where a send's click lands: the chat for a chat reminder (the secret thread for a secret chat), else the
 * campaign's own email link. Always an in-app path — anything else falls back to /home.
 */
export async function destinationFor(db: Db, row: { campaign_key: string; ref: string }): Promise<string> {
  const def = campaignByKey(row.campaign_key);
  if (!def) return "/home";
  let path = def.copy.email.ctaPath;
  if (def.kind === "chat_reminder" && SEND_ID.test(row.ref)) {
    const { data } = await db.from("conversations").select("type").eq("id", row.ref).maybeSingle();
    const type = (data as { type?: string } | null)?.type;
    path = type === "secret" ? `/messages/secret/${row.ref}` : `/messages/${row.ref}`;
  }
  const safe = safeInternalHref(path);
  return safe && safe.startsWith("/") && !safe.startsWith("//") && !safe.startsWith("/api/") ? safe : "/home";
}

/**
 * Record a click and say where to go. The first click stamps `clicked_at` (compare-and-set on NULL, so a second
 * click or a mail scanner's prefetch never moves it); every valid click redirects. A bad token goes home.
 */
export async function recordClick(token: unknown, db: Db = createAdminClient(), now = new Date()): Promise<{ to: string; recorded: boolean }> {
  const id = verifyClickToken(token);
  if (!id) return { to: "/", recorded: false };
  const { data, error } = await db.from("notification_campaign_sends").select("id, campaign_key, ref, clicked_at").eq("id", id).maybeSingle();
  const row = data as { id: string; campaign_key: string; ref: string; clicked_at: string | null } | null;
  if (error || !row) return { to: "/", recorded: false };
  let recorded = false;
  if (!row.clicked_at) {
    const { data: hit } = await db.from("notification_campaign_sends").update({ clicked_at: now.toISOString() }).eq("id", id).is("clicked_at", null).select("id");
    recorded = ((hit ?? []) as unknown[]).length > 0;
  }
  return { to: await destinationFor(db, row), recorded };
}
