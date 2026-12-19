"use client";

import {
  Check,
  ChevronDown,
  Clock,
  Copy,
  Download,
  Heart,
  Image as ImageIcon,
  LayoutGrid,
  List as ListIcon,
  Loader2,
  Lock,
  LockOpen,
  MoreHorizontal,
  Music,
  Play,
  RotateCcw,
  Trash2,
  Video,
} from "lucide-react";

import { AdSurface } from "@/features/monetization/ad-surface";
import dynamic from "next/dynamic";

/*
  2026-10-19 (owner: History must be lighter than before the redesign): the two sheets a tap opens —
  publish-as-sound and the retry reward gate — are not in History's first load. Each loads on demand
  and is mounted from its first opening on (so its closing animation still plays).
*/
const PublishSoundSheet = dynamic(() => import("@/features/history/publish-sound-sheet").then((m) => m.PublishSoundSheet), { ssr: false });
const RewardedAdGate = dynamic(() => import("@/features/monetization/rewarded-ad").then((m) => m.RewardedAdGate), { ssr: false });
import { useHistoryGridAds, withGridAds } from "./history-grid-self-ads";
import { Fragment, type ComponentType, type ReactNode, useEffect, useMemo, useRef, useState } from "react";

import { SmartThumb } from "@/components/ui/smart-thumb";
import { startDownload } from "@/features/downloads/manager";
import { historyLocked, serverLimit } from "@/features/downloads/limit-state";
import { isPlayable, openPlayerQueue, openPlayerQueueWithAds } from "@/features/downloads/player-store";
import { estimateBytes } from "@/features/history/usage";
import { useGatedRetry } from "@/features/history/use-gated-retry";
import { haptic } from "@/lib/motion/haptics";
import { playSound } from "@/lib/notifications/sound-fx";
import { BRAND_ICONS } from "@/lib/platform-icons";
import { PLATFORMS } from "@/lib/platforms";
import { cn, formatBytes } from "@/lib/utils";
import { Portal } from "@/components/ui/portal";
import { useLongPress } from "@/lib/hooks/use-long-press";
import type { DownloadRecord, MediaKind } from "@/types";
import { DeviceThumb } from "@/features/history/device-thumb";
import { keepHistoryThumb } from "@/features/history/thumb-keep";

/**
 * A story ad after every N media (owner: "after 3 media").
 *
 * Matches the reels cadence deliberately — the two are the same promise to the
 * visitor, and a different number on each surface is a difference nobody asked
 * for.
 */
const HISTORY_STORY_AD_EVERY = 3;


/**
 * Which time-period sections are followed by an in-feed ad, and WHICH SLOT each
 * one is.
 *
 * Owner, 2026-09-01: "in between the time period in history page, the yesterday
 * ending that divides the week … and add a new time zone of last week and add a
 * slot there".
 *
 * Two placements, at the two natural divisions — where Yesterday gives way to
 * the week, and where Last week gives way to Earlier. Named by BUCKET KEY rather
 * than by index so a section that is empty (and therefore filtered out) cannot
 * shift an ad onto a different boundary than the one asked for.
 *
 * 🔴 A MAP, NOT A SET, AND THAT IS THE WHOLE FIX (owner, 2026-09-01: "exoclick
 * requires each link, each page"). This was `new Set(["yesterday","lastweek"])`
 * feeding `slot="historyfeed"` to both, so both placements resolved to the same
 * configured zone id. ExoClick batches every placement on a page into ONE
 * request and refuses to serve a zone twice in it — the API answers
 * `{"zones":[null,null]}` — so the second slot could never fill, and before the
 * zone claim shipped it took the first one down with it. Two placements, two
 * slots, two admin fields, two zones.
 */
/*
  🔴 THE BOUNDARIES MOVED UP ONE (owner, 2026-09-01: "the history banner doesn't
  show between yesterday and today. Also it doesn't show between last week and
  this week").

  They were keyed on `yesterday` and `lastweek`, and this map renders AFTER the
  named section — so the units sat between Yesterday and This week, and between
  Last week and Earlier. One section lower than described, at both boundaries.

  Keyed on `today` and `week` they land where the owner is looking: between
  Today and Yesterday, and between This week and Last week.

  ⚠️ A boundary only exists when the section ABOVE it does. An account with
  nothing downloaded today has no Today section, so there is no Today/Yesterday
  seam to put an ad in and the slot correctly renders nothing — which is a second
  reason these can look missing, and is not a bug.
*/
const AD_AFTER_GROUP = new Map<string, string>([
  ["today", "historyfeed"],
  ["week", "historyfeedlastweek"],
]);


/**
 * The iOS-Photos-style download gallery — a Grid ⇄ List toggle, a 2–5 column
 * picker, and a sort control (Recent / Alphabetical / Largest / Top platform),
 * with view prefs persisted per-browser. Tapping any tile opens the story-style
 * player QUEUE so the whole gallery can be swiped through. Shared by the landing
 * history (HistoryPanel) and the signed-in Downloads page so both look identical
 * (owner). Callers pass ALREADY-FILTERED items (tab/search); the gallery owns the
 * sort + view.
 */

export type SortKey = "time" | "az" | "size" | "platform";
export type ViewMode = "grid" | "list";

/** Premium tactile feedback fired on every history control — a soft haptic + the
 *  same nav "tap" tone the bottom nav uses (owner: "haptic sound in all the buttons
 *  in the history page"). */
function tap() {
  haptic("light");
  playSound("tap");
}

const KIND_ICON: Record<MediaKind, ComponentType<{ className?: string }>> = {
  video: Video,
  audio: Music,
  image: ImageIcon,
};

export const SORTS: { key: SortKey; label: string }[] = [
  { key: "time", label: "Recent" },
  { key: "az", label: "Alphabetical" },
  { key: "size", label: "Largest" },
  { key: "platform", label: "Top platform" },
];

export const COLUMN_CHOICES = [2, 3, 4, 5] as const;

/**
 * Roughly how much of a caption survives one clamped line on a grid tile.
 *
 * Only decides whether to render the "…more" cue — the CLAMP itself is CSS and
 * always exact. A character count cannot know the real wrap point (font, tile
 * width, column count all move it), so this is deliberately conservative: a
 * caption near the boundary may show "…more" with almost nothing hidden, which
 * is a far better failure than hiding the cue on a caption that IS cut off.
 */
const CAPTION_PREVIEW_CHARS = 40;

export const VIEW_KEY = "frenz:gallery-view";
export const COLS_KEY = "frenz:gallery-cols";
/** A saved view preference, read synchronously (client-only: this gallery paints only after the local history loads). */
export function readPref(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export const SORT_KEY = "frenz:gallery-sort";

/** `137` → `2:17`. Used for the duration chip on a history tile. */
function formatClock(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const mm = h > 0 ? String(m).padStart(2, "0") : String(m);
  return `${h > 0 ? `${h}:` : ""}${mm}:${String(sec).padStart(2, "0")}`;
}

function timeAgo(ts: number): string {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return "just now";
  const m = s / 60;
  if (m < 60) return `${Math.floor(m)}m ago`;
  const h = m / 60;
  if (h < 24) return `${Math.floor(h)}h ago`;
  const d = h / 24;
  if (d < 7) return `${Math.floor(d)}d ago`;
  return new Date(ts).toLocaleDateString();
}

function formatDateTime(ts: number): { date: string; time: string } {
  const d = new Date(ts);
  const thisYear = d.getFullYear() === new Date().getFullYear();
  return {
    date: d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(thisYear ? {} : { year: "numeric" }) }),
    time: d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }),
  };
}

/** Sort a copy of `items`. "Top platform" ranks by how many downloads each
 *  platform has (most first), then newest within it. */
export function sortItems(items: DownloadRecord[], sort: SortKey): DownloadRecord[] {
  const arr = [...items];
  if (sort === "az") return arr.sort((a, b) => a.title.localeCompare(b.title));
  if (sort === "size") return arr.sort((a, b) => estimateBytes(b) - estimateBytes(a));
  if (sort === "platform") {
    const counts = new Map<string, number>();
    for (const it of arr) counts.set(it.platform, (counts.get(it.platform) ?? 0) + 1);
    return arr.sort((a, b) => {
      const d = (counts.get(b.platform) ?? 0) - (counts.get(a.platform) ?? 0);
      if (d) return d;
      if (a.platform !== b.platform) return a.platform.localeCompare(b.platform);
      return b.createdAt - a.createdAt;
    });
  }
  return arr.sort((a, b) => b.createdAt - a.createdAt);
}

export interface GallerySelection {
  active: boolean;
  selected: Set<string>;
  onToggle: (id: string) => void;
}

export function MediaGallery({
  items,
  onToggleFavorite,
  onRemove,
  initialGrid = 18,
  initialList = 8,
  emptyText = "No downloads yet.",
  groupByDay = false,
  selection,
  frenz,
  onMakePrivate,
  onMakePublic,
  openId,
}: {
  items: DownloadRecord[];
  onToggleFavorite: (id: string) => void;
  onRemove: (id: string) => void;
  /** PRIVATE HISTORY (0354): "Move to Private" in an item's menu. Absent = the action isn't offered. */
  onMakePrivate?: (item: DownloadRecord) => void;
  /** PRIVATE HISTORY: a private item's "Unlock and return to History". */
  onMakePublic?: (item: DownloadRecord) => void;
  /** Open this record's player as soon as it is in the list (a private item tapped before the PIN was entered). */
  openId?: string | null;
  initialGrid?: number;
  initialList?: number;
  emptyText?: string;
  /** Break the grid into Today / Yesterday / This week / Earlier sections, each
   *  with a count and collapsible (the history reference,
   *  public/new downloadhistory.jpg). Only meaningful with the Recent sort — any
   *  other order would put the same day in several places, so it's ignored. */
  groupByDay?: boolean;
  /** Multi-select mode: tiles toggle instead of opening the player. */
  selection?: GallerySelection;
  /**
   * The redesigned History (owner's screenshot, 2026-10-18): no toolbar here — sort, view and
   * columns live behind the page's one options button and arrive as `controls`; the grid runs
   * edge to edge; tiles show only the type icon and the source, with the caption and the actions
   * on a long press; and a long list loads more as you scroll, not with a "Show more" button.
   */
  frenz?: { sort: SortKey; view: ViewMode; cols: number };
}) {
  /*
    Paid tiles in the grid, every 4th square (owner, 2026-10-09). Resolved once
    for the whole gallery; nothing renders without a live campaign. Left out
    while selecting, where every square must be something you can pick.
  */
  const slotAds = useHistoryGridAds();
  const gridAds = selection?.active ? ({ status: "pending" } as const) : slotAds;


  const [view, setView] = useState<ViewMode>(() => (readPref(VIEW_KEY) === "list" ? "list" : "grid"));
  /*
    TWO columns by default (owner, 2026-08-09: "make the grid cols selectable,
    grid cols 2 as default").

    The reference image is drawn at three, and three is what this defaulted to —
    but at three, on a phone, a downloaded video is a 110px thumbnail with a
    one-line title under it, and you cannot tell two clips of the same creator
    apart. Two is the width at which a thumbnail is actually a preview. The
    picker is right there for anyone who wants to see more at once, and the
    choice persists per browser.
  */
  /*
    The saved choice is read BEFORE the first paint (owner 2026-10-12: "I set up the history
    for grid 3 and each time I enter it shows 2 grid for a while"). It used to be read in an
    effect after mount, so every entry painted the default first and then jumped.
  */
  const [cols, setCols] = useState<number>(() => {
    const c = Number(readPref(COLS_KEY));
    return COLUMN_CHOICES.includes(c as (typeof COLUMN_CHOICES)[number]) ? c : 2;
  });
  const [sort, setSort] = useState<SortKey>(() => {
    const v = readPref(SORT_KEY);
    return v && SORTS.some((o) => o.key === v) ? (v as SortKey) : "time";
  });
  const [limit, setLimit] = useState(initialGrid);
  // Feature 15 Part 7 — one sheet instance for the whole gallery (grid + list
  // both open it via the same handler), rather than one per tile.
  const [publishTarget, setPublishTarget] = useState<DownloadRecord | null>(null);
  /* Retries go through the same reward-ad policy a first attempt does — see
     use-gated-retry.ts. One instance for the whole gallery. */
  const retry = useGatedRetry();
  // mounted from their first opening on (see the dynamic imports above)
  const [publishOpened, setPublishOpened] = useState(false);
  const [gateOpened, setGateOpened] = useState(false);
  useEffect(() => {
    if (publishTarget) setPublishOpened(true);
  }, [publishTarget]);
  useEffect(() => {
    if (retry.gated) setGateOpened(true);
  }, [retry.gated]);


  const persist = (key: string, value: string) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* ignore */
    }
  };

  // frenz mode: the page's options menu owns these (the persisted prefs still seed the page's own state)
  const effSort = frenz?.sort ?? sort;
  const effView = frenz?.view ?? view;
  const effCols = frenz?.cols ?? cols;
  const sorted = useMemo(() => sortItems(items, effSort), [items, effSort]);
  /*
    The first screenful loads EAGERLY (owner 2026-10-12: grey tiles "for a while" on every
    entry). Lazy images wait for layout + an intersection pass before they even ask the
    (already warm) cache, which on iOS is a visible beat of grey. Only the first rows —
    what is on screen at entry — skip that; everything below stays lazy, section by
    section (the 2026-10-09 rule: never load the whole history at once).
  */
  const eagerIds = useMemo(() => new Set(sorted.slice(0, effCols * 5).map((r) => r.id)), [sorted, effCols]);
  const initial = effView === "grid" ? initialGrid : initialList;
  const shown = sorted.slice(0, limit);

  /*
    Day groups. Only for the Recent sort — under "Largest" or "Alphabetical" the
    same day would appear in several places, so a "Today" heading would be a lie.
    Grouping shows EVERYTHING rather than paging, because the headings are the
    way you navigate a long history; a "Show more" under them would fight that.
  */
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const grouped = useMemo(() => {
    if (!groupByDay || effSort !== "time") return null;
    const midnight = new Date();
    midnight.setHours(0, 0, 0, 0);
    const today = midnight.getTime();
    const yesterday = today - 86_400_000;
    const week = today - 6 * 86_400_000;
    /*
      "Last week" (owner, 2026-09-01: "add a new time zone of last week").
      The seven days before "This week" — so the two together cover a fortnight
      and "Earlier" starts where a reader stops thinking in weeks at all.
    */
    const lastWeek = today - 13 * 86_400_000;

    const buckets: { key: string; label: string; items: DownloadRecord[] }[] = [
      { key: "today", label: "Today", items: [] },
      { key: "yesterday", label: "Yesterday", items: [] },
      { key: "week", label: "This week", items: [] },
      { key: "lastweek", label: "Last week", items: [] },
      { key: "earlier", label: "Earlier", items: [] },
    ];
    for (const item of sorted) {
      const t = item.createdAt;
      const bucket = t >= today ? 0 : t >= yesterday ? 1 : t >= week ? 2 : t >= lastWeek ? 3 : 4;
      buckets[bucket]!.items.push(item);
    }
    return buckets.filter((b) => b.items.length > 0);
  }, [groupByDay, effSort, sorted]);
  /*
    🔴 AT THE FREE LIMIT, HISTORY DOESN'T PLAY (owner 2026-12-19). Watching never counts toward the limit, but once a free
    account (or this phone) has used today's or this week's downloads, every play here opens the hard "Upgrade to Pro to
    watch your History" sheet instead. The server's counters decide (limit-state.ts serverLimit), asked as History opens
    so the first tap doesn't wait.
  */
  useEffect(() => {
    void serverLimit();
  }, []);
  const openAt = (idx: number) => {
    haptic("light");
    void historyLocked().then((locked) => {
      if (!locked) playAt(idx);
    });
  };
  const playAt = (idx: number) => {
    /*
      A failed / cancelled record is never played (owner, 2026-11-27: "failed download still plays on history and users
      still save through history"). Tapping it RETRIES it — through the same reward gate and daily cap as its Retry button
      (useGatedRetry), never a free play. The player store refuses it too (player-store.ts isPlayable).
    */
    const tapped = sorted[idx];
    if (tapped && !isPlayable(tapped)) {
      retry.begin(tapped);
      return;
    }
    /*
      History is the ONLY surface that opens the queue with story ads.
      Continue Watching, the review player and the floating card all call
      `openPlayerQueue` and never see one.
    */
    // a Private History item is watched on its own, without story ads
    if (tapped?.private) return openPlayerQueue(sorted, idx);
    openPlayerQueueWithAds(sorted, idx, HISTORY_STORY_AD_EVERY);
  };

  // a private item tapped while locked opens the moment the PIN has let it into the list — once per id
  const openedId = useRef<string | null>(null);
  useEffect(() => {
    if (!openId || openedId.current === openId) return;
    const idx = sorted.findIndex((r) => r.id === openId);
    if (idx < 0) return;
    openedId.current = openId;
    void historyLocked().then((locked) => !locked && openPlayerQueue(sorted, idx));
  }, [openId, sorted]);

  /*
    Deep-link review (owner, 2026-08-04): the download-complete card links here
    with `?review=<id>` instead of opening its own isolated player, so the clip
    is reviewed in history with the whole library as its queue.

    Runs ONCE per id: the ref guard stops the player reopening every time
    `sorted` changes (a sort switch, a new download landing) — which would yank
    a visitor who had already closed it straight back in. The query param is
    then stripped with `replaceState`, so a refresh or a Back doesn't replay it.
    A missing id simply does nothing; history is already the right place to be.
  */
  const reviewed = useRef<string | null>(null);
  useEffect(() => {
    if (typeof window === "undefined" || sorted.length === 0) return;
    const id = new URLSearchParams(window.location.search).get("review");
    if (!id || reviewed.current === id) return;
    reviewed.current = id;
    const idx = sorted.findIndex((item) => item.id === id);
    if (idx >= 0) void historyLocked().then((locked) => !locked && openPlayerQueue(sorted, idx));
    const url = new URL(window.location.href);
    url.searchParams.delete("review");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    // `sorted` is intentionally the only dependency — see the note above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sorted]);

  // frenz mode: the next page loads as the end comes near (owner: "infinite scroll instead of page numbers")
  const moreRef = useRef<HTMLDivElement | null>(null);
  const hasMore = sorted.length > limit;
  useEffect(() => {
    if (!frenz || !hasMore) return;
    const el = moreRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setLimit((n) => n + initial);
    }, { rootMargin: "600px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [frenz, hasMore, initial]);

  return (
    <div>
      {/* Controls: sort · view · (grid) columns — in frenz mode they live in the page's options menu */}
      {frenz ? null : (
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label className="inline-flex h-11 items-center gap-2 rounded-xl bg-secondary/60 px-3.5 text-sm shadow-sm ring-1 ring-inset ring-border/40">
          <span className="text-muted-foreground">Sort</span>
          <select
            value={sort}
            onChange={(e) => { tap(); const s = e.target.value as SortKey; setSort(s); persist(SORT_KEY, s); setLimit(initial); }}
            aria-label="Sort downloads"
            className="bg-transparent font-semibold text-foreground outline-none"
          >
            {SORTS.map((o) => (
              <option key={o.key} value={o.key}>{o.label}</option>
            ))}
          </select>
        </label>

        <div className="inline-flex rounded-xl bg-secondary/60 p-1 shadow-sm ring-1 ring-inset ring-border/40">
          <ViewButton active={view === "grid"} label="Grid" onClick={() => { setView("grid"); persist(VIEW_KEY, "grid"); setLimit(initialGrid); }}>
            <LayoutGrid className="h-4 w-4" />
          </ViewButton>
          <ViewButton active={view === "list"} label="List" onClick={() => { setView("list"); persist(VIEW_KEY, "list"); setLimit(initialList); }}>
            <ListIcon className="h-4 w-4" />
          </ViewButton>
        </div>

        {view === "grid" ? (
          <div className="inline-flex items-center gap-1 rounded-xl bg-secondary/60 p-1 shadow-sm ring-1 ring-inset ring-border/40">
            {COLUMN_CHOICES.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => { tap(); setCols(n); persist(COLS_KEY, String(n)); }}
                aria-label={`${n} columns`}
                aria-pressed={cols === n}
                className={cn(
                  "h-9 w-9 rounded-xl text-sm font-bold tabular-nums transition duration-150 active:scale-[0.9]",
                  cols === n ? "bg-background text-foreground shadow-sm ring-1 ring-inset ring-border/60" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {n}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      )}

      {/*
        🔴 NO VAST SLOT HERE (owner, 2026-08-30: "the history above grid
        showing in vertical instead of horizontal … i only said a horizontal
        outstream video").

        An `AdSurface` for `history_above_grid` was left rendering beside the
        outstream tag above. That zone is shared-ID eligible, so it filled
        with the 9:16 VERTICAL creative every other ExoClick zone serves —
        which is the tall unit that appeared here. Two ad slots stacked, one
        of them the wrong shape entirely.

        The top of the history feed takes the horizontal outstream tag and
        nothing else. The zone stays declared so it can be seeded
        deliberately later, but it is no longer rendered here.
      */}

      {sorted.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border/70 p-8 text-center text-sm text-muted-foreground">{emptyText}</p>
      ) : effView === "grid" && grouped ? (
        <div className={frenz ? "space-y-4" : "space-y-5"}>
          {grouped.map((g) => (
            /*
              🔴 `content-visibility: auto` per day section (owner, 2026-08-10:
              "the history is taking time to navigate because of load when there
              are too many history").

              The diagnosis, from the code above: the grouped view deliberately
              renders EVERYTHING — and that is the right call, because the day
              headings are how you navigate a long history and a "Show more"
              under them would fight the thing that makes them useful. Paging
              here would trade a real navigation aid for a loading trick.

              So the fix keeps every item in the DOM and makes the OFF-SCREEN
              ones free. `content-visibility: auto` lets the browser skip
              layout, paint and image decode for a section until it approaches
              the viewport. Nothing is removed: scroll height, in-page find,
              Select-all and anchor scrolling all still see the whole list,
              which is exactly what a virtualised list would have broken.

              `contain-intrinsic-size: auto 420px` is the placeholder height
              used before a section has ever been rendered; the `auto` keyword
              makes the browser remember each section's REAL height afterwards,
              so the scrollbar stops jumping after the first pass. Without a
              stated size the sections would collapse to zero and the page would
              have no scrollable length at all.

              Thumbnails are already `loading="lazy"`, which stopped the
              network cost but not the DOM/layout cost — a hundred tiles are
              still a hundred trees to build and hydrate. This is the half that
              was missing.
            */
            <Fragment key={g.key}>
              <section
              className="[content-visibility:auto] [contain-intrinsic-size:auto_420px]"
            >
              <button
                type="button"
                onClick={() => { tap(); setCollapsed((c) => ({ ...c, [g.key]: !c[g.key] })); }}
                aria-expanded={!collapsed[g.key]}
                className={cn("mb-2 flex w-full items-center justify-between gap-3 text-left", frenz && "frenz-ui min-h-11 px-1")}
              >
                <span className={frenz ? "font-heading text-xl font-bold tracking-[-0.5px] text-frenz-ink" : "text-lg font-bold tracking-tight"}>{g.label}</span>
                <span className={cn("flex items-center gap-1.5 text-sm", frenz ? "font-semibold text-frenz-muted" : "text-muted-foreground")}>
                  {g.items.length} item{g.items.length === 1 ? "" : "s"}
                  <ChevronDown className={cn("h-4 w-4 transition-transform", collapsed[g.key] && "-rotate-90")} />
                </span>
              </button>
              {collapsed[g.key] ? null : (
                <div className={frenz ? "-mx-2 grid gap-0.5 sm:mx-0 sm:gap-1" : "grid gap-1.5 sm:gap-2"} style={{ gridTemplateColumns: `repeat(${effCols}, minmax(0, 1fr))` }}>
                  {withGridAds(
                    g.items.map((item) => (
                      <GalleryTile
                        frenz={!!frenz}
                        key={item.id}
                        item={item}
                        eager={eagerIds.has(item.id)}
                        onOpen={() => openAt(sorted.indexOf(item))}
                        onToggleFavorite={() => onToggleFavorite(item.id)}
                        onRemove={() => onRemove(item.id)}
                        onPublishSound={() => setPublishTarget(item)}
                        onRetry={() => retry.begin(item)}
                        onMakePrivate={onMakePrivate ? () => onMakePrivate(item) : undefined}
                        onMakePublic={onMakePublic ? () => onMakePublic(item) : undefined}
                        selection={selection}
                      />
                    )),
                    gridAds,
                    grouped.indexOf(g),
                    !!frenz,
                  )}
                </div>
              )}
              </section>
              {/*
                🔴 IN-FEED AD, BETWEEN THE TIME PERIODS (owner, 2026-09-01: "put
                an ad slot … in between the time period in history page, the
                yesterday ending that divides the week … and add a new time zone
                of last week and add a slot there").

                OUTSIDE the <section>, deliberately. Each section carries
                `content-visibility: auto`, which lets the browser skip layout and
                paint for it while off-screen — and an ad slot inside one would be
                skipped with it, so the loader would be filling a placeholder the
                browser has not laid out. A sibling between sections is both the
                position asked for and the only place the unit is always real.

                An outstream tag is a GOOD fit here, unlike above the grid: their
                viewability rule wants the slot scrolled into view, and a reader
                moving between time periods is doing exactly that.

                Each boundary renders ITS OWN slot id, which resolves to its own admin field.
              */}
              {(() => {
                const adSlot = AD_AFTER_GROUP.get(g.key);
                return adSlot ? (
                  <div className="-mx-2 px-1.5 sm:-mx-4">
                    {/*
                      🔴 ANY NETWORK HERE (owner, 2026-09-01:
                      "make the in feed slot, history period separator ... to be
                      able to use adsense and adsterra banner iframe and social
                      link and native ad").

                      `history_between_periods` is an ordinary AD ZONE, so it is
                      configured as a ROW in the ads table and can carry an
                      AdSense unit, an Adsterra banner iframe, a social-link or a
                      native row — all the formats the registry already supports.
                      One zone at both boundaries is fine for these networks and
                      is what `landing_section_break` already does eight times on
                      the landing page.

                      Both render: an operator may run one, the other, or
                      neither, and each collapses to nothing when it has no ad.
                      Filling both is a deliberate choice, not an accident.
                    */}
                    {/* one unit since HilltopAds was removed (2026-12-05) — no rotation to run */}
                    <AdSurface zone="history_between_periods" maxWidth="max-w-3xl" />
                  </div>
                ) : null;
              })()}
            </Fragment>
          ))}
        </div>
      ) : effView === "grid" ? (
        <div className={frenz ? "-mx-2 grid gap-0.5 sm:mx-0 sm:gap-1" : "grid gap-1.5 sm:gap-2"} style={{ gridTemplateColumns: `repeat(${effCols}, minmax(0, 1fr))` }}>
          {withGridAds(
            shown.map((item, i) => (
              <GalleryTile frenz={!!frenz} key={item.id} item={item} eager={i < effCols * 5} onOpen={() => openAt(i)} onToggleFavorite={() => onToggleFavorite(item.id)} onRemove={() => onRemove(item.id)} onPublishSound={() => setPublishTarget(item)} onRetry={() => retry.begin(item)} onMakePrivate={onMakePrivate ? () => onMakePrivate(item) : undefined} onMakePublic={onMakePublic ? () => onMakePublic(item) : undefined} selection={selection} />
            )),
            gridAds,
            0,
            !!frenz,
          )}
        </div>
      ) : (
        <div className={frenz ? "-mx-2 overflow-hidden border-y border-frenz-line bg-frenz-card sm:mx-0 sm:rounded-2xl sm:border" : "overflow-hidden rounded-2xl border border-border/70 bg-card"}>
          {shown.map((item, i) => (
            <ListRow key={item.id} item={item} onOpen={() => openAt(i)} onToggleFavorite={() => onToggleFavorite(item.id)} onRemove={() => onRemove(item.id)} onPublishSound={() => setPublishTarget(item)} onRetry={() => retry.begin(item)} onMakePrivate={onMakePrivate ? () => onMakePrivate(item) : undefined} onMakePublic={onMakePublic ? () => onMakePublic(item) : undefined} selection={selection} />
          ))}
        </div>
      )}

      {/* Grouped view renders everything under its headings, so paging would
          only get in the way of them. */}
      {grouped && effView === "grid" ? null : frenz ? (
        hasMore ? <div ref={moreRef} aria-hidden className="h-px" /> : null
      ) : sorted.length > limit ? (
        <div className="mt-5 text-center">
          <button type="button" onClick={() => setLimit((n) => n + initial)} className="inline-flex items-center gap-2 rounded-xl border border-border bg-card px-5 py-2.5 text-sm font-semibold shadow-soft transition hover:bg-secondary">
            Show more ({sorted.length - limit})
          </button>
        </div>
      ) : sorted.length > initial ? (
        <div className="mt-5 text-center">
          <button type="button" onClick={() => setLimit(initial)} className="text-sm font-medium text-muted-foreground transition hover:text-foreground">
            Show less
          </button>
        </div>
      ) : null}

      {publishOpened ? <PublishSoundSheet open={!!publishTarget} onClose={() => setPublishTarget(null)} item={publishTarget} /> : null}

      {/*
        Reward gate for RETRIES (owner, 2026-08-24: "every retry downloads should
        follow same ad system like others"). Both retry controls route through
        `useGatedRetry`, which asks the same `rewardAdsFor` policy a first attempt
        does — so a large video retry costs an ad and a single image never does.
        Mounted once here rather than per tile: one gate for the whole gallery,
        and a tile that scrolls out of view mid-ad cannot take the ad with it.
      */}
      {gateOpened ? <RewardedAdGate
        open={retry.gated}
        durationSec={retry.ads[0]?.durationSec ?? 30}
        skipAfterSec={retry.ads[0]?.skipAfterSec ?? null}
        step={retry.ads.length > 1 ? 1 : undefined}
        totalSteps={retry.ads.length > 1 ? retry.ads.length : undefined}
        onReward={retry.grantOne}
        onCancel={retry.cancel}
      /> : null}
    </div>
  );
}

/** iOS-Photos-style square tile. */
/**
 * One history tile — built to public/mainhistorypage.jpg.
 *
 * The reference's anatomy, corner by corner:
 *   top-left     a small rounded badge for what the item IS
 *   top-right    a circular "…" that opens the item's actions
 *   bottom-left  a media glyph and, for a video, its length
 *   bottom       the title over a scrim
 *
 * ── Why "…" replaced the heart ────────────────────────────────────────────────
 * The heart was the only action a tile had, so everything else — copy the link,
 * download it again, remove it — lived exclusively in List view. Someone in Grid
 * view had no way to reach them at all. The menu keeps favouriting as its first
 * entry and gives the other three a home, which is what the reference's "…"
 * implies and what the page was missing.
 *
 * ── Why the duration is sometimes absent ──────────────────────────────────────
 * `durationSeconds` is only known when the extractor reported it, and every
 * record saved before that field existed has none. A missing length shows the
 * glyph alone, exactly as the reference's photo tiles do — never "0:00", which
 * would be a statement about the file rather than a gap in what we know.
 */
function GalleryTile({
  frenz = false,
  item,
  eager = false,
  onOpen,
  onToggleFavorite,
  onRemove,
  onPublishSound,
  onRetry,
  onMakePrivate,
  onMakePublic,
  selection,
}: {
  item: DownloadRecord;
  onMakePrivate?: () => void;
  onMakePublic?: () => void;
  /** on screen at entry — the thumbnail loads now, not after an intersection pass */
  eager?: boolean;
  onOpen: () => void;
  onToggleFavorite: () => void;
  onRemove: () => void;
  onPublishSound: () => void;
  /* Retry a failed/cancelled record THROUGH the reward gate — never call
     startDownload directly from a retry control, or the ad policy is skipped
     (owner, 2026-08-24). Supplied by MediaGallery via useGatedRetry. */
  onRetry: () => void;
  selection?: GallerySelection;
  /** The redesigned History's tile — see MediaGallery's `frenz`. */
  frenz?: boolean;
}) {
  const platform = PLATFORMS[item.platform] ?? PLATFORMS.generic;
  const Icon = BRAND_ICONS[item.platform];
  const KindIcon = KIND_ICON[item.kind] ?? Video;
  const selecting = !!selection?.active;
  const picked = !!selection?.selected.has(item.id);
  const [menuOpen, setMenuOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  /* Absent status means completed (types/index.ts) — a bare `!== "completed"`
     would badge every pre-2026-08-23 record in the visitor's own localStorage
     as failed. */
  const isRetryable = (item.status ?? "completed") !== "completed";
  /* Same payload the tile menu's "Download again" submits — kept as one
     function so the two can't drift into re-submitting different things. */
  const retry = () =>
    startDownload({
      url: item.url,
      formatId: item.formatId,
      kind: item.kind,
      title: item.title,
      thumbnail: item.thumbnail,
      platform: item.platform,
      platformName: item.platformName,
      creator: item.creator ?? null,
      qualityLabel: item.qualityLabel,
      durationSeconds: item.durationSeconds ?? null,
      directUrl: item.directUrl ?? undefined,
    });

  // Close on any outside tap. A menu pinned to a tile in a scrolling grid that
  // stays open while you scroll away is worse than no menu.
  useEffect(() => {
    if (!menuOpen) return;
    const close = () => setMenuOpen(false);
    window.addEventListener("scroll", close, true);
    window.addEventListener("pointerdown", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("pointerdown", close);
    };
  }, [menuOpen]);

  // frenz: a long press opens the caption and the actions (they left the tile's face)
  const hold = useLongPress(() => setMenuOpen(true));
  return (
    <div className={cn("group relative overflow-hidden bg-black/40", frenz ? "aspect-[3/4] sm:rounded-lg" : "aspect-square rounded-2xl", picked && "ring-2 ring-inset ring-primary")}>
      <button
        type="button"
        {...(frenz && !selecting ? hold : {})}
        // In select mode the whole tile toggles instead of opening the player —
        // otherwise picking items would launch a video on every tap.
        onClick={selecting ? () => { tap(); selection!.onToggle(item.id); } : onOpen}
        aria-label={selecting ? `${picked ? "Deselect" : "Select"} ${item.title}` : `Watch ${item.title}`}
        aria-pressed={selecting ? picked : undefined}
        className="absolute inset-0 h-full w-full"
      >
        <SmartThumb src={item.thumbnail} alt="" eager={eager} onLoaded={item.private ? undefined : keepHistoryThumb} className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.04]" fallback={<DeviceThumb item={item} className="h-full w-full" fallback={<KindIcon className="h-7 w-7" />} />} />
        {frenz ? (
          /* only what the item is and where it came from (owner's screenshot): the type icon and the source */
          <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-gradient-to-t from-black/70 to-transparent px-2 pb-1.5 pt-8 text-white">
            <KindIcon className="h-4 w-4 shrink-0 drop-shadow" aria-hidden />
            <span className="truncate text-[11px] font-bold drop-shadow">{item.platformName}</span>
          </span>
        ) : (
        <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/25 to-transparent px-2 pb-1.5 pt-10">
          {/* The duration chip sits ABOVE the title, as in the reference. */}
          <span className="mb-1 flex items-center gap-1 text-[11px] font-semibold text-white/90">
            <KindIcon className="h-3.5 w-3.5 drop-shadow" />
            {item.kind === "video" && item.durationSeconds ? formatClock(item.durationSeconds) : null}
          </span>
          {/*
            ── ONE line, ellipsised (owner, 2026-08-09) ────────────────────────
            "media caption in history page shouldn't show everything, it should
            only show one line with three dots."

            🔴 The class was `line-clamp-1 block`, and those CANCEL EACH OTHER.
            `line-clamp-1` works by setting `display: -webkit-box`; `block` sets
            `display: block`. Both are single-class selectors, so specificity
            ties and the LATER rule in the stylesheet wins — and Tailwind emits
            `.block` after `.line-clamp-1` (verified by running the Tailwind CLI
            over both). The clamp was silently dead, so a TikTok caption — which
            is what `title` is for a downloaded slideshow — rendered in full and
            covered the entire thumbnail.

            `line-clamp-1` alone is already block-level. Never pair the two.
          */}
          <span className="line-clamp-1 text-left text-[11px] font-medium text-white/95">{item.title}</span>
          {/*
            "…more" — the affordance for the rest (owner: "three dots at the
            caption for see more that opens the media and caption").

            Not a separate control: the whole tile is already a button that
            opens the player, and the player shows the caption in full. A second
            tap target inside a 50%-width tile would be a mis-tap generator, so
            this is a LABEL that says where the rest is, on the thing you were
            going to tap anyway. Shown only when the text is actually cut off.
          */}
          {item.title.length > CAPTION_PREVIEW_CHARS ? (
            <span aria-hidden className="mt-0.5 block text-left text-[10px] font-semibold text-white/70">
              …more
            </span>
          ) : null}
        </span>
        )}
        {/*
          🔴 No `backdrop-blur` on anything that repeats per tile (owner,
          2026-08-10: performance on the history page).

          `backdrop-filter` is not a paint, it is a separate GPU pass that
          re-samples everything behind the element. One of those is cheap. This
          gallery renders a hundred-plus tiles and each carried up to three —
          the play disc, the menu button and the favourite heart — so a scroll
          asked the compositor for a few hundred blur passes per frame. That is
          a phone getting hot for chrome nobody is looking at.

          The blur was also doing almost no work: these chips sit on TOP of a
          photo, and what makes the glyph readable is the dark fill, not the
          blur behind it. The fills are two stops stronger to make that
          explicit, which is a better contrast guarantee over a bright
          thumbnail than the blur ever was.

          This disc is `opacity-0` until hover, and that does NOT save anything:
          a backdrop-filter still promotes the element to its own layer at zero
          opacity, and on a touch device there is no hover, so it was pure cost
          forever. The dialog menu below keeps its blur — one element, only
          while open.
        */}
        <span className="absolute inset-0 flex items-center justify-center opacity-0 transition group-hover:opacity-100">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/60 text-white">
            <Play className="ml-0.5 h-5 w-5 fill-white" />
          </span>
        </span>
      </button>

      {frenz ? null : (
      <span className={cn("pointer-events-none absolute left-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br text-white shadow", platform.accent)}>
        {Icon ? <Icon className="h-3.5 w-3.5" /> : <KindIcon className="h-3.5 w-3.5" />}
      </span>
      )}

      {/*
        FAILED / CANCELLED, IN GRID VIEW TOO (owner, 2026-08-23: "i dont see the
        failed cancelled in history to retry").

        The list row had a badge from the start; this tile had nothing, and Grid
        is the view this gallery opens in — so on the default screen a failed
        download was indistinguishable from a file the visitor actually has.
        Retry is a real button rather than a menu entry for the same reason it
        is one in the list row: the whole point of keeping the record is that
        getting the file is one obvious tap away.

        Hidden while selecting, matching every other per-tile control — a
        button that starts a download beside a selection you are still building
        is a mis-tap with a real consequence.
      */}
      {isRetryable && !selecting ? (
        <span className="absolute inset-x-1.5 bottom-1.5 flex items-center gap-1.5">
          <span
            className={cn(
              "shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white",
              item.status === "failed" ? "bg-rose-600/90" : "bg-black/70",
            )}
          >
            {item.status === "failed" ? "Failed" : "Cancelled"}
          </span>
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); tap(); onRetry(); }}
            onPointerDown={(e) => e.stopPropagation()}
            aria-label={`Retry ${item.title}`}
            className="inline-flex flex-1 items-center justify-center gap-1 rounded-md bg-white/95 px-1.5 py-0.5 text-[10px] font-bold text-neutral-900 transition active:scale-[0.94]"
          >
            <RotateCcw className="h-3 w-3" />
            Retry
          </button>
        </span>
      ) : null}

      {/* In select mode the corner shows the tick instead of the menu — opening
          a menu mid-selection is an easy mis-tap with an annoying result. */}
      {selecting ? (
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full ring-2 ring-white/80 transition",
            picked ? "bg-primary text-primary-foreground" : "bg-black/30",
          )}
        >
          {picked ? <Check className="h-3.5 w-3.5" /> : null}
        </span>
      ) : (
        <>
          {(
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); tap(); setMenuOpen((o) => !o); }}
            onPointerDown={(e) => e.stopPropagation()}
            aria-label={`Actions for ${item.title}`}
            aria-expanded={menuOpen}
            className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white transition duration-150 hover:bg-black/70 active:scale-[0.85]"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
          )}

          {/* A favourite is worth seeing at a glance without opening anything,
              so it keeps a corner of its own once it is set. */}
          {/* PRIVATE HISTORY: a subtle lock and "Private" on every private tile */}
          {item.private ? (
            <span aria-label="Private" className={cn("pointer-events-none absolute top-1.5 flex h-6 items-center gap-1 rounded-full bg-black/55 px-2 text-[10.5px] font-semibold text-white", frenz ? "left-1.5" : "left-9")}>
              <Lock className="h-3 w-3" aria-hidden />
              Private
            </span>
          ) : null}

          {item.favorite && !frenz ? (
            <span aria-hidden className="pointer-events-none absolute right-1.5 top-10 flex h-6 w-6 items-center justify-center rounded-full bg-black/55">
              <Heart className="h-3.5 w-3.5 fill-rose-500 text-rose-500" />
            </span>
          ) : null}

          {menuOpen ? (
            <MaybePortal on={frenz}>
            {/* frenz: the long-press menu is a sheet from the bottom (a 3-across tile is too narrow for it).
                Portalled: the day sections' content-visibility would otherwise contain a fixed element. */}
            {frenz ? <span aria-hidden className="fixed inset-0 z-[79] bg-black/30 animate-in fade-in duration-150 motion-reduce:animate-none" /> : null}
            <div
              role="menu"
              aria-label={`Actions for ${item.title}`}
              onPointerDown={(e) => e.stopPropagation()}
              className={cn(
                "overflow-hidden border border-border/70 text-left shadow-elevated",
                frenz
                  ? "frenz-ui fixed inset-x-0 bottom-0 z-[80] mx-auto max-w-lg rounded-t-3xl bg-frenz-card p-2 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] animate-in slide-in-from-bottom-4 duration-200 motion-reduce:animate-none [&_[role=menuitem]]:min-h-12 [&_[role=menuitem]]:rounded-xl [&_[role=menuitem]]:text-[15px]"
                  : "absolute right-1.5 top-10 z-20 w-40 rounded-xl bg-card/95 animate-in fade-in zoom-in-95 duration-150 motion-reduce:animate-none",
              )}
            >
              {/* frenz: the caption the tile's face no longer shows, at the top of its long-press menu */}
              {frenz ? (
                <>
                  <span aria-hidden className="mx-auto mb-2 mt-0.5 block h-1 w-10 rounded-full bg-frenz-line" />
                  <p className="line-clamp-3 border-b border-frenz-line px-3 pb-2.5 text-sm font-semibold leading-snug text-frenz-ink">{item.title}</p>
                </>
              ) : null}
              {/* PRIVATE HISTORY (owner 2026-12-15): Open first; a private item has only Open, Return, Delete */}
              <TileAction icon={<Play className="h-3.5 w-3.5" />} label="Open" onClick={() => { setMenuOpen(false); onOpen(); }} />
              {item.private ? (
                <>
                  {onMakePublic ? <TileAction icon={<LockOpen className="h-3.5 w-3.5" />} label="Unlock and return to History" onClick={() => { setMenuOpen(false); onMakePublic(); }} /> : null}
                  <TileAction icon={<Trash2 className="h-3.5 w-3.5" />} label="Delete" destructive onClick={() => { onRemove(); setMenuOpen(false); }} />
                </>
              ) : (
              <>
              {onMakePrivate ? <TileAction icon={<Lock className="h-3.5 w-3.5" />} label="Move to Private" onClick={() => { setMenuOpen(false); onMakePrivate(); }} /> : null}
              <TileAction
                icon={<Heart className={cn("h-3.5 w-3.5", item.favorite && "fill-rose-500 text-rose-500")} />}
                label={item.favorite ? "Unfavourite" : "Favourite"}
                onClick={() => { onToggleFavorite(); setMenuOpen(false); }}
              />
              <TileAction
                icon={isRetryable ? <RotateCcw className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
                label={isRetryable ? "Retry download" : "Download again"}
                onClick={() => {
                  if (isRetryable) onRetry();
                  else retry();
                  setMenuOpen(false);
                }}
              />
              <TileAction
                icon={copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                label={copied ? "Copied" : "Copy link"}
                onClick={() => {
                  void navigator.clipboard?.writeText(item.url).then(() => {
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1200);
                  }).catch(() => {});
                }}
              />
              {item.kind === "audio" ? (
                <TileAction
                  icon={<Music className="h-3.5 w-3.5" />}
                  label="Publish as sound"
                  onClick={() => { onPublishSound(); setMenuOpen(false); }}
                />
              ) : null}
              <TileAction
                icon={<Trash2 className="h-3.5 w-3.5" />}
                label="Remove"
                destructive
                onClick={() => { onRemove(); setMenuOpen(false); }}
              />
              </>
              )}
            </div>
            </MaybePortal>
          ) : null}
        </>
      )}
    </div>
  );
}

/** Renders into <body> when `on` (the frenz long-press sheet); in place otherwise. */
function MaybePortal({ on, children }: { on: boolean; children: ReactNode }) {
  return on ? <Portal>{children}</Portal> : <>{children}</>;
}

function TileAction({
  icon,
  label,
  destructive,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  destructive?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={() => { tap(); onClick(); }}
      className={cn(
        "flex w-full items-center gap-2 px-3 py-2.5 text-xs font-semibold transition hover:bg-secondary",
        destructive && "text-rose-500 hover:bg-rose-500/10",
      )}
    >
      {icon}
      {label}
    </button>
  );
}

/** Compact, professional list row. */
/**
 * 🔴 Select mode did NOTHING in list view (owner, 2026-08-10: "multiple select
 * don't work when I use them").
 *
 * `GalleryTile` was passed `selection` and this row was not — so switching to
 * the list layout silently turned the feature off. Every symptom pointed away
 * from the cause: Select still highlighted in the header, the action bar still
 * appeared, and tapping a row just opened the item, so it read as taps not
 * registering rather than as a whole layout being unwired.
 *
 * The contract is now identical to the tile's: while selecting, the row's
 * primary targets toggle instead of opening, the per-row actions are withdrawn
 * (a Remove button next to a selection you are building is a mis-tap with an
 * irreversible result), and the state is announced through `aria-pressed`.
 */
function ListRow({ item, onOpen, onToggleFavorite, onRemove, onPublishSound, onRetry, onMakePrivate, onMakePublic, selection }: { item: DownloadRecord; onOpen: () => void; onToggleFavorite: () => void; onRemove: () => void; onPublishSound: () => void; onRetry: () => void; onMakePrivate?: () => void; onMakePublic?: () => void; selection?: GallerySelection }) {
  const selecting = !!selection?.active;
  const picked = !!selection?.selected.has(item.id);
  /* One handler for both hit areas — the thumbnail and the text block are two
     buttons, and in select mode they must agree. */
  const activate = selecting ? () => { tap(); selection!.onToggle(item.id); } : onOpen;
  const [copied, setCopied] = useState(false);
  const [redownloading, setRedownloading] = useState(false);
  /* Absent status means completed — see the badge's note below and the field's
     own note in types/index.ts. Never write this as `!== "completed"` against
     a bare `item.status`. */
  const isRetryable = (item.status ?? "completed") !== "completed";
  const platform = PLATFORMS[item.platform] ?? PLATFORMS.generic;
  const Icon = BRAND_ICONS[item.platform];
  const KindIcon = KIND_ICON[item.kind] ?? Video;
  const { date, time } = formatDateTime(item.createdAt);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(item.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };
  const reDownload = () => {
    setRedownloading(true);
    startDownload({
      url: item.url,
      formatId: item.formatId,
      kind: item.kind,
      title: item.title,
      thumbnail: item.thumbnail,
      platform: item.platform,
      platformName: item.platformName,
      creator: item.creator ?? null,
      qualityLabel: item.qualityLabel,
      directUrl: item.directUrl ?? undefined,
    });
    setTimeout(() => setRedownloading(false), 1200);
  };

  return (
    <div className={cn("flex items-center gap-3 border-b border-border/50 px-2.5 py-2.5 last:border-b-0 hover:bg-secondary/40 sm:px-3", picked && "bg-primary/10")}>
      {/* The tick, in the same slot the grid tile uses, so the two layouts read
          as one feature. It leads the row here because a list is scanned down
          the left edge. */}
      {selecting ? (
        <span
          aria-hidden
          className={cn(
            "flex h-5 w-5 shrink-0 items-center justify-center rounded-full ring-2 transition",
            picked ? "bg-primary text-primary-foreground ring-primary" : "bg-transparent ring-border",
          )}
        >
          {picked ? <Check className="h-3 w-3" /> : null}
        </span>
      ) : null}
      <button
        type="button"
        onClick={activate}
        aria-label={selecting ? `${picked ? "Deselect" : "Select"} ${item.title}` : `Watch ${item.title}`}
        aria-pressed={selecting ? picked : undefined}
        className="group relative h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-black/40 sm:h-16 sm:w-16"
      >
        <SmartThumb src={item.thumbnail} alt="" onLoaded={item.private ? undefined : keepHistoryThumb} className="h-full w-full object-cover" fallback={<DeviceThumb item={item} className="h-full w-full" fallback={<KindIcon className="h-5 w-5" />} />} />
        <span className="absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/25 group-hover:opacity-100">
          <Play className="h-5 w-5 fill-white text-white drop-shadow" />
        </span>
        <span className={cn("absolute bottom-0.5 left-0.5 flex h-4 w-4 items-center justify-center rounded bg-gradient-to-br text-white shadow", platform.accent)}>
          {Icon ? <Icon className="h-2.5 w-2.5" /> : <KindIcon className="h-2.5 w-2.5" />}
        </span>
      </button>

      <button
        type="button"
        onClick={activate}
        aria-pressed={selecting ? picked : undefined}
        className="min-w-0 flex-1 text-left"
      >
        <p className="truncate text-sm font-semibold leading-tight">{item.title}</p>
        {/*
          Failed and cancelled attempts now live in history so they can be
          retried later (owner, 2026-08-23), which only helps if you can TELL
          them apart from the files you actually have.

          🔴 `?? "completed"` is load-bearing: history is the visitor's own
          localStorage and every record written before `status` existed has
          none. A bare `!== "completed"` check would badge everyone's entire
          existing library as failed. See the field's note in types/index.ts.

          🔴 THE BADGE ALONE WAS NOT ENOUGH (owner, 2026-08-23: "i dont see the
          failed cancelled in history to retry"). The original note here argued
          that retrying "needs no new control" because the row already has a
          Re-download action — but that action is one unlabelled download glyph
          among five identical icon buttons, and nothing connected it to the
          failure. An explicit Retry sits in the actions row below for exactly
          these records; see `isRetryable` there.
        */}
        {(item.status ?? "completed") !== "completed" ? (
          <p
            className={cn(
              "mt-1 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide",
              item.status === "failed"
                ? "bg-rose-500/10 text-rose-600 dark:text-rose-300"
                : "bg-secondary text-muted-foreground",
            )}
          >
            {item.status === "failed" ? "Failed" : "Cancelled"}
            {item.status === "failed" && item.failureReason ? (
              <span className="font-medium normal-case opacity-80">· {item.failureReason}</span>
            ) : null}
          </p>
        ) : null}
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {item.platformName} · {item.qualityLabel} · {formatBytes(estimateBytes(item))}
        </p>
        <p className="mt-0.5 flex items-center gap-1 truncate text-[11px] text-muted-foreground/70">
          <Clock className="h-3 w-3 shrink-0" />
          <span className="tabular-nums">{date} · {time}</span>
          <span aria-hidden>·</span>
          {timeAgo(item.createdAt)}
        </p>
      </button>

      {/* Withdrawn while selecting — the grid tile hides its menu for the same
          reason. A Remove button beside a selection you are still building is a
          mis-tap with an irreversible result, and the row's whole width should
          be one target once Select is on. */}
      {item.private ? (
        <div className={cn("flex shrink-0 items-center", selecting && "hidden")}>
          {onMakePublic ? (
            <IconButton label="Unlock and return to History" onClick={onMakePublic}>
              <LockOpen className="h-4 w-4" />
            </IconButton>
          ) : null}
          <IconButton label="Delete" onClick={onRemove}>
            <Trash2 className="h-4 w-4" />
          </IconButton>
        </div>
      ) : (
      <div className={cn("flex shrink-0 items-center", selecting && "hidden")}>
        {onMakePrivate ? (
          <IconButton label="Move to Private" onClick={onMakePrivate}>
            <Lock className="h-4 w-4" />
          </IconButton>
        ) : null}
        <IconButton label="Favorite" onClick={onToggleFavorite} active={item.favorite}>
          <Heart className={cn("h-4 w-4", item.favorite && "fill-current")} />
        </IconButton>
        {item.kind === "audio" ? (
          <span className="hidden sm:inline-flex">
            <IconButton label="Publish as sound" onClick={onPublishSound}>
              <Music className="h-4 w-4" />
            </IconButton>
          </span>
        ) : null}
        <span className="hidden sm:inline-flex">
          <IconButton label="Copy link" onClick={copyLink}>
            {copied ? <Check className="h-4 w-4 text-green-400" /> : <Copy className="h-4 w-4" />}
          </IconButton>
        </span>
        {/*
          A failed or cancelled record gets a LABELLED Retry instead of the
          icon-only Re-download. Same handler and same submitted payload — the
          difference is entirely that it is legible. "Re-download" is also
          simply the wrong word for a file that was never downloaded once.
        */}
        {isRetryable ? (
          <button
            type="button"
            onClick={() => { tap(); onRetry(); }}
            disabled={redownloading}
            aria-label={`Retry ${item.title}`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-2.5 py-1.5 text-xs font-bold text-white shadow-sm transition active:scale-[0.94] disabled:opacity-60"
          >
            {redownloading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
            Retry
          </button>
        ) : (
          <IconButton label="Re-download" onClick={reDownload} disabled={redownloading}>
            {redownloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          </IconButton>
        )}
        <IconButton label="Remove" onClick={onRemove}>
          <Trash2 className="h-4 w-4" />
        </IconButton>
      </div>
      )}
    </div>
  );
}

function ViewButton({ active, label, onClick, children }: { active: boolean; label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={() => { tap(); onClick(); }}
      aria-label={`${label} view`}
      aria-pressed={active}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-sm font-semibold transition duration-150 active:scale-[0.94]",
        active ? "bg-background text-foreground shadow-sm ring-1 ring-inset ring-border/60" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

function IconButton({ children, label, onClick, active, disabled }: { children: ReactNode; label: string; onClick: () => void; active?: boolean; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => { tap(); onClick(); }}
      disabled={disabled}
      className={cn(
        "rounded-xl p-2 text-muted-foreground transition duration-150 hover:bg-secondary hover:text-foreground active:scale-[0.88] disabled:opacity-50",
        active && "text-primary hover:text-primary",
      )}
    >
      {children}
    </button>
  );
}
