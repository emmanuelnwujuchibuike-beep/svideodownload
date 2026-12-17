/**
 * Feature-flag registry — the single source of truth for every runtime toggle in
 * the Frenzsave ecosystem. This is the Config/Feature-Flag service named in the
 * Engineering Constitution's Gap Ledger (docs/CONSTITUTION.md, Article VI).
 *
 * ── Why a static registry (like `lib/platform/modules.ts`) ────────────────────
 *
 * Flags are DECLARED here in code, in one plain array. The *state* of a flag (a
 * kill switch, a rollout percentage) is an admin-editable override that lives in
 * the database; the flag's identity, meaning, default and targeting live here so
 * they are typed, reviewable in a PR, and impossible to typo at a call site. A
 * flag that isn't declared here cannot be referenced — the same discipline the
 * module registry uses to keep nav/RBAC/search from drifting.
 *
 * ── Dependency-light on purpose ───────────────────────────────────────────────
 *
 * This file is types + pure functions only (it imports one TYPE). The database
 * read lives in `./flags-store` (server-only). So `resolveFlag` can be unit-tested
 * with no I/O, and a Client Component can hold a resolved boolean handed down from
 * the server without pulling the store — or the Supabase client — into its bundle.
 * Per the Constitution's load-time guarantee: a flag that is OFF costs 0 client JS.
 */
import type { BillingPlan } from "@/lib/monetization/types";

/** The visitor a flag is being resolved for. */
export interface FlagContext {
  plan: BillingPlan;
  isAdmin: boolean;
  /**
   * Stable per-user id used to bucket percentage rollouts deterministically.
   * Anonymous visitors have none — see the anon rule in {@link resolveFlag}.
   */
  userId?: string | null;
}

/** The admin-editable half of a flag, persisted per id. All fields optional. */
export interface FlagOverride {
  /**
   * Manual switch. `true` forces ON, `false` forces OFF (a kill switch), and
   * `null`/absent defers to the rollout + default. An explicit value always wins
   * over a percentage rollout — that is the whole point of a kill switch.
   */
  enabled?: boolean | null;
  /** 0–100. Overrides the flag's declared `rollout`. `null`/absent = no override. */
  rolloutPercentage?: number | null;
  /** Scheduled activation (ISO). The flag can't resolve on before this. */
  activeFrom?: string | null;
  /** Scheduled deactivation (ISO). The flag resolves off after this. */
  activeUntil?: string | null;
}

export type FlagCategory = "product" | "experiment" | "ops" | "kill-switch";

export interface FeatureFlag {
  /** Stable, unique, kebab-case id. Never reuse or rename. e.g. "smart-assistant-widget". */
  id: string;
  /** Human label for the admin panel. */
  label: string;
  /** One line: what turning this on does, and what OFF means. */
  description: string;
  category: FlagCategory;
  /**
   * Default when there is no override and no `rollout`. Expressed as a percentage
   * internally: `true` ⇒ 100%, `false` ⇒ 0%. Keeping OFF as the default for a new
   * flag means shipping the flag is behaviour-preserving until someone ramps it.
   */
  defaultEnabled: boolean;
  /**
   * Optional declared rollout percentage (0–100). When set, it replaces
   * `defaultEnabled` as the baseline and gates ON by deterministic per-user
   * bucketing. An admin override still takes precedence.
   */
  rollout?: number;
  /**
   * Optional entitlement gate. When present, the flag can only be ON for these
   * plans — a hard AND applied before everything else, so a "business" flag is
   * never on for a free user even at 100% rollout or a forced-on override.
   */
  plans?: BillingPlan[];
  /**
   * If true, an admin always resolves ON (except when the plan gate excludes them),
   * so operators can preview a flag before ramping it. Does not affect other users.
   */
  adminBypass?: boolean;
  /**
   * Flag dependency: this flag can only be ON if the named flag is also ON for the
   * same visitor. Resolved by `resolveFlagWithDeps` (cycle-guarded). Structural, so
   * declared here rather than as a runtime override.
   */
  requires?: string;
  /**
   * May this flag's *resolved boolean* be read on the client, via `GET /api/flags`
   * + `useFlag()`? Default false ⇒ server-only. Set true for flags that gate a
   * client island or a statically-generated page (the root layout can't read a
   * runtime flag without un-static-ing every route). Only the boolean is exposed —
   * never the rollout %, the override, or another user's assignment.
   */
  clientReadable?: boolean;
  /** Where this flag is read. Free text for humans; "pending" until wired. */
  consumer: string;
}

/* --------------------------------- registry -------------------------------- */

export const FLAGS: FeatureFlag[] = [
  {
    id: "smart-assistant-widget",
    label: "Smart assistant widget",
    description:
      "Mounts the floating assistant. OFF today (the widget is unmounted in app/layout.tsx), so this ships behavior-preserving; flip it to preview the re-mount.",
    category: "product",
    defaultEnabled: false,
    adminBypass: true,
    // Client-readable so a client island can gate on it via useFlag() without the
    // static root layout ever reading a runtime flag. The widget re-mount itself
    // stays a deliberate follow-up (a product call about a parked feature), but the
    // read path it would use now exists and is exercised by /api/flags.
    clientReadable: true,
    consumer: "client via useFlag('smart-assistant-widget') — widget re-mount pending",
  },
  {
    /*
      The streak system's kill switch (brief §21). ON by default because the
      feature ships enabled; the point of the flag is that it can be turned OFF
      without deleting anyone's streak — every route reads it and degrades to a
      neutral state, so the tables keep their data and flipping it back restores
      every user exactly where they were.
    */
    id: "streak-system",
    label: "Daily streaks",
    description:
      "Records daily activity and shows the streak chip, celebration and profile card. OFF makes every streak route return a neutral state — no recording, no UI — WITHOUT touching stored streaks.",
    category: "product",
    defaultEnabled: true,
    consumer: "server — app/api/streak/* via isEnabled()",
  },
  {
    id: "streak-notifications",
    label: "Streak reminders",
    description:
      "The 2pm 'don't lose your streak' push. OFF stops the scheduled job sending, and nothing else — streaks keep accruing. Requires streak-system.",
    category: "product",
    defaultEnabled: true,
    requires: "streak-system",
    consumer: "server — app/api/cron/streak-reminders",
  },
  {
    /*
      Owner, 2026-12-17: Scan & Rewatch in the native app saves media from pasted links like the website's
      downloader, controlled from the admin dashboard and OFF until the admin turns it on. While OFF the app shows
      its standing message (Frenz can't save media from other apps or sites) and the server refuses too, so an
      older app build can't get around it. App Store guideline 5.2.3 is the reason this ships off.
    */
    id: "app-media-saving",
    label: "App: save media from links",
    description:
      "The native app's Scan & Rewatch saves media from pasted links through the downloader (same limits as the website). OFF — the default — makes the app refuse those links with its standard message, and the app's media routes answer 403.",
    category: "kill-switch",
    defaultEnabled: false,
    consumer: "server — app/api/v1/app/config, app/api/v1/app/media, app/api/v1/app/media/file",
  },
];

/* --------------------------------- resolve --------------------------------- */

/**
 * Deterministic 0–99 bucket for `(flagId, userId)`. Pure, dependency-free
 * (FNV-1a, not crypto — this is bucketing, not security). The same user lands in
 * the same bucket for a given flag on every instance and every request, so a 20%
 * rollout is a stable 20% of users, not a fresh dice roll each page load.
 */
export function bucketOf(flagId: string, userId: string): number {
  let h = 0x811c9dc5;
  const key = `${flagId}:${userId}`;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    // h * 16777619, kept in 32-bit space without overflow via Math.imul.
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) % 100;
}

/**
 * Resolve a flag to a boolean. Pure — no I/O — so it is exhaustively testable.
 *
 * Resolution order (first decisive rule wins):
 *   1. Plan gate      — if `flag.plans` excludes the context plan ⇒ OFF (hard AND).
 *   2. Admin preview  — if `flag.adminBypass` and the context is an admin ⇒ ON.
 *   3. Manual override — `override.enabled === true|false` ⇒ ON|OFF (kill switch).
 *   4. Rollout        — effective % (override ?? flag.rollout ?? default→0/100):
 *                       ≤0 ⇒ OFF, ≥100 ⇒ ON, else bucket(userId) < %.
 *                       An anonymous visitor (no userId) can't be bucketed, so a
 *                       partial rollout resolves OFF for them — conservative on
 *                       purpose; use a 100% or plan-gated flag for anon surfaces.
 */
export function resolveFlag(
  flag: FeatureFlag,
  override: FlagOverride | undefined,
  ctx: FlagContext,
  now: number = Date.now(),
): boolean {
  // 1. Entitlement gate — hardest rule, not previewable.
  if (flag.plans && !flag.plans.includes(ctx.plan)) return false;

  // 2. Admin preview.
  if (flag.adminBypass && ctx.isAdmin) return true;

  // 3. Manual override (kill switch / force-on). Force-on wins over the schedule
  //    too — an operator testing a not-yet-scheduled flag expects it on.
  if (override?.enabled === true) return true;
  if (override?.enabled === false) return false;

  // 4. Schedule window — scheduled activation / deactivation.
  if (override?.activeFrom && now < Date.parse(override.activeFrom)) return false;
  if (override?.activeUntil && now > Date.parse(override.activeUntil)) return false;

  // 5. Percentage rollout.
  const pct =
    override?.rolloutPercentage ??
    flag.rollout ??
    (flag.defaultEnabled ? 100 : 0);
  if (pct <= 0) return false;
  if (pct >= 100) return true;
  if (!ctx.userId) return false;
  return bucketOf(flag.id, ctx.userId) < pct;
}

/**
 * Resolve a flag including its dependency chain: a flag with `requires` is only ON
 * when the flag it depends on is also ON for the same visitor. Cycle-guarded via
 * `seen`. Pure.
 */
export function resolveFlagWithDeps(
  flagId: string,
  flags: FeatureFlag[],
  overrides: Record<string, FlagOverride>,
  ctx: FlagContext,
  now: number = Date.now(),
  seen: Set<string> = new Set(),
): boolean {
  const flag = flags.find((f) => f.id === flagId);
  if (!flag) return false;
  if (flag.requires && !seen.has(flagId)) {
    seen.add(flagId);
    if (!resolveFlagWithDeps(flag.requires, flags, overrides, ctx, now, seen)) return false;
  }
  return resolveFlag(flag, overrides[flagId], ctx, now);
}

/* --------------------------------- queries --------------------------------- */

/** All declared flags, in declaration order. */
export function getFlags(): FeatureFlag[] {
  return FLAGS;
}

/**
 * Flags whose resolved boolean may be exposed to the client (`GET /api/flags`).
 * The allow-list that keeps operational/server-only flags off the wire.
 */
export function getClientReadableFlags(): FeatureFlag[] {
  return FLAGS.filter((f) => f.clientReadable);
}

/** A flag by its stable id, or undefined. */
export function getFlag(id: string): FeatureFlag | undefined {
  return FLAGS.find((f) => f.id === id);
}

/** Default context for a request with no session yet. */
export const ANON_FLAG_CONTEXT: FlagContext = { plan: "free", isAdmin: false, userId: null };
