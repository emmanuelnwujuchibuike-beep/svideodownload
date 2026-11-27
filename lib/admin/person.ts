import "server-only";

import { featureOf } from "@/lib/analytics/features";
import { createAdminClient } from "@/lib/supabase/admin";
import { paginatedSelect } from "@/lib/supabase/paginate";

import { eventLabel } from "./activity-format";
import { pagesOf, sessionsOf, type PageSummary, type SessionSummary } from "./person-rollup";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  ONE PERSON — signed in or anonymous — EVERYTHING THE ADMIN ASKED TO SEE
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-11-27: "show all details, device IP for banning just like how the app ratings banning does, time
 * spent on the app before going off, interaction of each page, all device ID and IP, and location, network and all
 * device details, and live activity should also have same details and banning for all users including anonymous."
 *
 *   devices    visitor_devices (0329): every device id, fingerprint, network address, browser, network line and
 *              device details the person was seen with, with first/last seen and how often
 *   sessions   each visit: when, how long (person-rollup.ts says how that is measured), which pages
 *   pages      each page: views, visible time, other recorded events on it
 *   timeline   the raw events, newest first
 *   ban        whether an admin ban made from these pages is active
 *
 * A person is a MEMBER (user id — every visitor id they used is folded in) or a VISITOR (an analytics visitor id —
 * the anonymous side; if that visitor ever signed in, the member is named).
 */

export type PersonRef = { kind: "user"; id: string } | { kind: "visitor"; id: string };

export interface PersonDevice {
  visitorId: string;
  deviceId: string | null;
  fingerprint: string | null;
  ip: string | null;
  userAgent: string | null;
  network: Record<string, unknown> | null;
  details: Record<string, unknown> | null;
  country: string | null;
  region: string | null;
  city: string | null;
  firstSeen: string;
  lastSeen: string;
  seenCount: number;
}

export interface PersonEvent {
  eventId: string;
  type: string;
  label: string;
  feature: string | null;
  at: string;
  path: string | null;
  sessionId: string;
  visitorId: string;
  properties: Record<string, unknown> | null;
}

export interface PersonProfile {
  ref: PersonRef;
  windowHours: number;
  member: { id: string; handle: string | null; displayName: string | null; avatarUrl: string | null; isAdmin: boolean; isSuspended: boolean } | null;
  visitorIds: string[];
  location: { country: string | null; region: string | null; city: string | null } | null;
  client: { device: string | null; browser: string | null; os: string | null } | null;
  devices: PersonDevice[];
  /** False until migration 0329 is applied — the screen says so instead of showing "no devices". */
  devicesReady: boolean;
  sessions: SessionSummary[];
  pages: PageSummary[];
  totals: { events: number; sessions: number; pageViews: number; downloads: number; timeMs: number; firstSeen: string | null; lastSeen: string | null };
  timeline: PersonEvent[];
  ban: { active: boolean; since: string | null; reason: string | null };
  /** The window held more events than one read returns. */
  partial: boolean;
}

interface Row {
  event_id: string;
  visitor_id: string;
  user_id: string | null;
  session_id: string;
  event_type: string;
  received_at: string;
  path: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  device: string | null;
  browser: string | null;
  os: string | null;
  feature: string | null;
  properties: Record<string, unknown> | null;
}

const SELECT = "event_id,visitor_id,user_id,session_id,event_type,received_at,path,country,region,city,device,browser,os,feature,properties";
const DEVICE_SELECT = "visitor_id,device_id,fingerprint,ip,user_agent,network,details,country,region,city,first_seen,last_seen,seen_count";
const MAX_HOURS = 24 * 30;
const EVENT_CAP = 5_000;
const TIMELINE = 300;

export const subjectOf = (ref: PersonRef): string => `${ref.kind}:${ref.id}`;

function clampHours(h: number | undefined, fallback: number): number {
  if (!Number.isFinite(h) || !h || h <= 0) return fallback;
  return Math.min(Math.round(h), MAX_HOURS);
}

type Db = ReturnType<typeof createAdminClient>;

/** The visitor ids a member used (from their events, then their devices). */
async function visitorIdsOfUser(db: Db, userId: string, since: string): Promise<string[]> {
  const ids = new Set<string>();
  const { data: ev } = await db.from("analytics_events").select("visitor_id").eq("user_id", userId).gte("received_at", since).limit(1000);
  for (const r of (ev ?? []) as { visitor_id: string }[]) ids.add(r.visitor_id);
  const { data: dv } = await db.from("visitor_devices").select("visitor_id").eq("user_id", userId).limit(200);
  for (const r of (dv ?? []) as { visitor_id: string }[]) ids.add(r.visitor_id);
  return [...ids].slice(0, 100);
}

/** The devices behind a person. `ready` is false while 0329 is not applied. */
export async function devicesOf(db: Db, ref: PersonRef, visitorIds: readonly string[]): Promise<{ devices: PersonDevice[]; ready: boolean }> {
  const q = db.from("visitor_devices").select(DEVICE_SELECT).order("last_seen", { ascending: false }).limit(100);
  const { data, error } =
    ref.kind === "user"
      ? visitorIds.length
        ? await q.or(`user_id.eq.${ref.id},visitor_id.in.(${visitorIds.map((v) => `"${v.replace(/"/g, "")}"`).join(",")})`)
        : await q.eq("user_id", ref.id)
      : await q.eq("visitor_id", ref.id);
  if (error) return { devices: [], ready: !/visitor_devices|does not exist|schema cache/i.test(error.message) };
  const devices = ((data ?? []) as Record<string, unknown>[]).map((d) => ({
    visitorId: String(d.visitor_id),
    deviceId: (d.device_id as string | null) ?? null,
    fingerprint: (d.fingerprint as string | null) ?? null,
    ip: (d.ip as string | null) ?? null,
    userAgent: (d.user_agent as string | null) ?? null,
    network: (d.network as Record<string, unknown> | null) ?? null,
    details: (d.details as Record<string, unknown> | null) ?? null,
    country: (d.country as string | null) ?? null,
    region: (d.region as string | null) ?? null,
    city: (d.city as string | null) ?? null,
    firstSeen: String(d.first_seen),
    lastSeen: String(d.last_seen),
    seenCount: Number(d.seen_count) || 1,
  }));
  return { devices, ready: true };
}

export async function activeBan(db: Db, ref: PersonRef): Promise<PersonProfile["ban"]> {
  const { data, error } = await db.from("app_bans").select("created_at, reason").eq("subject", subjectOf(ref)).is("lifted_at", null).order("created_at", { ascending: true }).limit(1);
  if (error || !data?.length) return { active: false, since: null, reason: null };
  const r = data[0] as { created_at: string; reason: string | null };
  return { active: true, since: r.created_at, reason: r.reason };
}

export async function fetchPerson(ref: PersonRef, windowHours?: number): Promise<PersonProfile> {
  const hours = clampHours(windowHours, 24 * 7);
  const since = new Date(Date.now() - hours * 3_600_000).toISOString();
  const db = createAdminClient();

  const visitorIds = ref.kind === "user" ? await visitorIdsOfUser(db, ref.id, since) : [ref.id];
  const { rows, capped, error } = await paginatedSelect<Row>(
    (from, to) => {
      const q = db.from("analytics_events").select(SELECT).gte("received_at", since).order("received_at", { ascending: false }).range(from, to);
      return ref.kind === "user" ? q.eq("user_id", ref.id) : q.eq("visitor_id", ref.id);
    },
    EVENT_CAP,
  );

  // the member this is (a user), or the member a visitor turned out to be
  const memberId = ref.kind === "user" ? ref.id : (rows.find((r) => r.user_id)?.user_id ?? null);
  const [devicesRes, profileRes, ban] = await Promise.all([
    devicesOf(db, ref, visitorIds),
    memberId ? db.from("profiles").select("id,handle,display_name,avatar_url,is_admin,role,is_suspended").eq("id", memberId).maybeSingle() : Promise.resolve({ data: null }),
    activeBan(db, ref),
  ]);
  const p = profileRes.data as { id: string; handle: string | null; display_name: string | null; avatar_url: string | null; is_admin: boolean | null; role: string | null; is_suspended: boolean | null } | null;

  const geo = rows.find((r) => r.country);
  const client = rows.find((r) => r.device || r.browser);
  const sessions = sessionsOf(rows);
  return {
    ref,
    windowHours: hours,
    member: p ? { id: p.id, handle: p.handle, displayName: p.display_name, avatarUrl: p.avatar_url, isAdmin: !!p.is_admin || p.role === "admin", isSuspended: !!p.is_suspended } : null,
    visitorIds,
    location: geo ? { country: geo.country, region: geo.region, city: geo.city } : null,
    client: client ? { device: client.device, browser: client.browser, os: client.os } : null,
    devices: devicesRes.devices,
    devicesReady: devicesRes.ready,
    sessions,
    pages: pagesOf(rows),
    totals: {
      events: rows.length,
      sessions: sessions.length,
      pageViews: rows.filter((r) => r.event_type === "page_view").length,
      // one download is counted once, when it is requested — never every lifecycle event
      downloads: rows.filter((r) => r.event_type === "download_requested").length,
      timeMs: sessions.reduce((n, s) => n + s.durationMs, 0),
      firstSeen: rows.at(-1)?.received_at ?? null,
      lastSeen: rows[0]?.received_at ?? null,
    },
    timeline: rows.slice(0, TIMELINE).map((r) => ({
      eventId: r.event_id,
      type: r.event_type,
      label: eventLabel(r.event_type),
      feature: r.feature ?? featureOf(r.event_type),
      at: r.received_at,
      path: r.path,
      sessionId: r.session_id,
      visitorId: r.visitor_id,
      properties: r.properties && Object.keys(r.properties).length ? r.properties : null,
    })),
    ban,
    partial: capped || !!error,
  };
}

/* ─────────────────────── everyone, anonymous included (live activity) ─────────────────────── */

export interface VisitorRow {
  visitorId: string;
  /** Set when this visitor was signed in at any point in the window. */
  userId: string | null;
  handle: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  lastSeen: string;
  events: number;
  sessions: number;
  pageViews: number;
  downloads: number;
  lastPath: string | null;
  device: string | null;
  browser: string | null;
  os: string | null;
  country: string | null;
  city: string | null;
  /** The newest network address this visitor was seen with (0329). */
  ip: string | null;
  network: string | null;
  banned: boolean;
}

export interface VisitorRoster {
  visitors: VisitorRow[];
  windowHours: number;
  partial: boolean;
  devicesReady: boolean;
}

const ROSTER_CAP = 20_000;
const ROSTER_SELECT = "visitor_id,user_id,session_id,event_type,received_at,path,country,city,device,browser,os";

/** Every visitor in the window, signed in or not, newest first. */
export async function fetchVisitors(windowHours?: number): Promise<VisitorRoster> {
  const hours = clampHours(windowHours, 1);
  const since = new Date(Date.now() - hours * 3_600_000).toISOString();
  const db = createAdminClient();
  const { rows, capped, error } = await paginatedSelect<Omit<Row, "event_id" | "region" | "feature" | "properties">>(
    (from, to) => db.from("analytics_events").select(ROSTER_SELECT).eq("is_bot", false).gte("received_at", since).order("received_at", { ascending: false }).range(from, to),
    ROSTER_CAP,
  );

  const by = new Map<string, { rows: typeof rows; sessions: Set<string> }>();
  for (const r of rows) {
    const e = by.get(r.visitor_id) ?? { rows: [], sessions: new Set<string>() };
    e.rows.push(r);
    e.sessions.add(r.session_id);
    by.set(r.visitor_id, e);
  }
  const ids = [...by.keys()].slice(0, 500);
  const userIds = [...new Set(ids.map((id) => by.get(id)!.rows.find((r) => r.user_id)?.user_id).filter((u): u is string => !!u))];

  const [devRes, profRes, banRes] = await Promise.all([
    ids.length ? db.from("visitor_devices").select("visitor_id, ip, network, last_seen").in("visitor_id", ids).order("last_seen", { ascending: false }).limit(2000) : Promise.resolve({ data: [], error: null }),
    userIds.length ? db.from("profiles").select("id,handle,display_name,avatar_url").in("id", userIds) : Promise.resolve({ data: [] }),
    db.from("app_bans").select("subject").is("lifted_at", null).not("subject", "is", null).limit(5000),
  ]);
  const latestDevice = new Map<string, { ip: string | null; network: Record<string, unknown> | null }>();
  for (const d of (devRes.data ?? []) as { visitor_id: string; ip: string | null; network: Record<string, unknown> | null }[]) {
    if (!latestDevice.has(d.visitor_id)) latestDevice.set(d.visitor_id, { ip: d.ip, network: d.network });
  }
  const profiles = new Map(((profRes.data ?? []) as { id: string; handle: string | null; display_name: string | null; avatar_url: string | null }[]).map((p) => [p.id, p]));
  const bannedSubjects = new Set(((banRes.data ?? []) as { subject: string }[]).map((b) => b.subject));

  const visitors = ids.map((id) => {
    const e = by.get(id)!;
    const latest = e.rows[0]!;
    const userId = e.rows.find((r) => r.user_id)?.user_id ?? null;
    const prof = userId ? profiles.get(userId) : undefined;
    const dev = latestDevice.get(id);
    const withDevice = e.rows.find((r) => r.device || r.browser);
    const withGeo = e.rows.find((r) => r.country);
    const net = dev?.network;
    return {
      visitorId: id,
      userId,
      handle: prof?.handle ?? null,
      displayName: prof?.display_name ?? null,
      avatarUrl: prof?.avatar_url ?? null,
      lastSeen: latest.received_at,
      events: e.rows.length,
      sessions: e.sessions.size,
      pageViews: e.rows.filter((r) => r.event_type === "page_view").length,
      downloads: e.rows.filter((r) => r.event_type === "download_requested").length,
      lastPath: e.rows.find((r) => r.path)?.path ?? null,
      device: withDevice?.device ?? null,
      browser: withDevice?.browser ?? null,
      os: withDevice?.os ?? null,
      country: withGeo?.country ?? null,
      city: withGeo?.city ?? null,
      ip: dev?.ip ?? null,
      network: net ? [net.type, net.effectiveType].filter((v) => typeof v === "string" && v).join(" · ") || null : null,
      banned: bannedSubjects.has(`visitor:${id}`) || (userId ? bannedSubjects.has(`user:${userId}`) : false),
    };
  });
  return { visitors, windowHours: hours, partial: capped || !!error, devicesReady: !devRes.error };
}
