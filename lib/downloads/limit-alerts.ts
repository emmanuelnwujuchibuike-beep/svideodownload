import "server-only";

import { createHash } from "node:crypto";

import { limitHitTitle } from "@/lib/admin/activity-format";
import { parseDevice } from "@/lib/auth/device-label";
import { alertEmailHtml, sendAdminEmail } from "@/lib/notify";
import { sendPushToUser } from "@/lib/push/web-push";
import { resolveAdminUserIds } from "@/lib/support/chat";
import { createAdminClient } from "@/lib/supabase/admin";

/*
  ── A FREE VISITOR HIT A DOWNLOAD LIMIT (owner 2026-12-01: "the admin live activity to show full details of the user when
  they hit the daily or weekly limit while downloading — who, when, where, the link they tried to download, times retried,
  device information and all — and the admin push notification") ───────────────────────────────────────────────────────

  · Every refusal is an event (`download_limit_hit`) in Admin → Live activity (Downloads). Tapping the row opens the detail
    sheet, which prints every field below (activity-detail.tsx renders the whole payload; the link is clickable):
      WHO    — member name / @handle / email / plan / account created, or "guest" + the device id
      WHEN   — the row's own time, plus the time on the person's device clock (their time zone)
      WHERE  — country used for the limit (device time zone first), the IP's country, region, city, VPN suspected, IP
      WHAT   — the full link, which limit (day / week / guest sign-in) and the number allowed
      RETRY  — which attempt this is today (1 = the first refusal, 2 = the first retry …)
      DEVICE — phone/browser (from the user agent), model, OS version, screen, memory, cores, GPU, languages, installed
               app or browser, the device id and fingerprint, and the raw user agent
  · TITLE (owner 2026-12-01): "<name or email> hit daily limit" / "… hit weekly limit" — in Live activity, the push and
    the email alike; never "upgrade prompt" (the upgrade card on the result already says that).
  · Admins get a PUSH and an EMAIL with the same essentials — once per person (member, or guest device) per limit per UTC day, so a
    member retrying never floods the phone; the retries show in Live activity. The lock is a row in admin_alerts.
  · Never on the download's path: called after the response, never throws.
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
  /** the device id the client sent */
  device?: string | null;
  /** the device's fingerprint */
  fingerprint?: string | null;
  /** WHERE, from the request (lib/geo/limit-region + visitor-location) */
  ipCountry?: string | null;
  region?: string | null;
  city?: string | null;
  vpnSuspected?: boolean;
  timeZone?: string | null;
  ip?: string | null;
  userAgent?: string | null;
}

type Db = ReturnType<typeof createAdminClient>;

/** Values in the alert email are visitor-supplied (names, links): escaped, never HTML. */
function esc(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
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

function personKey(hit: LimitHit): string {
  return hit.userId ?? `g:${createHash("sha256").update(hit.device || hit.fingerprint || "unknown").digest("base64url").slice(0, 16)}`;
}

/** The person's own clock, e.g. "Tue 1 Dec, 14:32 (Africa/Lagos)" — null when the zone is unknown. */
function localTime(zone: string | null | undefined, at: Date): string | null {
  if (!zone) return null;
  try {
    const t = new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(at);
    return `${t} (${zone})`;
  } catch {
    return null;
  }
}

/** Earlier refusals today for this person and limit → which attempt this one is. */
async function attemptToday(db: Db, who: string, period: string, dayStart: string): Promise<number | null> {
  try {
    const { count, error } = await db
      .from("events")
      .select("id", { count: "exact", head: true })
      .eq("type", "download_limit_hit")
      .gte("created_at", dayStart)
      .contains("metadata", { who, period });
    return error || count === null ? null : count + 1;
  } catch {
    return null;
  }
}

interface Member {
  name: string;
  handle: string | null;
  email: string | null;
  joined: string | null;
}

async function memberOf(db: Db, userId: string): Promise<Member> {
  const [{ data }, auth] = await Promise.all([
    db.from("profiles").select("handle, display_name").eq("id", userId).maybeSingle(),
    db.auth?.admin?.getUserById ? db.auth.admin.getUserById(userId).catch(() => null) : Promise.resolve(null),
  ]);
  const p = data as { handle?: string | null; display_name?: string | null } | null;
  let name = p?.display_name || (p?.handle ? `@${p.handle}` : "A member");
  if (p?.display_name && p?.handle) name = `${p.display_name} (@${p.handle})`;
  const u = (auth as { data?: { user?: { email?: string | null; created_at?: string | null } | null } } | null)?.data?.user ?? null;
  return { name, handle: p?.handle ?? null, email: u?.email ?? null, joined: u?.created_at ?? null };
}

/** The device's own report (model, screen, memory …) from its latest visit, when it has one. */
async function deviceRecord(db: Db, device: string | null | undefined): Promise<{ details: Record<string, unknown> | null; network: Record<string, unknown> | null } | null> {
  if (!device) return null;
  try {
    const { data } = await db.from("visitor_devices").select("details, network").eq("device_id", device).order("last_seen", { ascending: false }).limit(1).maybeSingle();
    const r = data as { details?: Record<string, unknown> | null; network?: Record<string, unknown> | null } | null;
    return r ? { details: r.details ?? null, network: r.network ?? null } : null;
  } catch {
    return null;
  }
}

function deviceSummary(ua: string | null | undefined, d: Record<string, unknown> | null): string {
  const parsed = parseDevice(ua ?? null).label;
  const model = typeof d?.model === "string" && d.model ? d.model : null;
  const os = typeof d?.platform === "string" && d.platform ? `${d.platform}${typeof d.platformVersion === "string" && d.platformVersion ? ` ${d.platformVersion}` : ""}` : null;
  const app = d?.standalone === true ? "installed app" : d ? "browser" : null;
  return [model, parsed, os && !parsed.includes(String(d?.platform)) ? os : null, app].filter(Boolean).join(" · ");
}

export async function recordLimitHit(hit: LimitHit): Promise<void> {
  try {
    const db = createAdminClient();
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    const who = personKey(hit);
    const audience = hit.userId ? "member" : "guest";

    const [attempt, member, dev] = await Promise.all([
      attemptToday(db, who, hit.period, `${day}T00:00:00.000Z`),
      hit.userId ? memberOf(db, hit.userId).catch(() => null) : Promise.resolve(null),
      deviceRecord(db, hit.device),
    ]);
    const details = dev?.details ?? null;
    const device = deviceSummary(hit.userAgent, details);
    const deviceTime = localTime(hit.timeZone ?? (typeof details?.timeZone === "string" ? details.timeZone : null), now);
    const which = hit.period === "week" ? "weekly limit" : hit.period === "sign_in" ? "guest download — asked to sign in" : "daily limit";

    // Live activity — the row and its detail sheet (every key here is printed there)
    const metadata = {
        // what
        period: hit.period,
        limit_name: which,
        limit: hit.limit,
        link: shortLink(hit.link),
        full_link: hit.link ? hit.link.slice(0, 1000) : null,
        attempt_today: attempt,
        // who
        audience,
        who,
        plan: hit.plan,
        member: member?.name ?? null,
        email: member?.email ?? null,
        account_created: member?.joined ?? null,
        shared: !!hit.shared,
        // when
        device_time: deviceTime,
        // where
        country: hit.country || null,
        ip_country: hit.ipCountry || null,
        region: hit.region || null,
        city: hit.city || null,
        vpn_suspected: !!hit.vpnSuspected,
        time_zone: hit.timeZone || null,
        ip: hit.ip || null,
        // device
        device: device || null,
        device_id: hit.device || null,
        fingerprint: hit.fingerprint || null,
        user_agent: hit.userAgent ? hit.userAgent.slice(0, 400) : null,
        device_details: details,
        network: dev?.network ?? null,
    };
    await db.from("events").insert({ type: "download_limit_hit", user_id: hit.userId, metadata });
    const title = limitHitTitle(metadata);

    // the push — once per person, per limit, per UTC day
    const key = `download_limit:${hit.period}:${who}:${day}`;
    const { error } = await db.from("admin_alerts").insert({ key, kind: "download_limit_hit", subject: title.slice(0, 200) });
    if (error) return; // already pushed today (or the table is unavailable)

    const name = member ? `${member.name}${member.email ? ` · ${member.email}` : ""}` : "A guest";
    const place = [hit.city, hit.region, hit.country || null].filter(Boolean).join(", ");
    const body = [
      `${name} · ${hit.plan === "free" ? "Free" : hit.plan} · ${which}${hit.limit !== null ? ` (${hit.limit})` : ""}`,
      hit.shared ? "Shared with another account on this phone" : null,
      shortLink(hit.link),
      [place || null, hit.vpnSuspected ? `VPN suspected (IP in ${hit.ipCountry})` : null].filter(Boolean).join(" · ") || null,
      [device || null, deviceTime ? `their time ${deviceTime}` : null].filter(Boolean).join(" · ") || null,
    ]
      .filter(Boolean)
      .join("\n");
    const admins = await resolveAdminUserIds().catch(() => [] as string[]);
    const rows: { label: string; value: string }[] = [
      ["Who", member ? member.name : "Guest (not signed in)"],
      ["Email", member?.email ?? null],
      ["Plan", hit.plan],
      ["Limit", `${which}${hit.limit !== null ? ` (${hit.limit})` : ""}`],
      ["Attempt today", attempt !== null ? String(attempt) : null],
      ["When (UTC)", now.toISOString().replace("T", " ").slice(0, 16)],
      ["Their time", deviceTime],
      ["Where", place || null],
      ["IP country", hit.ipCountry ? `${hit.ipCountry}${hit.vpnSuspected ? " (VPN suspected)" : ""}` : null],
      ["IP", hit.ip ?? null],
      ["Device", device || null],
      ["Link", hit.link ? hit.link.slice(0, 300) : null],
      ["Same phone", hit.shared ? "Shared with another account on this phone" : null],
    ]
      .filter((r): r is [string, string] => !!r[1])
      .map(([label, value]) => ({ label: esc(label), value: esc(value) }));
    await Promise.allSettled([
      ...admins.map((id) => sendPushToUser(id, { title, body, url: "/admin#activity", tag: key })),
      sendAdminEmail(title, alertEmailHtml({ heading: esc(title), intro: "A download was refused by a limit. Every retry is in Admin → Live activity.", rows })),
    ]);
  } catch {
    /* an alert must never touch a download */
  }
}
