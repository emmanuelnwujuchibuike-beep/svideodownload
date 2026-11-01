/*
  WHEN THE FEED'S "ADD FRIENDS" MAY SHOW (owner, 2026-11-01: "after a user scroll pass 5 feeds and shows only twice a day
  … cools down after 8 hours"; revised the same day: "should show 5 times a day every 3 hours cool down").

  At most PER_DAY times in one local calendar day, and never within COOLDOWN_MS of the last time. A new day starts the
  count again — but still waits out the cooldown, so a late-evening showing is not followed by one just after midnight.
  Kept per device (localStorage, lib below); nothing here reaches the server.
*/

export const FRIENDS_PROMPT_PER_DAY = 5;
export const FRIENDS_PROMPT_COOLDOWN_MS = 3 * 60 * 60 * 1000;
/** How many posts the reader scrolls past before it may open. */
export const FRIENDS_PROMPT_AFTER_POSTS = 5;

export interface FriendsPromptState {
  /** local calendar day of the count, YYYY-MM-DD */
  day: string;
  count: number;
  /** when it last opened, ms */
  last: number;
}

export function localDay(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function mayShowFriendsPrompt(state: FriendsPromptState | null, now: number): boolean {
  if (!state) return true;
  if (now - state.last < FRIENDS_PROMPT_COOLDOWN_MS) return false;
  return state.day !== localDay(now) || state.count < FRIENDS_PROMPT_PER_DAY;
}

export function recordFriendsPrompt(state: FriendsPromptState | null, now: number): FriendsPromptState {
  const day = localDay(now);
  return { day, count: state && state.day === day ? state.count + 1 : 1, last: now };
}

/** A stored value back into a state — anything malformed is "never shown". */
export function parseFriendsPrompt(raw: string | null): FriendsPromptState | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<FriendsPromptState>;
    return typeof v.day === "string" && typeof v.count === "number" && typeof v.last === "number" ? { day: v.day, count: v.count, last: v.last } : null;
  } catch {
    return null;
  }
}
