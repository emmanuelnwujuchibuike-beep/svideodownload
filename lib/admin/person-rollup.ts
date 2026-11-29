/**
 * One person's visits and pages, worked out from their recorded events — pure, so every rule is tested
 * (person-rollup.test.ts). Owner, 2026-11-27: "time spent on the app before going off, interaction of each page".
 *
 * ── What "time spent" honestly is ──────────────────────────────────────────
 * A visit (session) lasts from its first recorded event to its last, PLUS the dwell its final page reported on the
 * way out (`page_exit.dwellMs` — only visible time, lib/analytics/client.ts). Without that last dwell, a one-page visit
 * would read as zero seconds however long they stayed. When the exit beacon never arrived (a killed app, no network),
 * the visit ends at its last event and the screen says it is "at least" that long.
 *
 * ── What "interactions" are ─────────────────────────────────────────────────
 * Every recorded event on a page that is not the page view, the exit or the session marker: a download, an ad tap,
 * a share, a search. COUNTS OF EVENTS, labelled as such (a four-step download is four events).
 */

export interface RollupEvent {
  event_type: string;
  received_at: string;
  session_id: string;
  path: string | null;
  properties: Record<string, unknown> | null;
}

export interface SessionSummary {
  sessionId: string;
  start: string;
  end: string;
  /** First event to last event, plus the final page's reported dwell. */
  durationMs: number;
  /** False when no exit beacon arrived, so the true visit was at least this long. */
  exact: boolean;
  pageViews: number;
  events: number;
  /** Pages in the order they were opened. */
  paths: string[];
  /** Each page of the visit, in order, with the time spent on it (owner, 2026-11-29: "list pages … and show time spent"). */
  pages: VisitPage[];
}

/**
 * One page within a visit. `timeMs` is honest about where it came from:
 *   exit      the visible time the page reported as it was left (page_exit.dwellMs) — the real figure
 *   next      no exit arrived: the time until the next page opened (includes any time the app sat in the background)
 *   lastEvent the visit's last page with no exit: the time to its last recorded action — at least this long
 *   null      nothing to measure (the visit ended on it with no further event)
 */
export interface VisitPage {
  path: string;
  at: string;
  timeMs: number | null;
  source: "exit" | "next" | "lastEvent" | null;
  /** recorded actions on this page (downloads, taps, shares …) — not the view or exit markers */
  actions: number;
}

/** The pages of ONE visit, from its events sorted oldest first. */
export function visitPagesOf(sorted: readonly RollupEvent[]): VisitPage[] {
  const out: VisitPage[] = [];
  let cur: VisitPage | null = null;
  let lastAt: string | null = null;
  for (const e of sorted) {
    if (e.event_type === "page_view" && e.path) {
      if (cur && cur.timeMs === null) {
        const gap = Date.parse(e.received_at) - Date.parse(cur.at);
        if (gap > 0) {
          cur.timeMs = gap;
          cur.source = "next";
        }
      }
      cur = { path: e.path, at: e.received_at, timeMs: null, source: null, actions: 0 };
      out.push(cur);
    } else if (e.event_type === "page_exit") {
      const dwell = dwellOf(e);
      // the exit beacon can land just AFTER the next page's view — it belongs to the latest open page of its path
      let owner: VisitPage | null = null;
      for (let i = out.length - 1; i >= 0; i--) {
        const pg = out[i]!;
        if (pg.source !== "exit" && (!e.path || pg.path === e.path)) {
          owner = pg;
          break;
        }
      }
      if (owner && dwell > 0) {
        owner.timeMs = dwell;
        owner.source = "exit";
      }
    } else if (cur && !MARKERS.has(e.event_type)) {
      cur.actions++;
    }
    lastAt = e.received_at;
  }
  if (cur && cur.timeMs === null && lastAt) {
    const tail = Date.parse(lastAt) - Date.parse(cur.at);
    if (tail > 0) {
      cur.timeMs = tail;
      cur.source = "lastEvent";
    }
  }
  return out;
}

export interface PageSummary {
  path: string;
  views: number;
  /** Visible time reported by exit beacons on this page. */
  timeMs: number;
  /** Other recorded events on this page. */
  interactions: number;
  lastAt: string;
}

const MARKERS = new Set(["page_view", "page_exit", "session_start", "session_end"]);

const dwellOf = (e: RollupEvent): number => {
  const v = e.properties?.dwellMs;
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.min(v, 6 * 3_600_000) : 0;
};

/** Visits, newest first. */
export function sessionsOf(events: readonly RollupEvent[]): SessionSummary[] {
  const by = new Map<string, RollupEvent[]>();
  for (const e of events) {
    const list = by.get(e.session_id);
    if (list) list.push(e);
    else by.set(e.session_id, [e]);
  }
  const out: SessionSummary[] = [];
  for (const [sessionId, list] of by) {
    list.sort((a, b) => (a.received_at < b.received_at ? -1 : a.received_at > b.received_at ? 1 : 0));
    const first = list[0]!;
    const last = list[list.length - 1]!;
    const span = Date.parse(last.received_at) - Date.parse(first.received_at);
    // the exit beacon is sent as the page is left — its dwell is the time AFTER the previous event, so it extends the span
    const lastExit = [...list].reverse().find((e) => e.event_type === "page_exit");
    const tail = lastExit && lastExit === last ? dwellOf(lastExit) : 0;
    const paths: string[] = [];
    for (const e of list) if (e.event_type === "page_view" && e.path && paths[paths.length - 1] !== e.path) paths.push(e.path);
    out.push({
      sessionId,
      start: first.received_at,
      end: last.received_at,
      durationMs: Math.max(0, span) + tail,
      exact: !!lastExit,
      pageViews: list.filter((e) => e.event_type === "page_view").length,
      events: list.length,
      paths,
      pages: visitPagesOf(list),
    });
  }
  return out.sort((a, b) => (a.start < b.start ? 1 : a.start > b.start ? -1 : 0));
}

/** Pages, the most time spent first. */
export function pagesOf(events: readonly RollupEvent[]): PageSummary[] {
  const by = new Map<string, PageSummary>();
  for (const e of events) {
    const path = e.path || (typeof e.properties?.path === "string" ? (e.properties.path as string) : null);
    if (!path) continue;
    const p = by.get(path) ?? { path, views: 0, timeMs: 0, interactions: 0, lastAt: e.received_at };
    if (e.event_type === "page_view") p.views++;
    else if (e.event_type === "page_exit") p.timeMs += dwellOf(e);
    else if (!MARKERS.has(e.event_type)) p.interactions++;
    if (e.received_at > p.lastAt) p.lastAt = e.received_at;
    by.set(path, p);
  }
  return [...by.values()].sort((a, b) => b.timeMs - a.timeMs || b.views - a.views);
}

/** "1h 4m", "3m 20s", "12s" — never "0s" for a visit that happened. */
export function formatDuration(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m${s % 60 ? ` ${s % 60}s` : ""}`;
  const h = Math.floor(m / 60);
  return `${h}h${m % 60 ? ` ${m % 60}m` : ""}`;
}
