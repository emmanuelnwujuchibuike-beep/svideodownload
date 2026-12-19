/**
 * The comment box's extra tools, the website's set (features/social/comments.tsx Composer): a mood tag, AI writing
 * assist (polish / translate), sharing where you are, @mention suggestions, and quote reply. Owner 2026-12-19: "comments
 * doesn't have poll and stickers creation and others. Don't you know how the website comment is anymore?"
 * Pure rules, no React Native, so they are tested on their own.
 */
import { COMMENT_MOODS, type CommentExtras } from "@frenzsave/sdk";

export type MoodId = (typeof COMMENT_MOODS)[number]["id"];

export function moodOf(id: string | null | undefined): (typeof COMMENT_MOODS)[number] | null {
  return COMMENT_MOODS.find((m) => m.id === id) ?? null;
}

/** Languages the writing assist offers to translate into (the website's list). */
export const ASSIST_LANGUAGES = ["Spanish", "French", "German", "Portuguese", "Japanese", "Korean", "Hindi", "Arabic"] as const;

/** The @word being typed at the end of the draft (letters, digits, _ and .), or null. "@" alone suggests nothing. */
export function mentionQuery(draft: string): string | null {
  const m = /(^|\s)@([A-Za-z0-9_.]{1,30})$/.exec(draft);
  return m ? (m[2] ?? null) : null;
}

/** The draft with the @word being typed replaced by the chosen handle and a space. */
export function insertMention(draft: string, handle: string): string {
  return draft.replace(/(^|\s)@([A-Za-z0-9_.]{0,30})$/, (_all, lead: string) => `${lead}@${handle} `);
}

export interface Attached {
  mood: string | null;
  place: { lat: number; lng: number; label: string | null } | null;
  quotedId: string | null;
}

/** What the tools add to a comment, only what was set (older servers ignore unknown fields). */
export function toolExtras(a: Attached): CommentExtras {
  return {
    ...(a.mood && moodOf(a.mood) ? { mood: a.mood } : {}),
    ...(a.quotedId ? { quotedCommentId: a.quotedId } : {}),
    ...(a.place ? { locationLat: a.place.lat, locationLng: a.place.lng, locationLabel: a.place.label } : {}),
  };
}

/** A place comment may be sent with no words; a mood or a quote alone may not (the server's rule). */
export function canSendWith(draft: string, a: Attached, hasPicture: boolean): boolean {
  return !!draft.trim() || hasPicture || !!a.place;
}

/** A place's line under a comment: its name, else its coordinates. */
export function placeLine(p: { lat: number; lng: number; label: string | null }): string {
  return p.label?.trim() || `${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`;
}
