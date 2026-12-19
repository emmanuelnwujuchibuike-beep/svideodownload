/**
 * The Settings screens as data, copied from the website so both read the same:
 *  - privacy rows: features/social/privacy-editor.tsx (labels) over app/api/privacy (the keys and values it accepts)
 *  - notification categories and lock-screen choices: features/account/notification-settings-editor.tsx
 *  - online statuses: features/social/presence-status-picker.tsx
 * spec.test.ts reads those server files and fails if a key or value here isn't one the server accepts.
 */
import type { PresenceStatus } from "@frenzsave/sdk";

export interface Choice {
  value: string;
  label: string;
}

const VIS: Choice[] = [
  { value: "public", label: "Everyone" },
  { value: "followers", label: "Followers" },
  { value: "private", label: "Only me" },
];
const POLICY: Choice[] = [
  { value: "everyone", label: "Everyone" },
  { value: "followers", label: "Followers" },
  { value: "off", label: "Off" },
];
const REQUEST_POLICY: Choice[] = [
  { value: "everyone", label: "Everyone" },
  { value: "friends_of_friends", label: "Mutuals" },
  { value: "verified", label: "Verified" },
  { value: "nobody", label: "Nobody" },
];
const FOLLOW_POLICY: Choice[] = [
  { value: "everyone", label: "Everyone" },
  { value: "friends_of_friends", label: "Friends of friends" },
  { value: "verified", label: "Verified accounts" },
  { value: "friends", label: "Friends only" },
  { value: "approval", label: "Only people I approve" },
  { value: "nobody", label: "Nobody" },
];
const FRIENDS_VIS: Choice[] = [
  { value: "public", label: "Everyone" },
  { value: "friends", label: "Friends" },
  { value: "private", label: "Only me" },
];
const CONNECT_POLICY: Choice[] = [
  { value: "everyone", label: "Everyone" },
  { value: "following", label: "People you follow" },
  { value: "friends", label: "Friends" },
  { value: "nobody", label: "Nobody" },
];
const MEMORY_POLICY: Choice[] = [
  { value: "friends", label: "Friends" },
  { value: "nobody", label: "Nobody" },
];
const PLAN_BADGE: Choice[] = [
  { value: "everyone", label: "Everyone" },
  { value: "followers", label: "Followers" },
  { value: "friends", label: "Friends" },
  { value: "nobody", label: "Only me" },
];
const REL_POLICY: Choice[] = [
  { value: "everyone", label: "Everyone" },
  { value: "friends", label: "Friends" },
  { value: "nobody", label: "Nobody" },
];

export type PrivacyRow =
  | { key: string; kind: "choice"; title: string; desc: string; choices: Choice[] }
  | { key: string; kind: "toggle"; title: string; desc: string };

export const PRIVACY_GROUPS: { title: string; rows: PrivacyRow[] }[] = [
  {
    title: "Profile and activity",
    rows: [
      { key: "activity_visibility", kind: "choice", title: "Activity visibility", desc: "Who can see your likes, saves and posts", choices: VIS },
      { key: "followers_visibility", kind: "choice", title: "Followers list", desc: "Who can see who follows you", choices: VIS },
      { key: "reposts_visibility", kind: "choice", title: "Reposts tab", desc: "Who can see the posts you repost", choices: VIS },
      { key: "likes_visibility", kind: "choice", title: "Wows tab", desc: "Who can see the posts you Wow", choices: VIS },
      { key: "saves_visibility", kind: "choice", title: "Saved tab", desc: "Who can see the posts you save", choices: VIS },
    ],
  },
  {
    title: "Who can reach you",
    rows: [
      { key: "comments_policy", kind: "choice", title: "Comments", desc: "Who can comment on your posts", choices: POLICY },
      { key: "messages_policy", kind: "choice", title: "Messages", desc: "Who can send you direct messages", choices: POLICY },
      { key: "friend_requests_policy", kind: "choice", title: "Friend requests", desc: "Who can send you one. Mutuals = friends of your friends.", choices: REQUEST_POLICY },
      {
        key: "follow_policy",
        kind: "choice",
        title: "Who can follow you",
        desc: "With approval, new followers ask first. Friends can always follow unless you choose Nobody.",
        choices: FOLLOW_POLICY,
      },
    ],
  },
  {
    // the website's Relationships and Privacy Center settings, now in the app too (owner 2026-12-19)
    title: "Connections",
    rows: [
      { key: "friends_visibility", kind: "choice", title: "Who can see your friends", desc: "Your friend list on your profile", choices: FRIENDS_VIS },
      { key: "following_visibility", kind: "choice", title: "Who can see who you follow", desc: "The list of accounts you follow", choices: VIS },
      { key: "show_mutual_connections", kind: "toggle", title: "Count me in friends in common", desc: "Show up in 'friends in common' on other people's profiles" },
      { key: "mention_policy", kind: "choice", title: "Who can mention you", desc: "Who can tag you with an @mention", choices: CONNECT_POLICY },
      { key: "collab_invite_policy", kind: "choice", title: "Who can invite you to collaborate", desc: "Collaboration invites on posts", choices: CONNECT_POLICY },
      { key: "memory_tag_policy", kind: "choice", title: "Who can add you to a memory", desc: "Shared memories with you in them", choices: MEMORY_POLICY },
    ],
  },
  {
    title: "Discovery",
    rows: [
      { key: "allow_indexing", kind: "toggle", title: "Search engine indexing", desc: "Let Google show your profile" },
      { key: "show_in_recommendations", kind: "toggle", title: "Recommendations", desc: "Show me in suggestions & trending" },
      { key: "show_reputation", kind: "toggle", title: "Show my reputation", desc: "Display your rank on your public profile" },
      // 0366 (owner 2026-12-19): who can see the plan badge — Everyone by default
      { key: "plan_badge_visibility", kind: "choice", title: "Who can see my Pro / Business badge", desc: "The plan badge next to your name. You always see your own.", choices: PLAN_BADGE },
      {
        key: "story_screenshot_alerts",
        kind: "toggle",
        title: "Story screenshot alerts",
        desc: "Not available yet, so nobody is reported. Your choice is saved — off means you'd never see others' and they'd never see yours.",
      },
    ],
  },
  {
    title: "Messages",
    rows: [
      { key: "read_receipts_enabled", kind: "toggle", title: "Read receipts", desc: "Let people see when you've read their messages" },
      { key: "typing_indicators_enabled", kind: "toggle", title: "Typing indicators", desc: 'Show "typing…" while you\'re writing a reply' },
      { key: "last_seen_visibility", kind: "choice", title: "Last seen & online", desc: "Who can see when you were last active", choices: REL_POLICY },
      { key: "group_invite_policy", kind: "choice", title: "Group invites", desc: "Who can add you to a group chat", choices: REL_POLICY },
    ],
  },
];

/** The comment word filter's limits (app/api/privacy: up to 50 words of 1–40 letters). */
export const KEYWORD_MAX = 50;
export const KEYWORD_LEN = 40;

/** Add a word to the filter, as the website does: trimmed, lowercased, no repeats, at most 50. */
export function withKeyword(list: string[], word: string): string[] {
  const w = word.trim().toLowerCase().slice(0, KEYWORD_LEN);
  if (!w || list.includes(w) || list.length >= KEYWORD_MAX) return list;
  return [...list, w];
}

export const NOTIFICATION_CATEGORIES: { key: string; label: string; locked?: boolean }[] = [
  { key: "social", label: "Social (likes, comments, follows, messages)" },
  { key: "downloads", label: "Downloads" },
  { key: "community", label: "Communities" },
  { key: "news", label: "News" },
  { key: "premium", label: "Premium & billing" },
  { key: "security", label: "Security", locked: true },
  { key: "system", label: "System & announcements" },
];

export const LOCK_SCREEN: { value: "full" | "no_preview" | "hidden"; label: string; hint: string }[] = [
  { value: "full", label: "Show all", hint: "Who it's from and what they said." },
  { value: "no_preview", label: "No preview", hint: 'Who it\'s from, but "New message" instead of the text.' },
  { value: "hidden", label: "Hide all", hint: 'Just "You have a new notification" — no name, text or photo.' },
];

export const PRESENCE: { value: PresenceStatus; label: string; hint: string }[] = [
  { value: "available", label: "Available", hint: "Shown as online as usual" },
  { value: "away", label: "Away", hint: "Auto-clears the moment you're back" },
  { value: "busy", label: "Busy", hint: "Still reachable, just heads-down" },
  { value: "dnd", label: "Do Not Disturb", hint: "No push notifications at all" },
  { value: "invisible", label: "Invisible", hint: "Never appear online to anyone" },
];

/** "9 PM" for an hour 0–23, in the phone's own style. */
export function hourLabel(h: number): string {
  const d = new Date();
  d.setHours(((Math.round(h) % 24) + 24) % 24, 0, 0, 0);
  return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** Whole days from now until `iso`, never below 0. */
export function daysUntil(iso: string, now = Date.now()): number {
  return Math.max(0, Math.ceil((new Date(iso).getTime() - now) / 864e5));
}

/** The server's minimum password length (lib/auth/password-code MIN_MEMBER_PASSWORD_LENGTH). */
export const MIN_PASSWORD = 8;

/** The server's grace period before a deleted account is purged (lib/account/deletion ACCOUNT_DELETION_GRACE_DAYS). */
export const DELETION_GRACE_DAYS = 30;

/* Stories and Discovery — the website's own choices and words (lib/social/story-settings.ts, lib/discovery/fields.ts;
   spec.test.ts reads those files and fails if they drift). */
export const STORY_AUDIENCE: { value: "everyone" | "close_friends"; label: string; hint: string }[] = [
  { value: "everyone", label: "Everyone who can see your stories", hint: "Follows your profile's privacy: public, followers-only or private." },
  { value: "close_friends", label: "Close friends", hint: "Only the friends you star as favourites. They see a green ring." },
];
export const STORY_REPLIES: { value: "everyone" | "following" | "off"; label: string; hint: string }[] = [
  { value: "everyone", label: "Everyone", hint: "Anyone who can see the story can reply or react." },
  { value: "following", label: "People you follow", hint: "Only people you follow back can reply or react." },
  { value: "off", label: "Off", hint: "Nobody can reply to or react to your stories." },
];
/** The fields you can choose to be found by; username and name always work. City and country start off. */
export const DISCOVERY_FIELDS: { key: string; label: string; hint: string; location?: true }[] = [
  { key: "headline", label: "Headline", hint: "The one line under your name." },
  { key: "category", label: "Category", hint: "What you do — “Coffee roaster”, “Civil engineering”." },
  { key: "skills", label: "Skills", hint: "The skills listed on your profile." },
  { key: "languages", label: "Languages", hint: "Languages you speak." },
  { key: "city", label: "City", hint: "Let people find you by the city on your profile.", location: true },
  { key: "country", label: "Country", hint: "Let people find you by country.", location: true },
];

/** Turn one field on or off, keeping the list's order and each key once. */
export function toggledField(fields: string[], key: string, on: boolean): string[] {
  const rest = fields.filter((f) => f !== key);
  return on ? [...rest, key] : rest;
}
