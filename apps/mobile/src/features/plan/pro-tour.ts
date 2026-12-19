/**
 * The Pro / Business welcome tour (owner 2026-12-19: "the app doesn't have the pro plan tour and welcome after a user
 * subscribe to pro" — "more premium, more luxurious, more entertaining and more understandable than the website").
 *
 * Pure: the screen (src/app/pro-welcome.tsx) draws these slides; pro-tour.test.ts pins each slide's `source` to the
 * plan's own feature list (lib/monetization/plan-features.ts), so the tour can never promise something the plan doesn't
 * give. Every slide says, in one plain sentence, what changes for YOU — and where to try it now.
 *
 * App Store 3.1.1: nothing here sells or prices anything — it explains a plan the member already has.
 */
import type { BillingPlan } from "@frenzsave/sdk";

export type PaidPlan = "pro" | "business";

/** Which little animation a slide plays (each is drawn by the tour screen). */
export type TourArt =
  | "crown"
  | "ad-skip"
  | "counter"
  | "batch"
  | "big-file"
  | "vault"
  | "wallpaper"
  | "ai-lanes"
  | "badge"
  | "analytics"
  | "storage"
  | "montage"
  | "finale";

export interface TourSlide {
  id: string;
  /** Small gold line above the title. */
  kicker: string;
  title: string;
  /** The one-sentence "what this means for you" — plain words, no jargon. */
  plain: string;
  /** The plan's own feature line this slide explains (exactly as plan-features.ts words it). Null for intro/finale. */
  source: string | null;
  art: TourArt;
  /** Numbers the art animates between (e.g. 150 → 1,000 saves a day). */
  from?: number;
  to?: number;
  /** Lanes / links the art draws. */
  count?: number;
  /** "Try it now" — an app route that really exists. */
  tryIt?: { label: string; href: string };
}

export function isPaidPlan(plan: BillingPlan | string | null | undefined): plan is PaidPlan {
  return plan === "pro" || plan === "business";
}

export function planName(plan: PaidPlan): string {
  return plan === "business" ? "Business" : "Pro";
}

/** Show the tour once per plan: a paid plan the phone hasn't welcomed yet (moving Pro → Business welcomes again). */
export function shouldShowTour(plan: BillingPlan | string | null | undefined, shownFor: string | null): plan is PaidPlan {
  return isPaidPlan(plan) && shownFor !== plan;
}

const PRO_SLIDES: TourSlide[] = [
  {
    id: "no-ad",
    kicker: "Save straight away",
    title: "No ad before your saves",
    plain: "Tap Save and your video downloads right away — no ad to sit through first, even on big or top-quality files.",
    source: "No ads on downloads — skip the ad on large or top-quality files",
    art: "ad-skip",
    tryIt: { label: "Save a video", href: "/scan-rewatch" },
  },
  {
    id: "daily",
    kicker: "Save far more",
    title: "1,000 saves a day",
    plain: "Free stops at 150 a day. You can now save up to 1,000 every day — the count starts again each day.",
    source: "1,000 downloads/day",
    art: "counter",
    from: 150,
    to: 1000,
  },
  {
    id: "batch",
    kicker: "Many at once",
    title: "6 links in one go",
    plain: "Paste up to 6 links together and save them all with one tap — as many times a day as you like, with no ad.",
    source: "Batch downloads — up to 6 links, unlimited per day, no ad",
    art: "batch",
    count: 6,
    tryIt: { label: "Save several links", href: "/multi-save" },
  },
  {
    id: "big-files",
    kicker: "No size wall",
    title: "Big files welcome",
    plain: "Free saves stop at 200 MB per file. Yours don't — long videos and full-quality files come through whole.",
    source: "Save big files — no 200 MB limit on one download",
    art: "big-file",
    from: 200,
  },
  {
    id: "vault",
    kicker: "Your private corner",
    title: "Unlimited Private History",
    plain: "Keep as much as you like in Private History, locked behind your PIN. Free members get 1 GB.",
    source: "Unlimited Private History behind your PIN — Free keeps 1 GB",
    art: "vault",
    tryIt: { label: "Open Private History", href: "/history" },
  },
  {
    id: "wallpapers",
    kicker: "Sharper screens",
    title: "4K and Pro wallpapers",
    plain: "Every wallpaper marked Pro is yours now, in crisp 4K for your lock screen and home screen.",
    source: "4K wallpapers and every wallpaper marked Pro",
    art: "wallpaper",
    tryIt: { label: "Browse wallpapers", href: "/wallpapers" },
  },
  {
    id: "ai",
    kicker: "Create faster",
    title: "Two Frenz AI creations at once",
    plain: "Start a second creation while the first is still making — no waiting in line behind yourself.",
    source: "Frenz AI — 2 generations running at once instead of 1",
    art: "ai-lanes",
    count: 2,
    tryIt: { label: "Open Frenz AI", href: "/ai-video" },
  },
  {
    id: "badge",
    kicker: "Wear it",
    title: "Your Pro badge",
    plain: "A Pro badge now sits beside your name. You choose who sees it — everyone, followers, friends or only you.",
    source: "The Pro badge beside your name",
    art: "badge",
    tryIt: { label: "Choose who sees it", href: "/account/privacy" },
  },
];

const BUSINESS_SLIDES: TourSlide[] = [
  {
    id: "ad-free",
    kicker: "Nothing in your way",
    title: "100% ad-free",
    plain: "No ads anywhere — not before saves, not in your feed, not even in your download history.",
    source: "100% ad-free — every surface, including your download history",
    art: "ad-skip",
    tryIt: { label: "Save a video", href: "/scan-rewatch" },
  },
  {
    id: "analytics",
    kicker: "Know what works",
    title: "Creator analytics",
    plain: "See how each post does — its views, how people react and how your audience grows over time.",
    source: "Creator analytics — per-post views, engagement & audience growth",
    art: "analytics",
  },
  {
    id: "daily",
    kicker: "The highest limit",
    title: "10,000 saves a day",
    plain: "Save up to 10,000 every day — ten times Pro. The count starts again each day.",
    source: "10,000 downloads/day",
    art: "counter",
    from: 1000,
    to: 10000,
  },
  {
    id: "storage",
    kicker: "Room for everything",
    title: "Unlimited cloud storage",
    plain: "Your private cloud has no ceiling. Keep every save without ever clearing space.",
    source: "Unlimited private cloud storage",
    art: "storage",
    tryIt: { label: "Open your history", href: "/history" },
  },
  {
    id: "ai",
    kicker: "Create in parallel",
    title: "Three Frenz AI creations at once",
    plain: "Run three creations side by side — start the next idea while the others are still making.",
    source: "Frenz AI — 3 generations running at once",
    art: "ai-lanes",
    count: 3,
    tryIt: { label: "Open Frenz AI", href: "/ai-video" },
  },
  {
    id: "pro-too",
    kicker: "And all of Pro",
    title: "Everything in Pro, included",
    plain: "6-link batches, big files, unlimited Private History, 4K wallpapers and your badge — choose who sees it in Privacy.",
    source: "Everything in Pro",
    art: "montage",
    tryIt: { label: "Choose who sees your badge", href: "/account/privacy" },
  },
];

/** The whole tour: a grand welcome, the plan's slides, then "you're all set" (with the optional two-tap survey). */
export function tourFor(plan: PaidPlan): TourSlide[] {
  const name = planName(plan);
  return [
    {
      id: "welcome",
      kicker: "Welcome to the club",
      title: `You're ${name} now`,
      plain: `Here's everything that just changed for you — swipe through, it takes under a minute.`,
      source: null,
      art: "crown",
    },
    ...(plan === "business" ? BUSINESS_SLIDES : PRO_SLIDES),
    {
      id: "finale",
      kicker: "You're all set",
      title: `Enjoy ${name}`,
      plain: "It's all switched on already — nothing else to set up. You can replay this tour from Settings any time.",
      source: null,
      art: "finale",
    },
  ];
}

/**
 * The optional survey's choices — the website's own (lib/ai/credits/plan-survey.ts, SITE_SURVEY_FEATURES and
 * PLAN_SURVEY_GOALS); pro-tour.test.ts checks every id still exists there, so the server never drops an answer.
 */
export const SURVEY_FEATURES: readonly { id: string; label: string }[] = [
  { id: "no_ads", label: "No ads on saves" },
  { id: "batch", label: "Bigger batches" },
  { id: "daily_downloads", label: "More saves a day" },
  { id: "cloud_storage", label: "More storage" },
  { id: "ai_concurrency", label: "More Frenz AI at once" },
  { id: "api", label: "API access" },
];

export const SURVEY_GOALS: readonly { id: string; label: string }[] = [
  { id: "content", label: "Content for my socials" },
  { id: "business", label: "My business or brand" },
  { id: "fun", label: "Fun with friends" },
  { id: "learning", label: "Learning and experimenting" },
];

/** What the survey sends — null when nothing was picked (the tour then sends nothing at all). */
export function surveyAnswer(features: readonly string[], goal: string | null): { features: string[]; goal: string | null; comment: null } | null {
  const known = new Set(SURVEY_FEATURES.map((f) => f.id));
  const picked = [...new Set(features.filter((f) => known.has(f)))];
  const g = goal && SURVEY_GOALS.some((x) => x.id === goal) ? goal : null;
  return picked.length || g ? { features: picked, goal: g, comment: null } : null;
}

/** "1,000" — the counter's frames, with the thousands comma, never a decimal. */
export function countText(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}
