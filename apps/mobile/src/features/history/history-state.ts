/**
 * History — every save from Scan & Rewatch, kept on this phone (owner, 2026-12-17: "save the local storage for as
 * long as the app is still installed and storage not cleared"). Like the website's history (features/history):
 * Recent, Favourites, Failed and Private, the All / Videos / Images / Audio filter, and search. It is never
 * trimmed on its own — only the member removes or clears things. These are the pure rules; store.ts persists.
 */

export type HistoryKind = "video" | "image" | "audio";
export type HistoryTab = "recent" | "favorites" | "failed" | "private";
export type KindFilter = "all" | HistoryKind;

export interface HistoryRecord {
  id: string;
  url: string;
  formatId: string;
  kind: HistoryKind;
  title: string;
  platformName: string;
  thumbnail: string | null;
  /** The format's label, e.g. "720p". */
  label: string;
  savedAt: string;
  status: "saved" | "failed";
  /** Why a save failed, in the words the app showed. */
  error?: string | null;
  favorite: boolean;
  /** In Private: hidden from the other tabs, opened only after Face ID or the phone passcode. */
  private: boolean;
  /** The copy in Photos (its library id), so History can play it. Missing on saves made before 2026-12-18. */
  assetId?: string | null;
  /** The save's id on the server, so playing it again from the server never counts as a new save. */
  saveId?: string | null;
  /** Who posted it on the platform, where the link said: name, @username and profile picture. */
  creatorName?: string | null;
  creatorHandle?: string | null;
  creatorAvatar?: string | null;
}

/** Only a finished save plays; a failed one has nothing to show (the website's rule too). */
export const playable = (r: HistoryRecord) => r.status === "saved";

/** The viewer's queue: the playable records of the list on screen, in its order, starting at the one tapped. */
export function viewerQueue(list: HistoryRecord[], startId: string): { ids: string[]; index: number } {
  const ids = list.filter(playable).map((r) => r.id);
  return { ids, index: Math.max(0, ids.indexOf(startId)) };
}

/** The viewer's second line: "Video · TikTok · 2h ago", or the poster's @username when the link gave one. */
export function viewerSubtitle(r: Pick<HistoryRecord, "kind" | "platformName" | "creatorHandle">, ago: string): string {
  const kind = r.kind === "video" ? "Video" : r.kind === "audio" ? "Audio" : "Image";
  return [r.creatorHandle ? `@${r.creatorHandle.replace(/^@/, "")}` : kind, r.platformName, ago].filter(Boolean).join(" · ");
}

/** One record per download: the same link, format and kind. */
export const recordKey = (
  r: Pick<HistoryRecord, "url" | "formatId" | "kind">,
) => `${r.url}|${r.formatId}|${r.kind}`;

/** Add or refresh a record at the top. A repeat keeps its favourite and Private marks; a success clears a failure. */
export function addRecord(
  list: HistoryRecord[],
  rec: HistoryRecord,
): HistoryRecord[] {
  const key = recordKey(rec);
  const prev = list.find((r) => recordKey(r) === key);
  const next: HistoryRecord = prev
    ? { ...rec, id: prev.id, favorite: prev.favorite, private: prev.private }
    : rec;
  return [next, ...list.filter((r) => recordKey(r) !== key)];
}

/** What a tab shows. Private records appear only in Private; Failed and Favourites never include them. */
export function visible(
  list: HistoryRecord[],
  opts: { tab: HistoryTab; kind: KindFilter; query: string },
): HistoryRecord[] {
  const q = opts.query.trim().toLowerCase();
  let out =
    opts.tab === "private"
      ? list.filter((r) => r.private)
      : list.filter(
          (r) =>
            !r.private &&
            (opts.tab === "favorites"
              ? r.favorite
              : opts.tab === "failed"
                ? r.status === "failed"
                : true),
        );
  if (opts.tab === "recent" && opts.kind !== "all")
    out = out.filter((r) => r.kind === opts.kind);
  if (q)
    out = out.filter(
      (r) =>
        r.title.toLowerCase().includes(q) ||
        r.platformName.toLowerCase().includes(q) ||
        r.url.toLowerCase().includes(q),
    );
  return out;
}

export function update(
  list: HistoryRecord[],
  id: string,
  patch: Partial<Pick<HistoryRecord, "favorite" | "private">>,
): HistoryRecord[] {
  return list.map((r) => (r.id === id ? { ...r, ...patch } : r));
}

export function remove(
  list: HistoryRecord[],
  ids: readonly string[],
): HistoryRecord[] {
  const gone = new Set(ids);
  return list.filter((r) => !gone.has(r.id));
}

/** Clear all — the visible history. Private is kept: it is cleared from inside Private, after unlocking. */
export function clearAll(
  list: HistoryRecord[],
  includePrivate = false,
): HistoryRecord[] {
  return includePrivate ? [] : list.filter((r) => r.private);
}

/** Reads a stored file back, dropping anything that isn't a record (a damaged file never crashes History). */
export function parseStored(raw: string | null): HistoryRecord[] {
  if (!raw) return [];
  try {
    const data = JSON.parse(raw) as unknown;
    if (!Array.isArray(data)) return [];
    return data.filter(
      (r): r is HistoryRecord =>
        !!r &&
        typeof r === "object" &&
        typeof (r as HistoryRecord).id === "string" &&
        typeof (r as HistoryRecord).url === "string" &&
        typeof (r as HistoryRecord).savedAt === "string",
    );
  } catch {
    return [];
  }
}
