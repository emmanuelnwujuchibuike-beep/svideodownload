/**
 * Mature posts (owner, 2026-12-19): "when mature post is off, content showing nakedness should not display, it should
 * show a total covered with eye icon that leads to setting".
 *
 * A post is mature when `posts.is_nsfw` is set — by its creator ("Mature content" when posting) or by an admin from
 * the moderation queue (migration 0361). Mature means non-sexual nudity, suggestive content, violence or strong
 * language; sexual or explicit content is never allowed and is removed, not covered.
 *
 * Who sees one: its own creator always; anyone else only once they turned mature posts on (Settings → Mature posts,
 * `user_home_preferences.sensitive_content`) AND answered the 18+ check as an adult (lib/age/server.ts). For everyone
 * else the post is either
 *   · COVERED — the native apps: the card stays in place but carries no picture, video, link or caption, only
 *     `covered: true` (the app draws the eye cover that leads to the setting). Nothing to un-hide is sent; or
 *   · DROPPED — the website, whose feed has always left these posts out (its UI is unchanged).
 */
import { isAdult } from "@/lib/age/server";

import { getHomePreferences } from "./home-preferences";

export type MatureMode = "cover" | "drop";

/** The native apps get covered cards; the website keeps leaving mature posts out. */
export function matureModeFor(request: Request): MatureMode {
  const client = request.headers.get("x-client");
  return client === "ios" || client === "android" ? "cover" : "drop";
}

/** Whether this viewer has turned mature posts on and is a confirmed adult. Fails closed. */
export async function viewerSeesMature(viewerId: string | null): Promise<boolean> {
  if (!viewerId) return false;
  try {
    const [prefs, adult] = await Promise.all([getHomePreferences(viewerId), isAdult(viewerId)]);
    return prefs.sensitiveContent === true && adult;
  } catch {
    return false;
  }
}

/** The fields of a post card that show its content. A covered card carries none of them. */
interface CoverableItem {
  title: string;
  description?: string | null;
  thumbnailUrl: string | null;
  mediaUrl: string | null;
  sourceUrl?: string;
  streamUid?: string | null;
  mediaItems?: unknown;
  commentPreview?: unknown;
  repostBadge?: { avatars: (string | null)[]; handles: string[]; count: number; caption?: string | null };
  sound?: unknown;
  mature?: true;
  covered?: true;
}

/** A mature post's card for a viewer who hasn't turned mature posts on: in place, with nothing of it to show. */
export function coverItem<T extends CoverableItem>(item: T): T {
  const out: T = {
    ...item,
    title: "",
    thumbnailUrl: null,
    mediaUrl: null,
    mature: true,
    covered: true,
  };
  if ("description" in item) out.description = null;
  if ("sourceUrl" in item) out.sourceUrl = "";
  if ("streamUid" in item) out.streamUid = null;
  delete out.mediaItems;
  delete out.commentPreview;
  delete out.sound;
  if (item.repostBadge) out.repostBadge = { ...item.repostBadge, caption: null };
  return out;
}

/**
 * Apply the rule to a list of cards. `matureIds` are the mature posts among them; `ownerId` reads a card's creator
 * (their own mature posts are never covered). Mature cards the viewer may see are labelled `mature: true`.
 */
export function applyMature<T extends CoverableItem & { id: string }>(
  items: T[],
  matureIds: ReadonlySet<string>,
  opts: { seesMature: boolean; mode: MatureMode; viewerId: string | null; ownerId: (item: T) => string | null },
): T[] {
  if (matureIds.size === 0) return items;
  const out: T[] = [];
  for (const it of items) {
    if (!matureIds.has(it.id)) {
      out.push(it);
      continue;
    }
    const own = !!opts.viewerId && opts.ownerId(it) === opts.viewerId;
    if (own || opts.seesMature) out.push({ ...it, mature: true });
    else if (opts.mode === "cover") out.push(coverItem(it));
    // "drop": left out
  }
  return out;
}
