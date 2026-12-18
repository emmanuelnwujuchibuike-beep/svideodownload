/**
 * Ghost Mode — the activity signals you give off, read from and written to the settings that already hold them
 * (the website's lib/privacy/ghost.ts: /api/privacy and /api/presence-status, no new storage). ghost.test.ts reads
 * that file and fails if the signals or their words drift.
 */
import type { PresenceStatus, PrivacySettings } from "@frenzsave/sdk";

export type GhostKey = "online_status" | "last_seen" | "typing" | "read_receipts" | "activity" | "profile_views";

export const GHOST_SIGNALS: { key: GhostKey; label: string; hint: string; reciprocal: boolean }[] = [
  { key: "online_status", label: "Online status", hint: "Nobody sees the green dot when you're using Frenz.", reciprocal: false },
  { key: "last_seen", label: "Last seen", hint: "Nobody sees when you were last active.", reciprocal: true },
  { key: "typing", label: "Typing indicator", hint: "People you're messaging don't see when you're typing.", reciprocal: true },
  { key: "read_receipts", label: "Read receipts", hint: "People don't see when you've read their message.", reciprocal: true },
  { key: "activity", label: "Activity", hint: "Your likes, follows and posts stop appearing in activity feeds.", reciprocal: false },
  { key: "profile_views", label: "Profile view count", hint: "Your profile stops showing how many times it's been viewed.", reciprocal: false },
];

/** true = hidden from other people. A setting never saved reads as visible (the platform's defaults). */
export type GhostState = Record<GhostKey, boolean>;

export function readGhost(p: PrivacySettings, presence: PresenceStatus | null): GhostState {
  return {
    online_status: presence === "invisible",
    last_seen: p.last_seen_visibility === "nobody",
    typing: p.typing_indicators_enabled === false,
    read_receipts: p.read_receipts_enabled === false,
    activity: p.activity_visibility === "private",
    profile_views: p.show_views === false,
  };
}

/** The writes that reach `target`, split by store (two requests, each reverted on its own if it fails). Showing
 * the online dot again sets "available": the earlier status isn't stored, and restoring a guess would invent one. */
export function ghostWrites(target: Partial<GhostState>, current: GhostState): { privacy: PrivacySettings; presence: "invisible" | "available" | null } {
  const privacy: PrivacySettings = {};
  let presence: "invisible" | "available" | null = null;
  for (const s of GHOST_SIGNALS) {
    const want = target[s.key];
    if (want === undefined || want === current[s.key]) continue;
    if (s.key === "online_status") presence = want ? "invisible" : "available";
    else if (s.key === "last_seen") privacy.last_seen_visibility = want ? "nobody" : "everyone";
    else if (s.key === "typing") privacy.typing_indicators_enabled = !want;
    else if (s.key === "read_receipts") privacy.read_receipts_enabled = !want;
    else if (s.key === "activity") privacy.activity_visibility = want ? "private" : "public";
    else privacy.show_views = !want;
  }
  return { privacy, presence };
}

export const allGhost = (on: boolean): GhostState => Object.fromEntries(GHOST_SIGNALS.map((s) => [s.key, on])) as GhostState;

export function ghostSummary(state: GhostState): string {
  const n = GHOST_SIGNALS.filter((s) => state[s.key]).length;
  if (n === GHOST_SIGNALS.length) return "Every activity signal below is hidden.";
  if (n === 0) return "You're visible in the normal way.";
  return `${n} of ${GHOST_SIGNALS.length} signals hidden.`;
}

export const RECIPROCAL_NOTE = `Hiding ${GHOST_SIGNALS.filter((s) => s.reciprocal)
  .map((s) => s.label.toLowerCase())
  .join(", ")
  .replace(/, ([^,]*)$/, " and $1")} also hides other people's from you. That is how these work everywhere, and it is worth knowing before you switch them off rather than after.`;
