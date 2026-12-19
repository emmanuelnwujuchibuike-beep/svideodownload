/**
 * Exclusive in the app — the rules, kept apart from the screens so they are tested.
 *
 * Exclusive is specially made content people pay for: AI movies, series, lessons, behind the scenes. It is not
 * "adult content". Frenz is 18+ (members confirm their age once, after signing in). A post its creator (or our team) labels Mature
 * (non-sexual nudity, suggestive, violent or strong language) stays covered until the member turns "Show mature content" on. Sexually
 * explicit content is never allowed, Mature or not (owner, 2026-10-18; confirmed 2026-12-19).
 *
 * On iPhone the Mature switch lives on the website only, and Exclusive is never sold in the iPhone app.
 */
import { FrenzsaveError, type AgeState, type ExclusiveDiscoverCreator } from "@frenzsave/sdk";

export const EXCLUSIVE_ABOUT = "Specially made content from creators — AI movies, series, lessons and more.";
export const MATURE_ABOUT = "Posts labelled Mature show non-sexual nudity (art, swimwear, breastfeeding, medical), suggestive or violent content or strong language. While this is off they're fully covered. Frenz never allows sexually explicit content.";
export const MATURE_WEB_NOTE = "On iPhone, turn this on at frenzsave.com in Account → Personalization. It applies here straight away.";
/** The pop-up before mature posts are turned on — the same words as the website's (features/account/discovery-controls.tsx). */
export const MATURE_CONFIRM = {
  title: "Turn on mature posts?",
  body: "You'll see posts labelled Mature: non-sexual nudity, suggestive or violent content and strong language. You must be 18 or older. You can turn this off any time.",
} as const;
/** What a covered post says (features/mature/MatureCover.tsx); tapping it opens Settings → Mature content. */
export const MATURE_COVER = { title: "Mature content", body: "Turn on mature posts in Settings to see this." } as const;
/** Where the cover leads. */
export const MATURE_SETTINGS_PATH = "/account/mature";

/** The oldest year of birth the check accepts (the server checks again). */
export const DOB_MIN_YEAR = 1900;

/** "YYYY-MM-DD" from what was typed, or null when it isn't a real past date. */
export function dobIso(day: string, month: string, year: string, now = new Date()): string | null {
  if (!/^\d{1,2}$/.test(day.trim()) || !/^\d{1,2}$/.test(month.trim()) || !/^\d{4}$/.test(year.trim())) return null;
  const d = Number(day);
  const m = Number(month);
  const y = Number(year);
  if (y < DOB_MIN_YEAR || m < 1 || m > 12 || d < 1) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  // 31 February rolls into March: not a real date
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  if (date.getTime() > now.getTime()) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Who must answer the age screen before using the app: anyone not known to be an adult. */
export function needsAgeScreen(age: AgeState | null): boolean {
  return !!age && age.status !== "adult";
}

/** The Mature switch is in the app on Android only; on iPhone it is on the website. */
export function matureSwitchInApp(os: string): boolean {
  return os !== "ios";
}

/** Exclusive is never sold in the iPhone app (no purchase, no price, no link out to pay). */
export function sellsInApp(os: string): boolean {
  return os !== "ios";
}

export type OpenRefusal = "age" | "mature" | "locked" | "signin" | "other";

/** Why opening an Exclusive post was refused (the server's own code, never guessed from the words). */
export function openRefusal(e: unknown): OpenRefusal {
  if (!(e instanceof FrenzsaveError)) return "other";
  const code = (e.details as { code?: unknown } | undefined)?.code;
  if (code === "age_required") return "age";
  if (code === "mature_off") return "mature";
  if (e.status === 401) return "signin";
  if (e.status === 403 || e.status === 404) return "locked";
  return "other";
}

/** "$5.50 / 30 days" in US dollars from integer cents — no floating point on money. */
export function usdText(cents: number): string {
  const c = Math.max(0, Math.trunc(cents));
  const whole = Math.trunc(c / 100);
  const rest = c % 100;
  return `$${whole.toLocaleString("en-US")}${rest ? `.${String(rest).padStart(2, "0")}` : ""}`;
}

/** What a discover card says about the price: inquiry, the server's total, or nothing on iPhone. */
export function priceLine(c: Pick<ExclusiveDiscoverCreator, "inquiry" | "totalCents" | "periodDays">, os: string): string | null {
  if (c.inquiry) return "Price on inquiry";
  if (!sellsInApp(os)) return null;
  return `${usdText(c.totalCents)} / ${c.periodDays} days`;
}

/* ── The feed's look, after the website (features/sub/exclusive-feed.tsx, locked-reels.tsx, blurred-slides.tsx) ── */

/** A blurred album moves on every SLIDE_MS (one loop of a blurred clip). */
export const SLIDE_MS = 4000;
/** A locked card sits after every LOCKED_EVERY posts; the rest after the last. */
export const LOCKED_EVERY = 3;

type BlurSlide = { kind: "image" | "video"; blurUrl?: string; blurVideoUrl?: string };

/** The slider position (0–100) for a post's blur level — a named band answers its anchor (lib/sub/blur-level.ts). */
export function blurAmount(level: unknown): number {
  if (level === "light") return 15;
  if (level === "strong") return 85;
  if (typeof level === "string" && /^b(\d|[1-9]\d|100)$/.test(level)) return Number(level.slice(1));
  return 50;
}

/**
 * The extra blur on a locked still, in points. The stored still is already only 20 px wide, so nothing is in it to
 * un-blur: this is the look the creator chose, never the gate.
 */
export function blurRadiusFor(level: unknown): number {
  return Math.round(4 + blurAmount(level) / 8);
}

/** Every item of a locked post as the server sent it; one slide from the older fields, or none. */
export function slidesOf(card: { slides?: BlurSlide[]; blurUrl?: string; blurVideoUrl?: string; coverUrl?: string | null }): BlurSlide[] {
  if (card.slides?.length) return card.slides;
  if (card.blurVideoUrl || card.blurUrl) return [{ kind: card.blurVideoUrl ? "video" : "image", blurUrl: card.blurUrl, blurVideoUrl: card.blurVideoUrl }];
  return [];
}

/** A locked post's chip — "Video", "Video · 3 items", "Photo set · 4", "Photo". */
export function lockedKindLabel(card: { hasVideo: boolean; items: number }): string {
  if (card.hasVideo) return card.items > 1 ? `Video · ${card.items} items` : "Video";
  return card.items > 1 ? `Photo set · ${card.items}` : "Photo";
}

/** The line under a locked post's lock, from the creator's real post count. */
export function unlockLine(total: number | null | undefined, inquiry = false): string {
  if (inquiry) return "Ask the creator to unlock it";
  return total && total > 1 ? `Subscribe to unlock all ${total.toLocaleString("en-US")} posts` : "Subscribe to unlock it";
}

/** One stream: subscribed posts, with a locked card after every third and the rest after the last. */
export function interleave<P, C>(posts: P[], locked: C[]): ({ kind: "post"; post: P } | { kind: "locked"; card: C })[] {
  const out: ({ kind: "post"; post: P } | { kind: "locked"; card: C })[] = [];
  let li = 0;
  posts.forEach((post, i) => {
    out.push({ kind: "post", post });
    if ((i + 1) % LOCKED_EVERY === 0 && li < locked.length) out.push({ kind: "locked", card: locked[li++]! });
  });
  while (li < locked.length) out.push({ kind: "locked", card: locked[li++]! });
  return out;
}

/** The membership chip on a subscribed creator's post, from the server's period_end (never an invented date). */
export function membershipChip(accessUntil: string | null | undefined, now = Date.now()): { tone: "active" | "ending" | "ended"; text: string } | null {
  if (accessUntil === undefined) return null;
  if (!accessUntil || Number.isNaN(Date.parse(accessUntil))) return { tone: "active", text: "Subscribed" };
  const end = Date.parse(accessUntil);
  if (end <= now) return { tone: "ended", text: "Access ended" };
  // the last three days: when it ends (it never renews by itself)
  if (end - now <= 3 * 86_400_000) return { tone: "ending", text: `Ends ${new Date(end).toLocaleDateString("en-US", { month: "short", day: "numeric" })}` };
  return { tone: "active", text: "Subscribed" };
}

/** "12.4K" — the hero cards' real figures. */
export function compactFigure(n: number): string {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(Math.floor(n / 100) / 10).toString()}K`;
  return `${(Math.floor(n / 100_000) / 10).toString()}M`;
}

/** The server said the age check is needed first (PATCH /api/home-preferences → 403 { code: "age_required" }). */
export function isAgeRequired(e: unknown): boolean {
  if (!(e instanceof FrenzsaveError) || e.status !== 403) return false;
  const d = e.details as { code?: unknown } | undefined;
  return d?.code === "age_required";
}
