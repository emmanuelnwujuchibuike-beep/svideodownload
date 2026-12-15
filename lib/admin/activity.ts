import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";
import { paginatedSelect } from "@/lib/supabase/paginate";

import { pageOnSite, SITE_FOLDERS, SITE_LABELS, siteOfPath } from "@/lib/analytics/site-of-path";
import { DOWNLOAD_KIND, isSiteKind, SITE_ENQUIRY_KIND, SITE_VISIT_KIND } from "./activity-categories";
import { collapseDownloadPairs } from "./activity-dedupe";
import { resolveDownloadStatus } from "./packed-format";
import { eventDetail, eventLabel, limitHitTitle, NOTABLE } from "./activity-format";

/**
 * The admin live-activity reader — the thing behind "notify me on every event".
 *
 * It reads what the app ALREADY records: the unified `events` table (ad clicks,
 * subscribes, upgrade prompts, installs, …) and the `downloads` table, merged newest
 * first. This is honest about the architecture: events are logged, not pushed — so
 * the admin surface polls this on an interval rather than pretending there's a live
 * socket. Anonymous activity is included (a null actor renders as "Anonymous").
 *
 * NOT every raw event type is shown — `api_call` and `experiment_exposure` would
 * flood the feed. `NOTABLE` is the operator-meaningful set; widen it deliberately.
 */

export interface ActivityActor {
  /** The member's id — opens their person sheet from the row (2026-11-27). Optional: older cached answers lack it. */
  id?: string;
  handle: string;
  displayName: string;
}

export interface ActivityItem {
  id: string;
  kind: string;
  label: string;
  detail: string | null;
  /** Null = anonymous / no signed-in user. */
  actor: ActivityActor | null;
  at: string;
  /**
   * Everything else the row carried, for the detail view.
   *
   * 🔴 Owner, 2026-08-31: "when i click on a live activity download or ad
   * impression, clicks, install, upgrade view, it doesnt show anything, it
   * should show all details and information of each".
   *
   * The feed was lossy by construction: it reduced every row to a one-line
   * `detail` string and discarded the rest, so there was nothing to open even
   * once the rows became clickable. An ad impression knows its zone, network
   * and placement; a download knows its platform, format and source URL — none
   * of that survived the mapping.
   *
   * Deliberately an open record rather than a typed union: this is an operator
   * diagnostic, and the useful thing is to show whatever the event ACTUALLY
   * logged, including keys added later by code that never touches this file.
   */
  meta: Record<string, unknown> | null;
  /**
   * Which Frenzsave site the row came from — "download.frenzsave.com", "frenzsave.com", "ad.frenzsave.com" (owner,
   * 2026-12-05: "downloads should be differentiated in admin with label of where it come from"). Null when it cannot be
   * told (a download recorded before the label existed) — never guessed.
   */
  site?: string | null;
}

const hasSupabase =
  !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SERVICE_ROLE_KEY;

interface EventRow {
  id: string;
  user_id: string | null;
  type: string;
  metadata: Record<string, unknown> | null;
  created_at: string;
}
interface DownloadRow {
  id: string;
  user_id: string | null;
  platform: string | null;
  title: string | null;
  format: string | null;
  /**
   * The real status COLUMN.
   *
   * 🔴 Owner, 2026-08-31: "anonymous download in live activity doesnt show
   * download status."
   *
   * There are TWO ways a status reaches this table and the feed only knew about
   * one of them. A signed-in member-s downloads are mirrored from the browser by
   * features/history/sync.ts, which PACKS the status into the `format` text.
   * Rows written SERVER-side — wallpaper downloads, and every guest download —
   * set this column and write a plain `format` like "image" instead.
   *
   * So decoding `format` alone produced a status for signed-in rows and nothing
   * at all for anonymous ones, which is exactly the report. This column is now
   * selected and preferred.
   */
  status: string | null;
  created_at: string;
  source_url: string | null;
}

/*
  The (anonymous, attributed) pairing of one download's two rows now lives in
  lib/admin/activity-dedupe.ts — pure, and run by the live feed over what the
  browser is holding as well as here, because the two rows of one download
  arrive in DIFFERENT polls (owner, 2026-09-20: duplicates in the live feed).
*/

/**
 * Recent notable activity, events + downloads merged newest-first. `since` (ISO)
 * returns only rows strictly newer — the incremental fetch the feed polls with.
 */
/**
 * Unpack the `downloads.format` column into its real fields.
 *
 * 🔴 Owner, 2026-08-31: "add download status in the live activity details sheet
 * and all other detailed information".
 *
 * The status was never missing from the database — it was hiding in plain
 * sight. `features/history/sync.ts` PACKS six values into that one text column,
 * separated by `~|~`:
 *
 *     formatId ~|~ kind ~|~ qualityLabel ~|~ sizeBytes ~|~ status ~|~ reason
 *
 * so the feed was rendering `"best~|~video~|~1080p~|~5242880~|~failed~|~..."`
 * as an opaque blob, or slicing off just the first field. Splitting it here is
 * what turns "Download" into "a 1080p MP4 that FAILED, and why".
 *
 * ⚠️ The encoder is the source of truth for this layout. It lives in a
 * `"use client"` module, so the shape is duplicated rather than imported —
 * importing it would drag the browser Supabase client into a server path. If
 * the encoder ever gains a seventh field, this needs the same field.
 *
 * Trailing fields are optional: rows written before status/reason existed have
 * four segments, and an unsplittable value is returned as-is rather than
 * discarded — an operator would rather see a raw string than nothing.
 */
function decodePackedFormat(raw: string | null): Record<string, unknown> {
  if (!raw) return { format: null };
  const parts = raw.split("~|~");
  if (parts.length < 2) return { format: raw };
  const [formatId, kind, qualityLabel, sizeBytes, status, failureReason] = parts;
  const size = Number(sizeBytes);
  return {
    formatId: formatId || null,
    mediaKind: kind || null,
    quality: qualityLabel || null,
    // Bytes are unreadable at a glance; the operator wants "5.2 MB".
    size: Number.isFinite(size) && size > 0 ? formatBytes(size) : null,
    // The headline fact for this request. Older rows have no status field, and
    // `types/index.ts` defines a missing status as "completed".
    status: status || "completed",
    /*
      🔴 THE SAME VALUE AGAIN, BUT UNDEFAULTED — and this is the one to trust.

      Owner, 2026-09-03: live activity "shows all download status as completed,
      even failed, canceled and abandoned".

      `status` above collapses "no status was packed" and "the download
      completed" into one string, which is right for display on its own and
      useless for deciding which of two sources wins. The encoder
      (features/history/sync.ts) writes an EMPTY field for a completed download
      and the real word for anything else — so a non-empty value here is always
      an explicit, real, non-completed outcome, and must outrank a database
      column sitting at its default. See the caller.
    */
    statusExplicit: status || null,
    failureReason: failureReason || null,
  };
}

/** The one-line row text for a download: platform · quality or kind · a non-completed outcome — title. */
function downloadDetail(d: DownloadRow): string {
  const decoded = decodePackedFormat(d.format);
  const status = resolveDownloadStatus(decoded.statusExplicit as string | null, d.status);
  const parts = [
    d.platform,
    (decoded.quality as string | null) ?? (decoded.mediaKind as string | null) ?? (typeof decoded.format === "string" ? decoded.format : null),
    status && status !== "completed" ? status : null,
  ].filter(Boolean);
  return parts.join(" · ") + (d.title ? ` — ${d.title}` : "");
}

/** Bytes → a short human string. Local to avoid pulling a client util server-side. */
function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ["KB", "MB", "GB"];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i += 1;
  }
  return `${v.toFixed(v >= 10 ? 0 : 1)} ${units[i]}`;
}

/**
 * Recent activity, optionally narrowed to one category's event kinds.
 *
 * Owner, 2026-09-03: a top nav where "when clicks on ad it shows all ad stats
 * in the last 24hs". `kinds` is how a tab asks for only its own rows, and it
 * makes the request CHEAPER, not dearer: a category that contains no downloads
 * skips the downloads query entirely, and the row limit is then spent on rows
 * the operator will actually see instead of on two hundred ad impressions
 * standing in front of one install.
 *
 * Pass `kinds` as null/undefined for the unfiltered live feed.
 */
export async function fetchRecentActivity(
  limit = 40,
  since?: string,
  kinds?: string[] | null,
): Promise<ActivityItem[]> {
  if (!hasSupabase) return [];
  try {
    const db = createAdminClient();

    /*
      🔴 A CATCH-UP fetch may return far more than a first page (owner,
      2026-08-10: the feed "doesn't update in real time and must not miss or
      skip any history").

      `limit` sizes the initial page — 40 rows is a sensible screenful. It is
      the wrong size for an incremental poll, because that one has to carry
      EVERYTHING that happened since the cursor, and a busy few seconds can
      produce more than forty. Anything past the limit was silently discarded
      and, because the cursor then advanced to the newest row returned, it was
      never fetched again. Gaps that could not be recovered from.
    */
    const take = since ? Math.max(limit, 500) : limit;

    /*
      A category's kinds, split by which SOURCE can serve them. `download` is a
      row in the `downloads` table and never an `events` type, so asking the
      events query for it would return nothing and asking the downloads query
      for an events type is meaningless.
    */
    const wanted = kinds && kinds.length > 0 ? kinds : null;
    const wantedEventTypes = wanted ? wanted.filter((k) => k !== DOWNLOAD_KIND && !isSiteKind(k)) : null;
    const wantsDownloads = !wanted || wanted.includes(DOWNLOAD_KIND);
    // the subdomains' own activity (2026-12-05): visits to download. and ad., and ad-site enquiries
    const wantsVisits = !wanted || wanted.includes(SITE_VISIT_KIND);
    const wantsEnquiries = !wanted || wanted.includes(SITE_ENQUIRY_KIND);

    let eventsQ = db
      .from("events")
      .select("id, user_id, type, metadata, created_at")
      /*
        🔴 Filter for notable types IN THE QUERY.

        This used to run as `.filter(e => NOTABLE.has(e.type))` in JavaScript,
        AFTER the database had already applied the limit. So the limit was
        spent on rows that were about to be thrown away: forty page-views in
        front of a subscription meant the subscription never arrived, and it
        never would, because the next poll's cursor had moved past it.

        The set is the same one; it is simply applied where the rows are
        selected rather than after they have been counted.
      */
      /*
        The category narrows the SAME set the feed already filters on, never
        widens it — kindsInCategory derives from NOTABLE, so a tab cannot ask
        for a type the feed does not carry.
      */
      .in("type", wantedEventTypes ?? [...NOTABLE])
      .order("created_at", { ascending: false })
      .limit(take);
    let dlQ = db
      .from("downloads")
      .select("id, user_id, platform, title, format, status, created_at, source_url")
      .eq("is_private", false) // a member's Private History (0354) is not shown to admins
      .order("created_at", { ascending: false })
      .limit(take);
    let visitsQ = db
      .from("analytics_events")
      .select("event_id, user_id, path, occurred_at, country, device")
      .eq("event_type", "page_view")
      .eq("is_bot", false)
      .or(`path.like.${SITE_FOLDERS.download}*,path.like.${SITE_FOLDERS.ad}*`)
      // 🔴 received_at, not occurred_at (2026-12-10: the live activity took seconds to load): only received_at is indexed with
      // event_type (analytics_events_type_time_idx) — ordered on occurred_at this read took ~1.9 s, on received_at ~0.24 s
      .order("received_at", { ascending: false })
      .limit(take);
    let enquiriesQ = db
      .from("ad_enquiries")
      .select("id, kind, business_name, countries, created_at")
      .order("created_at", { ascending: false })
      .limit(take);
    if (since) {
      // `gte`, not `gt`: a row sharing the cursor's exact timestamp must not be
      // dropped. The client dedups by id, so re-returning the cursor row itself is
      // harmless — but silently skipping a distinct same-millisecond row is not.
      eventsQ = eventsQ.gte("created_at", since);
      dlQ = dlQ.gte("created_at", since);
      visitsQ = visitsQ.gte("received_at", since);
      enquiriesQ = enquiriesQ.gte("created_at", since);
    }
    /*
      An ads or installs tab does not touch the downloads table at all. That is
      one fewer query per request on a dashboard the owner has already asked
      twice to make cheaper.
    */
    const [{ data: events }, downloadsRes, visitsRes, enquiriesRes] = await Promise.all([
      wantedEventTypes && wantedEventTypes.length === 0
        ? Promise.resolve({ data: [] as EventRow[] })
        : eventsQ,
      wantsDownloads ? dlQ : Promise.resolve({ data: [] }),
      // a subdomain read that fails (a table not there yet) costs its rows, never the feed
      wantsVisits ? visitsQ.then((r) => r, () => ({ data: [] })) : Promise.resolve({ data: [] }),
      wantsEnquiries ? enquiriesQ.then((r) => r, () => ({ data: [] })) : Promise.resolve({ data: [] }),
    ]);
    const downloads = downloadsRes.data;

    const eventItems: (ActivityItem & { userId: string | null })[] = ((events ?? []) as EventRow[])
      /* Kept as a belt to the query's braces: a type that reaches here despite
         the `.in()` filter (a stale cached response, a future widening of the
         select) still cannot flood the feed. It no longer decides what is
         FETCHED, which was the bug. */
      .filter((e) => NOTABLE.has(e.type))
      .map((e) => ({
        id: `e:${e.id}`,
        kind: e.type,
        label: e.type === "download_limit_hit" ? limitHitTitle(e.metadata) : eventLabel(e.type),
        detail: eventDetail(e.type, e.metadata),
        actor: null,
        userId: e.user_id,
        at: e.created_at,
        // The raw logged payload, plus the identifiers an operator needs in
        // order to go and find this exact row in the database.
        meta: { eventId: e.id, eventType: e.type, ...(e.metadata ?? {}) },
      }));

    const downloadItems: (ActivityItem & { userId: string | null })[] = collapseDownloadPairs(((downloads ?? []) as DownloadRow[]).map(
      (d) => ({
        id: `d:${d.id}`,
        kind: "download",
        label: "Downloaded",
        /*
          In words, not the packed column (2026-09-20): a client-synced row's
          `format` is "snap-3~|~video~|~Story 4~|~1016185~|~~|~", which the
          feed printed as-is. The decoded fields say the same thing readably,
          and a non-completed outcome is named on the row itself.
        */
        detail: downloadDetail(d),
        actor: null,
        // A signed-in user's downloads carry their id (history sync writes it), so
        // they resolve to a handle below instead of all reading "Anonymous" — the
        // bug the operator reported. Guest downloads stay null → Anonymous.
        userId: d.user_id,
        at: d.created_at,
        meta: {
          downloadId: d.id,
          /*
            The member behind the row, when there is one. The pairing rule
            (activity-dedupe.ts) reads this so a member whose profile has no
            handle still counts as attributed, and the detail sheet gets the
            id an operator needs to find the account.
          */
          memberId: d.user_id,
          platform: d.platform,
          title: d.title,
          // Clickable in the detail sheet — the operator's "link so i can click
          // to open in the platform".
          sourceUrl: d.source_url,
          ...decodePackedFormat(d.format),
          /*
            The COLUMN wins when it is set. A server-written row has an accurate
            status there and a plain `format` that decodes to nothing; a
            client-synced row has no column value and carries its status inside
            `format`. Falling through to "completed" matches types/index.ts,
            where an absent status has always meant a finished download.
          */
          /*
            🔴 THE PACKED STATUS OUTRANKS THE COLUMN. DO NOT SWAP THESE BACK.

            Owner, 2026-09-03: every row read "completed", including failed,
            cancelled and abandoned ones.

            `downloads.status` is `not null default 'completed'` (0001_init),
            so the column is NEVER falsy — which meant `d.status || …` always
            short-circuited on the default and the real outcome, packed into
            `format` by the client that actually watched the transfer, was
            never read. Every failure in the feed was reported as a success.

            The packed value is only ever written when the outcome was NOT
            completed, so its presence is positive evidence and a defaulted
            column is not evidence at all. Explicit beats default; the column
            still answers for server-side rows, which carry no packed status.
          */
          status: resolveDownloadStatus(
            decodePackedFormat(d.format).statusExplicit as string | null,
            d.status,
          ),
        },
      }),
    ));

    // Which site each download came from: its own `download_requested` event's recorded path (2026-12-05)
    await labelDownloadSites(db, downloadItems);

    const visitItems: (ActivityItem & { userId: string | null })[] = ((visitsRes.data ?? []) as VisitRow[]).map((v) => {
      const site = siteOfPath(v.path);
      const where = site ? SITE_LABELS[site] : "";
      return {
        id: `v:${v.event_id}`,
        kind: SITE_VISIT_KIND,
        label: "Visited",
        detail: [`${where}${pageOnSite(v.path ?? "")}`.replace(/\/$/, ""), v.country, v.device].filter(Boolean).join(" · "),
        actor: null,
        userId: v.user_id,
        at: v.occurred_at,
        site: where || null,
        meta: { eventId: v.event_id, path: v.path, country: v.country, device: v.device },
      };
    });
    const enquiryItems: (ActivityItem & { userId: string | null })[] = ((enquiriesRes.data ?? []) as EnquiryRow[]).map((q) => ({
      id: `q:${q.id}`,
      kind: SITE_ENQUIRY_KIND,
      label: q.kind === "application" ? "Advertising application" : "Contact message",
      detail: [q.kind === "application" ? "Advertising application" : "Contact message", q.business_name, q.countries].filter(Boolean).join(" · "),
      actor: null,
      userId: null,
      at: q.created_at,
      site: SITE_LABELS.ad,
      meta: { enquiryId: q.id, enquiryKind: q.kind, business: q.business_name, countries: q.countries },
    }));

    // Resolve actor handles for every item that has a user — events, downloads and site visits.
    const userIds = [
      ...new Set(
        [...eventItems, ...downloadItems, ...visitItems].map((i) => i.userId).filter(Boolean) as string[],
      ),
    ];
    const actorById = new Map<string, ActivityActor>();
    if (userIds.length > 0) {
      const { data: profs } = await db
        .from("profiles")
        .select("id, handle, display_name")
        .in("id", userIds);
      for (const p of (profs ?? []) as { id: string; handle: string | null; display_name: string | null }[]) {
        if (!p.handle) continue;
        actorById.set(p.id, { id: p.id, handle: p.handle, displayName: p.display_name || `@${p.handle}` });
      }
    }

    const merged = [...eventItems, ...downloadItems, ...visitItems, ...enquiryItems]
      .map(({ userId, ...item }) => ({
        ...item,
        actor: userId ? actorById.get(userId) ?? null : null,
      }))
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
      .slice(0, limit);

    return merged;
  } catch {
    return [];
  }
}

interface VisitRow {
  event_id: string;
  user_id: string | null;
  path: string | null;
  occurred_at: string;
  country: string | null;
  device: string | null;
}
interface EnquiryRow {
  id: string;
  kind: string;
  business_name: string;
  countries: string | null;
  created_at: string;
}

/**
 * Label each download with the site it came from (owner, 2026-12-05). A `downloads` row does not know its page; the
 * browser's `download_requested` event does — it records the page path (download.frenzsave.com's under /download-site)
 * and the link as `sourceUrl`. The event for the same link, nearest in time and not after the row, is the one. No
 * match (a download from before the label existed) leaves `site` null rather than guessing.
 */
async function labelDownloadSites(
  db: ReturnType<typeof createAdminClient>,
  items: (ActivityItem & { userId: string | null })[],
): Promise<void> {
  const urls = [...new Set(items.map((i) => i.meta?.sourceUrl).filter((u): u is string => typeof u === "string" && u.length > 0 && u.length <= 2048))];
  if (urls.length === 0) return;
  const earliest = items.reduce((min, i) => (i.at < min ? i.at : min), items[0]!.at);
  const from = new Date(Date.parse(earliest) - 30 * 60_000).toISOString();
  try {
    const { rows } = await paginatedSelect<{ path: string | null; occurred_at: string; url: string | null }>(
      (lo, hi) =>
        db
          .from("analytics_events")
          .select("path, occurred_at, url:properties->>sourceUrl")
          .eq("event_type", "download_requested")
          .in("properties->>sourceUrl", urls)
          // 🔴 received_at (indexed with event_type): on occurred_at this read took ~5 s and hit the 8 s statement timeout
          .gte("received_at", from)
          .order("received_at", { ascending: true })
          .range(lo, hi) as unknown as PromiseLike<{ data: { path: string | null; occurred_at: string; url: string | null }[] | null; error: { message: string } | null }>,
      5000,
    );
    const byUrl = new Map<string, { at: number; path: string | null }[]>();
    for (const r of rows) {
      if (!r.url) continue;
      const list = byUrl.get(r.url) ?? [];
      list.push({ at: Date.parse(r.occurred_at), path: r.path });
      byUrl.set(r.url, list);
    }
    for (const item of items) {
      const list = byUrl.get(String(item.meta?.sourceUrl ?? ""));
      if (!list) continue;
      const at = Date.parse(item.at) + 5 * 60_000; // the worker writes its row moments after the request
      let best: { at: number; path: string | null } | null = null;
      for (const e of list) if (e.at <= at && (!best || e.at > best.at)) best = e;
      const site = best ? siteOfPath(best.path) : null;
      if (site) {
        item.site = SITE_LABELS[site];
        item.meta = { ...(item.meta ?? {}), site: SITE_LABELS[site], page: best?.path ?? null };
      }
    }
  } catch {
    /* a label that cannot be read is no label — the feed still shows the download */
  }
}

/** Real counts over rolling windows for one metric. */
export interface MetricTotals {
  day: number;
  week: number;
  month: number;
  year: number;
}

export interface ActivityTotals {
  downloads: MetricTotals;
  impressions: MetricTotals;
  adClicks: MetricTotals;
  /**
   * Visitors active TODAY (UTC calendar day so far), split by whether their
   * very first event ever was before or after today started (owner,
   * 2026-08-16: "give a space that shows total number of retention users and
   * new users that day in live activity"). Null when the RPC from migration
   * 0115 isn't available — never rendered as zero, which would read as "no
   * visitors today" instead of "not measured".
   */
  visitorsToday: { newToday: number; returningToday: number } | null;
}

const DAY_MS = 86_400_000;

/**
 * Download / ad-impression / ad-click counts over the last 24h, 7d, 30d and 365d
 * — real, from the tables the app already writes (`downloads`, `ad_impressions`,
 * `ad_clicks`). Each cell is a Postgres `count`, so nothing is estimated. Returns
 * null when Supabase isn't configured or a query fails, so the UI can hide rather
 * than show zeros it can't stand behind.
 */
export async function fetchActivityTotals(): Promise<ActivityTotals | null> {
  if (!hasSupabase) return null;
  try {
    const db = createAdminClient();
    const now = Date.now();
    const since = (days: number) => new Date(now - days * DAY_MS).toISOString();
    const bounds = [1, 7, 30, 365].map(since) as [string, string, string, string];

    const count = (table: string, iso: string) =>
      db.from(table).select("*", { count: "exact", head: true }).gte("created_at", iso);

    // 3 metrics × 4 windows, all in flight at once.
    const metric = async (table: string): Promise<MetricTotals> => {
      const [d, w, m, y] = await Promise.all(bounds.map((iso) => count(table, iso)));
      return { day: d?.count ?? 0, week: w?.count ?? 0, month: m?.count ?? 0, year: y?.count ?? 0 };
    };

    const startOfToday = new Date();
    startOfToday.setUTCHours(0, 0, 0, 0);
    const visitorSplit = async (): Promise<ActivityTotals["visitorsToday"]> => {
      try {
        const { data, error } = await db.rpc("analytics_visitor_split", { p_since: startOfToday.toISOString() });
        if (error) return null;
        const row = (data ?? [])[0] as { new_visitors: number; returning_visitors: number } | undefined;
        if (!row) return { newToday: 0, returningToday: 0 };
        return { newToday: Number(row.new_visitors) || 0, returningToday: Number(row.returning_visitors) || 0 };
      } catch {
        return null;
      }
    };

    const [downloads, impressions, adClicks, visitorsToday] = await Promise.all([
      metric("downloads"),
      metric("ad_impressions"),
      metric("ad_clicks"),
      visitorSplit(),
    ]);

    return { downloads, impressions, adClicks, visitorsToday };
  } catch {
    return null;
  }
}

export interface AnonymousDownloadCount {
  today: number;
  week: number;
}

const REPEAT_VISITOR_ROW_CAP = 20_000;

/**
 * Per-guest completed-download counts today/this rolling-7-days, keyed by the
 * FULL `visitor_id` (owner, 2026-08-16: "when an anonymous user download more
 * than once… show on the who as x2 or 3 or 4 or 5").
 *
 * 🔴 LIVE ACTIVITY DOES NOT READ THIS (owner, 2026-08-16: "remove the
 * anonymous amount of download in live activity and it should only be in
 * traffic section"). A "Repeat anonymous downloaders" list used to live on
 * the Activity tab, built from an earlier, independently-fetched version of
 * this same query — which meant the guest id it showed was never guaranteed
 * to be the same guest the Traffic tab's download-history table meant by the
 * same short id. That list is gone; the ONLY consumer now is
 * `lib/analytics/download-log.ts`, which looks up each download-history
 * row's count against this exact map by its own `visitor_id` — so the count
 * and the id next to it always describe the same guest, and there is exactly
 * one place in the admin dashboard this number is shown.
 */
export async function fetchAnonymousDownloadCounts(): Promise<Map<string, AnonymousDownloadCount>> {
  const counts = new Map<string, AnonymousDownloadCount>();
  if (!hasSupabase) return counts;
  try {
    const db = createAdminClient();
    const now = new Date();
    const startOfToday = new Date(now);
    startOfToday.setUTCHours(0, 0, 0, 0);
    // Rolling 7 days, same basis fetchActivityTotals' MetricTotals.week uses —
    // not a calendar week — so "this week" here means the same thing it means
    // everywhere else in this file.
    const startOfWeek = new Date(now.getTime() - 7 * 86_400_000);

    const { rows } = await paginatedSelect<{ visitor_id: string; created_at: string }>(
      (from, to) =>
        db
          .from("analytics_downloads")
          .select("visitor_id, created_at")
          .eq("status", "completed")
          .is("user_id", null)
          .gte("created_at", startOfWeek.toISOString())
          .range(from, to),
      REPEAT_VISITOR_ROW_CAP,
    );

    for (const r of rows) {
      if (!r.visitor_id) continue;
      const entry = counts.get(r.visitor_id) ?? { today: 0, week: 0 };
      entry.week += 1;
      if (r.created_at >= startOfToday.toISOString()) entry.today += 1;
      counts.set(r.visitor_id, entry);
    }
    return counts;
  } catch {
    return counts;
  }
}
