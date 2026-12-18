/**
 * The rules of the app's Edit profile, kept pure so they're tested: which fields changed (only those are sent to
 * PATCH /api/profile, as the website's editor does), the website's username rule, and the website-address fix-up.
 * The server checks everything again; these only stop a save that would certainly fail.
 */
import type { OwnProfile, ProfileAccent, ProfileEdit, ProfileMood, ProfileVisibility } from "@frenzsave/sdk";

export interface ProfileDraft {
  name: string;
  handle: string;
  bio: string;
  website: string;
  status: string;
  mood: ProfileMood | null;
  accent: ProfileAccent | null;
  visibility: ProfileVisibility;
}

/** The website's username rule (lib/social/profile-url HANDLE_RE): 3–20 lowercase letters, numbers or underscores. */
export const HANDLE_RE = /^[a-z0-9_]{3,20}$/;

export function draftOf(p: OwnProfile): ProfileDraft {
  return {
    name: p.displayName,
    handle: p.handle,
    bio: p.bio ?? "",
    website: p.website ?? "",
    status: p.status ?? "",
    mood: (p.mood as ProfileMood | null | undefined) ?? null,
    accent: (p.accent as ProfileAccent | null | undefined) ?? null,
    visibility: p.visibility ?? "public",
  };
}

/** "yoursite.com" → "https://yoursite.com"; empty stays empty. */
export function fullWebsite(site: string): string {
  const s = site.trim();
  return s && !/^https?:\/\//i.test(s) ? `https://${s}` : s;
}

/** Lowercase, no leading @, no spaces: what the person meant to type. */
export function cleanHandle(h: string): string {
  return h.trim().toLowerCase().replace(/^@/, "").replace(/\s+/g, "");
}

/** A sentence to show, or null when the draft can be sent. */
export function draftError(d: ProfileDraft): string | null {
  if (!HANDLE_RE.test(cleanHandle(d.handle))) return "A username is 3–20 letters, numbers or underscores.";
  return null;
}

/** Only the fields that changed, in the server's names. An empty object means nothing to save. */
export function profileChanges(before: ProfileDraft, d: ProfileDraft): ProfileEdit {
  const out: ProfileEdit = {};
  if (d.name.trim() !== before.name.trim()) out.display_name = d.name.trim() || null;
  if (cleanHandle(d.handle) !== before.handle) out.handle = cleanHandle(d.handle);
  if (d.bio.trim() !== before.bio.trim()) out.bio = d.bio.trim() || null;
  if (fullWebsite(d.website) !== fullWebsite(before.website)) out.website = fullWebsite(d.website) || null;
  if (d.status.trim() !== before.status.trim()) out.status = d.status.trim() || null;
  if (d.mood !== before.mood) out.mood = d.mood;
  if (d.accent !== before.accent) out.accent = d.accent;
  if (d.visibility !== before.visibility) out.visibility = d.visibility;
  return out;
}
