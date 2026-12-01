import "server-only";

import { createHash } from "node:crypto";

import { trackEvent } from "@/lib/analytics/events";
import { sendPushToUser } from "@/lib/push/web-push";
import { resolveAdminUserIds } from "@/lib/support/chat";
import { createAdminClient } from "@/lib/supabase/admin";

/*
  ── A FREE VISITOR HIT A DOWNLOAD LIMIT (owner 2026-12-01: "make admin see in admin live activity when a user hits the
  download limit — who hit, when, the link and other details — also see it in push notification") ─────────────────────

  · Every refusal is an event (`download_limit_hit`) in Admin → Live activity (Downloads): the member (or "guest"), their
    plan, which limit (day / week / guest sign-in), the number allowed, the country, the link, and whether the count was
    shared with another account on the same phone.
  · Admins get a PUSH — once per person (member, or guest device) per limit per UTC day, so a member retrying never
    floods the phone. The lock is a row in admin_alerts (the same once-only table every admin alert uses).
  · Never on the download's path: called after the response, never throws. No IP address is stored, only the link.
*/

export interface LimitHit {
  userId: string | null;
  plan: string;
  period: "day" | "week" | "sign_in";
  limit: number | null;
  link: string | null;
  country: string;
  /** the count was the PHONE's, shared with another free account on it */
  shared?: boolean;
  /** a guest's device id (for the once-per-day push lock only) */
  device?: string | null;
}

function shortLink(link: string | null): string | null {
  if (!link) return null;
  try {
    const u = new URL(link);
    return `${u.hostname.replace(/^www\./, "")}${u.pathname}`.slice(0, 120);
  } catch {
    return link.slice(0, 120);
  }
}

export async function recordLimitHit(hit: LimitHit): Promise<void> {
  try {
    const link = shortLink(hit.link);
    const audience = hit.userId ? "member" : "guest";
    trackEvent("download_limit_hit", {
      userId: hit.userId,
      metadata: { period: hit.period, plan: hit.plan, audience, limit: hit.limit, link, country: hit.country || null, shared: !!hit.shared },
    });

    // once per person, per limit, per UTC day
    const day = new Date().toISOString().slice(0, 10);
    const who = hit.userId ?? `g:${createHash("sha256").update(hit.device || "unknown").digest("base64url").slice(0, 16)}`;
    const key = `download_limit:${hit.period}:${who}:${day}`;
    const db = createAdminClient();
    const { error } = await db.from("admin_alerts").insert({ key, kind: "download_limit_hit", subject: "Download limit reached" });
    if (error) return; // already pushed today (or the table is unavailable)

    let name = "A guest";
    if (hit.userId) {
      const { data } = await db.from("profiles").select("handle, display_name").eq("id", hit.userId).maybeSingle();
      const p = data as { handle?: string | null; display_name?: string | null } | null;
      name = p?.display_name || (p?.handle ? `@${p.handle}` : "A member");
      if (p?.display_name && p?.handle) name = `${p.display_name} (@${p.handle})`;
    }
    const which = hit.period === "week" ? "weekly limit" : hit.period === "sign_in" ? "guest download — asked to sign in" : "daily limit";
    const body = [
      `${name} · ${hit.plan === "free" ? "Free" : hit.plan} · ${which}${hit.limit !== null ? ` (${hit.limit})` : ""}`,
      hit.shared ? "Shared with another account on this phone" : null,
      [hit.country || null, link].filter(Boolean).join(" · ") || null,
    ]
      .filter(Boolean)
      .join("\n");
    const admins = await resolveAdminUserIds().catch(() => [] as string[]);
    await Promise.allSettled(admins.map((id) => sendPushToUser(id, { title: "Download limit reached", body, url: "/admin#activity", tag: key })));
  } catch {
    /* an alert must never touch a download */
  }
}
