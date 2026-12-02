import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import { getBuiltInWallpaper, sizedWallpaperUrl, WALLPAPER_THUMB_WIDTH, type Wallpaper, type WallpaperComment } from "./wallpapers";
import { isWallpaperAccess, wallpaperIsProOnly } from "./wallpapers-limits";

/**
 * Server reads/writes for the wallpaper library (migration 0105).
 *
 * Every read is defensive: before 0105 is applied the tables do not exist, and
 * the download page's Wallpapers section must degrade to the built-in set rather
 * than 500 the page.
 */

interface Row {
  /** 0336: who may download it — absent before the migration */
  access?: string | null;
  id: string;
  title: string;
  category: string;
  image_url: string;
  thumb_url: string | null;
  status: string;
  likes_count: number | null;
  saves_count: number | null;
  comments_count: number | null;
  created_at: string;
  width: number | null;
  height: number | null;
  downloads_count: number | null;
  /** 'admin' | 'member' — only member rows carry a byline. */
  source: string | null;
  uploaded_by: string | null;
  /** Migration 0108 — absent until it is applied. */
  views_count?: number | null;
  views_boost?: number | null;
  likes_boost?: number | null;
  saves_boost?: number | null;
}

/*
  `width`, `height` and `downloads_count` are all 0105 columns, so they are safe
  in the base select — they exist wherever the table does. They were simply never
  read: dimensions were never even WRITTEN until the upload routes started
  measuring them (see lib/media/image-size.ts), which is why the resolution badge
  could not exist before now and why old rows need the backfill script.
*/
const BASE_COLUMNS =
  "id, title, category, image_url, thumb_url, status, likes_count, saves_count, comments_count, downloads_count, width, height, created_at, source, uploaded_by";
/** Migration 0108: real views + the signed operator adjustments. */
const METRIC_COLUMNS = "views_count, views_boost, likes_boost, saves_boost";
/** Migration 0336: who may download it (lib/wallpapers-limits.ts WallpaperAccess). */
const ACCESS_COLUMN = "access";

/**
 * What a visitor sees for a metric: the REAL count plus the operator's signed
 * adjustment (0108), floored at zero. The two are kept apart in the database on
 * purpose — see the migration — so the platform never loses track of which part
 * was actually earned. The admin panel renders both.
 */
function shown(real: number | null | undefined, boost: number | null | undefined): number {
  return Math.max(0, (real ?? 0) + (boost ?? 0));
}

function toWallpaper(row: Row): Wallpaper {
  return {
    id: row.id,
    name: row.title,
    category: row.category,
    url: row.image_url,
    // never the original as a grid thumbnail: an upload without its own thumb gets a resized copy
    thumbUrl: row.thumb_url || sizedWallpaperUrl(row.image_url, WALLPAPER_THUMB_WIDTH),
    // Routed through our own endpoint so the response carries a filename and
    // the browser saves rather than navigates.
    downloadUrl: `/api/wallpaper?id=${row.id}&dl=1`,
    likes: shown(row.likes_count, row.likes_boost),
    saves: shown(row.saves_count, row.saves_boost),
    comments: row.comments_count ?? 0,
    views: shown(row.views_count, row.views_boost),
    // Deliberately NOT boostable — "Popular" is ranked on this, and a ranking an
    // operator can move is a promotion, not a measurement.
    downloads: row.downloads_count ?? 0,
    // Null until measured. `resolutionBadge` shows nothing for a null, which is
    // the whole point: an unmeasured wallpaper never gets a flattering 4K chip.
    width: row.width ?? null,
    height: row.height ?? null,
    /*
      When this was uploaded — the default sort (owner, 2026-08-09: "make the
      wallpaper page to show wallpaper based on time uploaded").

      `created_at` was already being SELECTED and then thrown away here, so the
      gallery had no way to sort by it even though the data was in hand.
    */
    createdAt: row.created_at ?? null,
    builtIn: false,
    // 0336: the admin's choice (Free / Pro); "auto" keeps the 4K rule
    proOnly: wallpaperIsProOnly(row.width, row.height, row.access),
    access: isWallpaperAccess(row.access) ? row.access : "auto",
  };
}

/**
 * Attaches the sharer's handle to MEMBER-uploaded wallpapers, in one query for
 * the whole page (owner, 2026-08-23: "make users uploaded wallpaper to show the
 * user's username instead of community").
 *
 * Batched deliberately: the grid renders up to 600 rows, and a profile lookup
 * per tile would be 600 round trips for what is almost always a handful of
 * distinct people. Only `source = 'member'` rows are looked up — admin-curated
 * rows have an `uploaded_by` too (the operator who uploaded them), and putting
 * an admin's personal handle under a curated wallpaper would attribute the
 * library to them.
 *
 * Best-effort: a failure leaves every byline falling back to the category,
 * which is exactly today's behaviour, never a failed page.
 */
async function attachUploaders(rows: Row[], wallpapers: Wallpaper[]): Promise<void> {
  const ids = [
    ...new Set(
      rows
        .filter((r) => r.source === "member" && r.uploaded_by)
        .map((r) => r.uploaded_by as string),
    ),
  ];
  if (ids.length === 0) return;

  try {
    const { data } = await createAdminClient()
      .from("profiles")
      .select("id, handle, display_name")
      .in("id", ids);
    const byId = new Map(
      (data ?? []).map((p) => [
        p.id as string,
        { handle: (p.handle as string | null) ?? null, displayName: (p.display_name as string | null) ?? null },
      ]),
    );
    rows.forEach((row, i) => {
      const target = wallpapers[i];
      if (!target || row.source !== "member" || !row.uploaded_by) return;
      target.uploader = byId.get(row.uploaded_by) ?? null;
    });
  } catch {
    /* no byline is better than no page */
  }
}

/**
 * Selects the metric columns when they exist and silently falls back when they
 * don't. Without this, a deploy where 0108 hasn't been applied would fail the
 * whole select and drop the library back to the built-in placeholders — the
 * operator's real wallpapers would appear to vanish.
 */
async function selectWallpapers(
  build: (columns: string) => PromiseLike<{ data: unknown; error: unknown }>,
): Promise<Row[]> {
  // 0336's access first; a database without it falls through to exactly what was read before
  try {
    const { data, error } = await build(`${BASE_COLUMNS}, ${METRIC_COLUMNS}, ${ACCESS_COLUMN}`);
    if (!error) return (data ?? []) as Row[];
  } catch {
    /* 0336 not applied — fall back */
  }
  try {
    const { data, error } = await build(`${BASE_COLUMNS}, ${METRIC_COLUMNS}`);
    if (!error) return (data ?? []) as Row[];
  } catch {
    /* 0108 not applied — fall back */
  }
  try {
    const { data, error } = await build(BASE_COLUMNS);
    if (error) return [];
    return (data ?? []) as Row[];
  } catch {
    return [];
  }
}

/**
 * The published library, newest-curated first. Falls back to the built-in set
 * while the real one is empty. When `viewerId` is given, each wallpaper also
 * carries whether THAT viewer has liked or saved it.
 *
 * 🔴 The default was 120 (owner, 2026-08-16: "the wallpaper design is stuck
 * at 120 while I have uploaded more than 120… older wallpaper doesn't show").
 * Not a pagination bug — there IS no pagination anywhere downstream of this
 * call (`/wallpapers`, the downloads-page preview, and the wallpaper CTA all
 * take this array once and hold it; nothing ever asks for a next page). So a
 * limit here is a hard, silent ceiling on the entire library, and since the
 * ordering is newest-first, everything past it — the OLDEST uploads — simply
 * never left the database.
 *
 * Raised to 600, not removed: this still protects the one real cost of a
 * limit-less query, which is shipping the WHOLE table to the client as page
 * props on every visit. 600 rows of metadata (no image bytes — `url`,
 * dimensions, counts) is a few hundred KB of JSON at most, comfortably inside
 * what a server-rendered prop should carry, and is headroom well past
 * "more than 120" for a library one admin curates. A library that
 * outgrows this needs real cursor pagination in `wallpaper-explore.tsx`
 * (which currently assumes the full set is in memory for its client-side
 * filter/sort/search) — a larger, separate change from closing this ceiling.
 */
// 2026-10-26: 600 → 1000 — the library is at 579; past the limit the OLDEST silently disappear (see above). Real
// cursor pagination in wallpaper-explore.tsx is the lasting answer once it nears this.
export async function listWallpapers(viewerId?: string | null, limit = 1000): Promise<Wallpaper[]> {
  const rows = await selectWallpapers((columns) =>
    createAdminClient()
      .from("wallpapers")
      .select(columns)
      .eq("status", "published")
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false })
      .limit(limit),
  );

  if (rows.length === 0) {
    const { builtInWallpapers } = await import("./wallpapers-builtin");
    return builtInWallpapers();
  }

  const wallpapers = rows.map(toWallpaper);
  await attachUploaders(rows, wallpapers);
  if (!viewerId) return wallpapers;
  // the viewer's own shares carry a Delete (2026-10-26) — the route checks ownership again
  rows.forEach((row, i) => {
    if (row.source === "member" && row.uploaded_by === viewerId && wallpapers[i]) wallpapers[i]!.mine = true;
  });

  try {
    const admin = createAdminClient();
    const ids = wallpapers.map((w) => w.id);
    const [{ data: likes }, { data: saves }] = await Promise.all([
      admin.from("wallpaper_likes").select("wallpaper_id").eq("user_id", viewerId).in("wallpaper_id", ids),
      admin.from("wallpaper_saves").select("wallpaper_id").eq("user_id", viewerId).in("wallpaper_id", ids),
    ]);
    const liked = new Set((likes ?? []).map((r) => r.wallpaper_id as string));
    const saved = new Set((saves ?? []).map((r) => r.wallpaper_id as string));
    for (const w of wallpapers) {
      w.viewerLiked = liked.has(w.id);
      w.viewerSaved = saved.has(w.id);
    }
  } catch {
    /* engagement tables unavailable — the library still renders */
  }
  return wallpapers;
}

/** One wallpaper's source URL, for the /api/wallpaper proxy. */
export async function wallpaperImageUrl(
  id: string,
): Promise<{ url: string; name: string; proOnly: boolean } | null> {
  const builtIn = getBuiltInWallpaper(id);
  if (builtIn) {
    const { sourceFor } = await import("./wallpapers");
    return { url: sourceFor(id, "full"), name: builtIn.name, proOnly: false };
  }
  try {
    const read = (cols: string) => createAdminClient().from("wallpapers").select(cols).eq("id", id).eq("status", "published").maybeSingle();
    // 0336's access decides the download gate; before it, the 4K rule alone
    let res = await read("title, image_url, width, height, access");
    if (res.error) res = await read("title, image_url, width, height");
    const data = res.data as { title: string; image_url: string; width: number | null; height: number | null; access?: string | null } | null;
    if (!data) return null;
    return {
      url: data.image_url,
      name: data.title,
      proOnly: wallpaperIsProOnly(data.width, data.height, data.access),
    };
  } catch {
    return null;
  }
}

export async function listWallpaperComments(wallpaperId: string, limit = 50): Promise<WallpaperComment[]> {
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("wallpaper_comments")
      .select("id, body, created_at, user_id")
      .eq("wallpaper_id", wallpaperId)
      .order("created_at", { ascending: false })
      .limit(limit);
    const rows = data ?? [];
    if (rows.length === 0) return [];

    const { data: profiles } = await admin
      .from("profiles")
      .select("id, handle, display_name, avatar_url")
      .in("id", rows.map((r) => r.user_id as string));
    const byId = new Map((profiles ?? []).map((p) => [p.id as string, p]));

    return rows.map((r) => {
      const p = byId.get(r.user_id as string);
      return {
        id: r.id as string,
        body: r.body as string,
        createdAt: r.created_at as string,
        authorHandle: (p?.handle as string | null) ?? null,
        authorName: (p?.display_name as string | null) ?? null,
        authorAvatar: (p?.avatar_url as string | null) ?? null,
      };
    });
  } catch {
    return [];
  }
}

/**
 * Admin view — every wallpaper, including hidden ones. 2026-10-26: was 300 — the library passed it (579), so the
 * newest uploads beyond it never appeared in the dashboard ("refusing to upload … as it reached 300").
 */
export async function listAllWallpapers(limit = 2000) {
  const rows = await selectWallpapers((columns) =>
    createAdminClient()
      .from("wallpapers")
      .select(`${columns}, sort_order, bytes`)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: false })
      .limit(limit),
  );
  const base = rows.map(toWallpaper);
  await attachUploaders(rows, base);
  return rows.map((row, i) => ({
    ...base[i]!,
    status: row.status,
    sortOrder: (row as { sort_order?: number }).sort_order ?? 0,
    createdAt: row.created_at,
    // The admin panel needs the REAL counts and the adjustments apart, so an
    // operator can always see what was earned versus what they added.
    realLikes: row.likes_count ?? 0,
    realSaves: row.saves_count ?? 0,
    realViews: row.views_count ?? 0,
    likesBoost: row.likes_boost ?? 0,
    savesBoost: row.saves_boost ?? 0,
    viewsBoost: row.views_boost ?? 0,
  }));
}

/**
 * Bump the real download counter, and record the download where the ADMIN can
 * see it. Never gates the download itself.
 *
 * ── Why the second write exists (owner, 2026-08-10) ──────────────────────────
 * "Make admin see in live activity and download history in admin dashboard when
 * a user downloads a wallpaper from the wallpaper gallery."
 *
 * Wallpaper downloads were counted but never LOGGED. `wallpapers.downloads_count`
 * is a per-wallpaper tally, and the admin dashboard's live activity and download
 * history both read the `downloads` table — which the wallpaper route never
 * wrote to. So an operator watching activity saw video downloads appear in real
 * time and wallpaper downloads not at all, while the gallery's own counters
 * climbed. Two numbers that should agree, disagreeing, with no way to reconcile
 * them from either screen.
 *
 * The row is written in the same shape a media download uses, so it lands in the
 * existing activity feed, the existing history table and the existing totals
 * with no special-casing anywhere downstream. `format: "image"` and a
 * `wallpaper:` source url are what distinguish it when someone wants to.
 */
export async function recordWallpaperDownload(
  id: string,
  meta?: { userId?: string | null; name?: string | null },
): Promise<void> {
  if (getBuiltInWallpaper(id)) return;
  try {
    const admin = createAdminClient();
    const { data } = await admin.from("wallpapers").select("downloads_count").eq("id", id).maybeSingle();
    if (!data) return;
    await admin
      .from("wallpapers")
      .update({ downloads_count: ((data.downloads_count as number) ?? 0) + 1 })
      .eq("id", id);

    /*
      Best-effort and separately caught: a failure to LOG must never roll back
      the counter that did succeed, and neither may cost anyone their file.
    */
    try {
      await admin.from("downloads").insert({
        source_url: `wallpaper:${id}`,
        platform: "generic",
        title: meta?.name ?? "Wallpaper",
        format: "image",
        status: "completed",
        // Null for a signed-out visitor, which the activity feed already renders
        // as "Anonymous" — the same treatment a guest video download gets.
        user_id: meta?.userId ?? null,
      });
    } catch {
      /* activity logging is never worth failing a download over */
    }

    /*
      The uploader hears about it (2026-10-04). Separately caught for the same
      reason the log above is: this is the LAST thing that happens on a path
      whose actual job — handing over a file — already succeeded.

      `userId` is nullable here and that is not an oversight: a wallpaper can be
      downloaded by a signed-out visitor, and the notification says "Someone"
      rather than inventing a name. The sender itself skips curated wallpapers
      and self-downloads.
    */
    try {
      const { notifyWallpaperEngagement } = await import("@/lib/wallpapers-notify");
      await notifyWallpaperEngagement({ wallpaperId: id, action: "download", actorId: meta?.userId ?? null });
    } catch {
      /* a notification is never worth failing a download over */
    }
  } catch {
    /* a missed count must never cost someone their download */
  }
}
