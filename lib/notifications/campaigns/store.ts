import "server-only";

import { CampaignInput, displayStatus, isCustom, newCampaignKey, TARGET, toCampaignDef, TRANSITIONS, type CampaignRow, type CustomContent, type DisplayStatus, type StoredStatus } from "@/lib/notifications/campaigns/custom";
import { campaignByKey, CAMPAIGNS, type CampaignDef } from "@/lib/notifications/campaigns/registry";
import { recordConfigChangeStrict } from "@/lib/platform/config-audit";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  CAMPAIGN STATE — every admin write goes through here (Phase 4)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Server-only, service role, called by the admin API routes AFTER requireAdminApi. Every write is:
 *   · validated on the server (custom.ts CampaignInput) — the dashboard's own checks are a convenience only
 *   · compare-and-set on the row's status AND updated_at, so two admins (or two tabs) can never both win, and an
 *     edit made against an old copy is refused with 409 instead of silently overwriting the newer one
 *   · audited in config_audit_log (surface "notification_campaigns") — and refused if the audit cannot be written
 *
 * Only a DRAFT can be edited. Activation is a separate, explicit action that re-validates the stored campaign, and
 * requires the caller to confirm they saw the activation rules (custom.ts ACTIVATION_RULES), including the legal
 * review warning. The code-declared campaigns (registry.ts) are listed and can be activated, paused, resumed or
 * archived, but their copy and audience are reviewed code and cannot be edited here.
 */

type Db = ReturnType<typeof createAdminClient>;
const COLUMNS = "key, status, channels, content, segment, local_window_start, local_window_end, activated_at, created_at, updated_at";

export type StoreResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string; issues?: unknown };

export interface CampaignView {
  key: string;
  builtin: boolean;
  stored: StoredStatus | null;
  status: DisplayStatus;
  channels: string[];
  name: string;
  description: string;
  type: string | null;
  audience: string | null;
  content: CustomContent | null;
  localWindow: { start: number; end: number };
  activatedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/** A unique, strictly increasing-enough stamp for compare-and-set (microsecond digits that Postgres keeps). */
function stamp(now: Date): string {
  return `${now.toISOString().slice(0, 23)}${String(Math.floor(Math.random() * 1000)).padStart(3, "0")}Z`;
}

function builtinName(def: CampaignDef): string {
  return def.key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

export function toView(row: CampaignRow | null, def: CampaignDef | null, now: Date): CampaignView {
  const content = row && isCustom(row.content) ? row.content : null;
  return {
    key: row?.key ?? def!.key,
    builtin: !!def,
    stored: row?.status ?? null,
    status: row ? displayStatus(row, now) : "draft",
    channels: row?.channels ?? [...(def?.channels ?? [])],
    name: content?.name ?? (def ? builtinName(def) : row!.key),
    description: content?.description ?? (def ? `Built-in ${def.kind} campaign (${def.audience}). Copy and audience are reviewed code.` : ""),
    type: content?.type ?? null,
    audience: content?.audience ?? null,
    content,
    localWindow: { start: row?.local_window_start ?? 10, end: row?.local_window_end ?? 20 },
    activatedAt: row?.activated_at ?? null,
    createdAt: row?.created_at ?? null,
    updatedAt: row?.updated_at ?? null,
  };
}

export async function readRow(db: Db, key: string): Promise<{ row: CampaignRow | null; error: boolean }> {
  const { data, error } = await db.from("notification_campaigns").select(COLUMNS).eq("key", key).maybeSingle();
  return { row: (data as CampaignRow | null) ?? null, error: !!error };
}

/** Every campaign: the stored rows, plus each code-declared campaign that has no row yet (shown as a draft). */
export async function listCampaigns(db: Db = createAdminClient(), now = new Date()): Promise<StoreResult<CampaignView[]>> {
  const { data, error } = await db.from("notification_campaigns").select(COLUMNS).order("updated_at", { ascending: false }).limit(200);
  if (error) return { ok: false, status: 503, error: "Campaigns could not be read." };
  const rows = (data ?? []) as CampaignRow[];
  const byKey = new Map(rows.map((r) => [r.key, r]));
  const views = rows.map((r) => toView(r, campaignByKey(r.key) ?? null, now));
  for (const def of CAMPAIGNS as readonly CampaignDef[]) if (!byKey.has(def.key)) views.push(toView(null, def, now));
  return { ok: true, value: views };
}

function contentOf(input: CampaignInput): CustomContent {
  const { channels: _c, localWindow: _w, ...rest } = input;
  return { v: 1, custom: true, ...rest };
}

/** Back from a stored custom row to the input shape, so activation re-validates exactly what will send. */
export function inputOf(row: CampaignRow): unknown {
  if (!isCustom(row.content)) return null;
  const { v: _v, custom: _c, ...rest } = row.content;
  return { ...rest, channels: row.channels ?? [], localWindow: { start: row.local_window_start ?? 10, end: row.local_window_end ?? 20 } };
}

async function audit(actorId: string, targetId: string, action: string, before: unknown, after: unknown): Promise<boolean> {
  return recordConfigChangeStrict({ actorId, surface: "notification_campaigns", targetId, action, before, after });
}

export async function createDraft(raw: unknown, actorId: string, db: Db = createAdminClient(), now = new Date()): Promise<StoreResult<CampaignView>> {
  const parsed = CampaignInput.safeParse(raw);
  if (!parsed.success) return { ok: false, status: 400, error: "The campaign is not valid.", issues: parsed.error.flatten() };
  const input = parsed.data;
  const key = newCampaignKey(input.name);
  const at = stamp(now);
  const row = {
    key,
    status: "draft",
    channels: input.channels,
    content: contentOf(input),
    segment: { audience: input.audience },
    local_window_start: input.localWindow.start,
    local_window_end: input.localWindow.end,
    created_by: actorId,
    updated_by: actorId,
    created_at: at,
    updated_at: at,
  };
  if (!(await audit(actorId, key, "campaign.create", null, row))) return { ok: false, status: 503, error: "The change could not be audited, so it was not made." };
  const { data, error } = await db.from("notification_campaigns").insert(row).select(COLUMNS).maybeSingle();
  if (error || !data) return { ok: false, status: error?.code === "23505" ? 409 : 503, error: "The draft could not be saved." };
  return { ok: true, value: toView(data as CampaignRow, null, now) };
}

/** Edit a DRAFT, against the copy the admin was looking at (`expectedUpdatedAt`). */
export async function updateDraft(key: string, raw: unknown, expectedUpdatedAt: unknown, actorId: string, db: Db = createAdminClient(), now = new Date()): Promise<StoreResult<CampaignView>> {
  if (campaignByKey(key)) return { ok: false, status: 400, error: "A built-in campaign's copy and audience are reviewed code and cannot be edited here." };
  if (typeof expectedUpdatedAt !== "string" || !expectedUpdatedAt) return { ok: false, status: 400, error: "Missing the version being edited." };
  const parsed = CampaignInput.safeParse(raw);
  if (!parsed.success) return { ok: false, status: 400, error: "The campaign is not valid.", issues: parsed.error.flatten() };
  const { row: before, error } = await readRow(db, key);
  if (error) return { ok: false, status: 503, error: "The campaign could not be read." };
  if (!before) return { ok: false, status: 404, error: "No such campaign." };
  if (before.status !== "draft") return { ok: false, status: 409, error: "Only a draft can be edited. Pause or archive does not reopen it for editing." };
  const input = parsed.data;
  const patch = {
    channels: input.channels,
    content: contentOf(input),
    segment: { audience: input.audience },
    local_window_start: input.localWindow.start,
    local_window_end: input.localWindow.end,
    updated_by: actorId,
    updated_at: stamp(now),
  };
  if (!(await audit(actorId, key, "campaign.edit", before, patch))) return { ok: false, status: 503, error: "The change could not be audited, so it was not made." };
  const { data } = await db.from("notification_campaigns").update(patch).eq("key", key).eq("status", "draft").eq("updated_at", expectedUpdatedAt).select(COLUMNS);
  const moved = ((data ?? []) as CampaignRow[])[0];
  if (!moved) return { ok: false, status: 409, error: "Someone changed this campaign since you opened it. Reload and try again." };
  return { ok: true, value: toView(moved, null, now) };
}

export type CampaignAction = keyof typeof TRANSITIONS;
export const isAction = (a: unknown): a is CampaignAction => typeof a === "string" && Object.prototype.hasOwnProperty.call(TRANSITIONS, a);

/**
 * Activate, pause, resume or archive — compare-and-set from the status the admin saw. Activation needs
 * `confirm: true` (the dashboard sends it only after showing the rules) and re-validates the stored campaign.
 */
export async function transition(
  key: string,
  action: CampaignAction,
  opts: { expectedUpdatedAt: unknown; confirm?: unknown },
  actorId: string,
  db: Db = createAdminClient(),
  now = new Date(),
): Promise<StoreResult<CampaignView>> {
  const def = campaignByKey(key) ?? null;
  let { row, error } = await readRow(db, key);
  if (error) return { ok: false, status: 503, error: "The campaign could not be read." };
  // a built-in campaign with no row yet is a draft: give it its row (as a draft) before the change
  if (!row && def) {
    const at = stamp(now);
    await db.from("notification_campaigns").upsert({ key, status: "draft", channels: [...def.channels], content: {}, segment: {}, created_by: actorId, updated_by: actorId, created_at: at, updated_at: at }, { onConflict: "key", ignoreDuplicates: true });
    ({ row, error } = await readRow(db, key));
    if (row && opts.expectedUpdatedAt === null) opts = { ...opts, expectedUpdatedAt: row.updated_at };
  }
  if (error) return { ok: false, status: 503, error: "The campaign could not be read." };
  if (!row) return { ok: false, status: 404, error: "No such campaign." };
  if (typeof opts.expectedUpdatedAt !== "string" || !opts.expectedUpdatedAt) return { ok: false, status: 400, error: "Missing the version being changed." };
  if (!TRANSITIONS[action].includes(row.status)) return { ok: false, status: 409, error: `A ${row.status} campaign cannot be ${action}d.` };

  if (action === "activate" || action === "resume") {
    if (action === "activate" && opts.confirm !== true) return { ok: false, status: 400, error: "Activation must be confirmed after reading the activation rules." };
    if (!def) {
      const check = CampaignInput.safeParse(inputOf(row));
      if (!check.success) return { ok: false, status: 400, error: "The stored campaign is not valid any more. Fix the draft first.", issues: check.error.flatten() };
      if (check.data.endsAt && Date.parse(check.data.endsAt) <= now.getTime()) return { ok: false, status: 409, error: "This campaign's end date has passed." };
    }
  }

  const patch = { status: TARGET[action], updated_by: actorId, updated_at: stamp(now), ...(action === "activate" ? { activated_at: now.toISOString() } : {}) };
  if (!(await audit(actorId, key, `campaign.${action}`, { status: row.status, updated_at: row.updated_at }, patch))) return { ok: false, status: 503, error: "The change could not be audited, so it was not made." };
  const { data } = await db.from("notification_campaigns").update(patch).eq("key", key).eq("status", row.status).eq("updated_at", opts.expectedUpdatedAt).select(COLUMNS);
  const moved = ((data ?? []) as CampaignRow[])[0];
  if (!moved) return { ok: false, status: 409, error: "Someone changed this campaign since you opened it. Reload and try again." };
  return { ok: true, value: toView(moved, def, now) };
}

/**
 * 🔴 STOP EVERY CAMPAIGN NOW (owner, 2026-12-02: "there are push and email campaigns that have been running on schedule since, and
 * I want to stop them — I thought they were instant and one time. Make a way admin can stop an email and push campaign").
 *
 * Every ACTIVE campaign — built-in and admin-made, the chat reminder included — is paused in one go, audited one by one. Both
 * senders (runner.ts and chat-reminders.ts) read only active rows, so nothing more goes out from the next hourly run on: no new
 * sends, no retries. Each can be resumed on its own later. Compare-and-set on the status, so a campaign another admin changed in
 * the meantime is left as they left it.
 */
export async function stopAllCampaigns(actorId: string, db: Db = createAdminClient(), now = new Date()): Promise<StoreResult<{ stopped: string[] }>> {
  const { data, error } = await db.from("notification_campaigns").select("key, status, updated_at").eq("status", "active");
  if (error) return { ok: false, status: 503, error: "The campaigns could not be read." };
  const stopped: string[] = [];
  for (const row of (data ?? []) as { key: string; status: string; updated_at: string }[]) {
    const patch = { status: TARGET.pause, updated_by: actorId, updated_at: stamp(now) };
    if (!(await audit(actorId, row.key, "campaign.stop_all", { status: row.status, updated_at: row.updated_at }, patch))) continue;
    const { data: moved } = await db.from("notification_campaigns").update(patch).eq("key", row.key).eq("status", "active").select("key");
    if ((moved ?? []).length) stopped.push(row.key);
  }
  return { ok: true, value: { stopped } };
}

/** The engine definition for a stored or built-in campaign — for the estimate and the preview. */
export async function defFor(db: Db, key: string): Promise<{ def: CampaignDef | null; row: CampaignRow | null; error: boolean }> {
  const builtin = campaignByKey(key) ?? null;
  const { row, error } = await readRow(db, key);
  if (builtin) return { def: builtin, row, error };
  if (!row) return { def: null, row: null, error };
  return { def: toCampaignDef(row), row, error };
}
