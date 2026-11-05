import "server-only";

import { emailMember, type MemberEmailOutcome } from "@/lib/email/member-email";
import { clickPath } from "@/lib/notifications/campaigns/click";
import { parseEngagementPrefs } from "@/lib/notifications/campaigns/prefs";
import { campaignByKey, type CampaignChannel, type CampaignDef } from "@/lib/notifications/campaigns/registry";
import { batchStart, chatReminderDecision, chatReminderWindow, type ChannelSkip, type ChatReminderFacts, planChannels } from "@/lib/notifications/campaigns/segments";
import { sendSmartPush, type SmartPushOutcome } from "@/lib/notifications/smart-delivery";
import { isMessageRequest } from "@/lib/social/message-request";
import { bothBlocked } from "@/lib/social/messages";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE 48-HOUR UNREAD CHAT REMINDER (Smart Notification Engine, Phase 2)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner brief 2026-11-03, E: "one reminder after 48 hours if still unread · cancel when read or answered ·
 * prevent duplicate reminders". A SOCIAL notification, not marketing: it needs no marketing answer and no age
 * check — only the member's own chat-reminder channel choice and the ordinary push / optional-email rules.
 *
 * ── Off until an admin turns it on ──────────────────────────────────────────
 * Every run first reads ONE row: notification_campaigns where key = 'chat_reminder_48h'. No row, a status other
 * than 'active', a database from before 0322 or any read error → the run returns { active: false } having read
 * nothing else and written nothing. 0322 seeds no row and a new row starts as 'draft'.
 *
 * ── Clocked by the existing hourly run ──────────────────────────────────────
 * app/api/cron/streak-reminders/route.ts calls this after the streak and held-summary steps, isolated — a
 * failure or a slow run here never changes their result. No new schedule, queue, service or package.
 *
 * ── What one unread BATCH is, and its anchor ────────────────────────────────
 *   direct / secret  the other person's unread messages (read_at null, not deleted) sent after the recipient's
 *                    own last message in the chat
 *   group            the unread messages that @MENTION the recipient (their message_mention rows) sent after the
 *                    recipient last read the group (last_read_at) or last wrote in it — a group message without a
 *                    mention never reminds anyone (owner, 2026-11-03)
 * The anchor is the batch's OLDEST unread message time. Newer messages join the same batch without moving it,
 * so the whole 24-hour window [48 h, 72 h) has ONE anchor, and the ledger's unique key (0322:
 * campaign_key, user_id, channel, ref = conversation id, anchor) makes a second send of the same batch on the
 * same channel impossible — a repeated, overlapping or skipped hourly run cannot send twice.
 *
 * ── Rechecked at delivery ───────────────────────────────────────────────────
 * Conditions are read per candidate right before the claim, and read AGAIN after the claim, immediately before
 * sending: read, answered, muted, archived (owner decision D5), hidden, left, blocked or restricted either way,
 * message request, message deleted — any of these and the claimed rows are closed as skipped, nothing is sent.
 *
 * ── Channels (owner 2026-11-03: both when both are on) ──────────────────────
 * Push and email are planned, claimed, sent and recorded separately (segments.ts planChannels), so a push
 * subscription never suppresses an enabled email and one channel's failure never marks the other delivered.
 *   push   sendSmartPush, medium priority, `social` — Do Not Disturb, focus modes, quiet hours, delivery rules,
 *          lock-screen privacy and the member's switches all apply. 'sent' only when a device's push service
 *          ACCEPTED it; held / in-app-only / no device are 'skipped' with the reason; a refusal is 'failed'.
 *   email  emailMember(kind 'chat_reminder') — OPTIONAL email: the global switch, a usable address and the
 *          one-click unsubscribe apply, read at send time. 'sent' means Resend accepted it.
 * A 'failed' row is retried by a later hourly run, at most MAX_ATTEMPTS times, while its batch is still in the
 * window — and a retried push writes no second Notification Center row. Nothing here ever contains the message
 * text: the sender's name and where to tap.
 */

type Db = ReturnType<typeof createAdminClient>;

export const CHAT_REMINDER_KEY = "chat_reminder_48h";
const LEDGER = "notification_campaign_sends";
const CONFLICT = "campaign_key,user_id,channel,ref,anchor";
/** How far back an unread batch may have started and still be seen (anything older is past its window anyway). */
const LOOKBACK_DAYS = 14;
/** Conversations looked at per run — bounded; a run that hits it says so (`truncated`). */
const MAX_CONVERSATIONS = 300;
export const MAX_ATTEMPTS = 3;
const HOUR = 3_600_000;

export interface ChatReminderRun {
  active: boolean;
  candidates: number;
  due: number;
  sent: Record<CampaignChannel, number>;
  failed: Record<CampaignChannel, number>;
  /** why candidates or channels were not sent, by reason */
  skipped: Record<string, number>;
  truncated: boolean;
  /** Phase 3: stuck 'sending' rows settled this run (see recoverStaleClaims) */
  recovered?: { reconciled: number; reopened: number; retained: number };
  ms: number;
}

interface Candidate {
  conversationId: string;
  type: string;
  recipientId: string;
}

/* ── the switch ──────────────────────────────────────────────────────────── */

/** The admin's row for this campaign, if it is ACTIVE: the channels it may use. Anything else → null (do nothing). */
export async function activeChannels(db: Db, def: CampaignDef): Promise<CampaignChannel[] | null> {
  const { data, error } = await db.from("notification_campaigns").select("status, channels").eq("key", def.key).maybeSingle();
  const row = data as { status?: unknown; channels?: unknown } | null;
  if (error || !row || row.status !== "active") return null;
  const chosen = Array.isArray(row.channels) ? def.channels.filter((c) => (row.channels as unknown[]).includes(c)) : [...def.channels];
  return chosen.length ? chosen : null;
}

/* ── candidates: who MIGHT be owed a reminder (bounded, indexed reads) ───── */

async function findCandidates(db: Db, now: Date): Promise<{ list: Candidate[]; truncated: boolean }> {
  const def = campaignByKey(CHAT_REMINDER_KEY)!;
  const t = def.trigger as { afterHours: number; windowHours: number };
  const { from, until } = chatReminderWindow(t, now);
  const lookback = new Date(now.getTime() - LOOKBACK_DAYS * 24 * HOUR).toISOString();
  const list: Candidate[] = [];
  let truncated = false;

  // direct and secret: chats active since the window opened (0322 conversations_last_message_direct_idx) …
  const { data: direct } = await db
    .from("conversations")
    .select("id, type, user_low, user_high")
    .in("type", ["direct", "secret"])
    .gte("last_message_at", from)
    .order("last_message_at", { ascending: false })
    .limit(MAX_CONVERSATIONS);
  const convs = (direct ?? []) as { id: string; type: string; user_low: string; user_high: string }[];
  if (convs.length >= MAX_CONVERSATIONS) truncated = true;
  if (convs.length) {
    // … that hold an unread message at least 48 hours old (messages_conv_idx)
    const { data: unread } = await db
      .from("messages")
      .select("conversation_id, sender_id")
      .in("conversation_id", convs.map((c) => c.id))
      .is("read_at", null)
      .is("deleted_at", null)
      .gte("created_at", lookback)
      .lte("created_at", until)
      .limit(5000);
    const seen = new Set<string>();
    for (const m of (unread ?? []) as { conversation_id: string; sender_id: string }[]) {
      const c = convs.find((x) => x.id === m.conversation_id);
      if (!c) continue;
      const recipientId = m.sender_id === c.user_low ? c.user_high : m.sender_id === c.user_high ? c.user_low : null;
      if (!recipientId || seen.has(`${c.id}:${recipientId}`)) continue;
      seen.add(`${c.id}:${recipientId}`);
      list.push({ conversationId: c.id, type: c.type, recipientId });
    }
  }

  // groups: only members an unread-candidate message MENTIONED (their message_mention rows, notifications_conversation_idx)
  const { data: groups } = await db
    .from("conversations")
    .select("id")
    .eq("type", "group")
    .gte("last_message_at", from)
    .order("last_message_at", { ascending: false })
    .limit(MAX_CONVERSATIONS);
  const groupIds = ((groups ?? []) as { id: string }[]).map((g) => g.id);
  if (groupIds.length >= MAX_CONVERSATIONS) truncated = true;
  if (groupIds.length) {
    const { data: mentions } = await db
      .from("notifications")
      .select("user_id, conversation_id")
      .in("conversation_id", groupIds)
      .eq("type", "message_mention")
      .gte("created_at", lookback)
      .lte("created_at", until)
      .limit(5000);
    const seen = new Set<string>();
    for (const m of (mentions ?? []) as { user_id: string; conversation_id: string }[]) {
      if (seen.has(`${m.conversation_id}:${m.user_id}`)) continue;
      seen.add(`${m.conversation_id}:${m.user_id}`);
      list.push({ conversationId: m.conversation_id, type: "group", recipientId: m.user_id });
    }
  }
  return { list, truncated };
}

/* ── the facts, read fresh for ONE candidate ─────────────────────────────── */

export interface CandidateFacts {
  facts: ChatReminderFacts;
  /** who sent the batch's first message (the name in the reminder) */
  senderId: string | null;
  groupTitle: string | null;
}

/** Read everything the decision needs for one recipient in one chat — called before the claim AND right before sending. */
export async function readFacts(db: Db, c: Candidate, now: Date): Promise<CandidateFacts> {
  const lookback = new Date(now.getTime() - LOOKBACK_DAYS * 24 * HOUR).toISOString();
  const gone: CandidateFacts = {
    facts: { conversationId: c.conversationId, conversationType: c.type, recipientId: c.recipientId, unreadSince: null, messageExists: false, recipientReplied: false, mentionedInUnread: false, muted: false, archived: false, hidden: false, blocked: false, messageRequest: false, left: true },
    senderId: null,
    groupTitle: null,
  };
  const [{ data: conv }, { data: member }, { data: lastWrote }] = await Promise.all([
    db.from("conversations").select("id, type, title, user_low, user_high, last_message_at").eq("id", c.conversationId).maybeSingle(),
    db.from("conversation_members").select("muted, archived, hidden_at, left_at, last_read_at").eq("conversation_id", c.conversationId).eq("user_id", c.recipientId).maybeSingle(),
    db.from("messages").select("created_at").eq("conversation_id", c.conversationId).eq("sender_id", c.recipientId).order("created_at", { ascending: false }).limit(1),
  ]);
  const cv = conv as { type: string; title: string | null; user_low: string | null; user_high: string | null; last_message_at: string } | null;
  const mb = member as { muted: boolean | null; archived: boolean | null; hidden_at: string | null; left_at: string | null; last_read_at: string | null } | null;
  if (!cv) return gone; // the chat itself was deleted
  const wroteAt = ((lastWrote ?? []) as { created_at: string }[])[0]?.created_at ?? null;
  const group = cv.type === "group";

  // the unread messages that make up a batch: the other person's (direct) or the ones that mention them (group)
  let unread: { id: string; sender_id: string; created_at: string }[] = [];
  let mentionRowsAfterRead = 0;
  if (group) {
    const { data: mentionRows } = await db
      .from("notifications")
      .select("message_id")
      .eq("user_id", c.recipientId)
      .eq("conversation_id", c.conversationId)
      .eq("type", "message_mention")
      .gte("created_at", lookback);
    const ids = ((mentionRows ?? []) as { message_id: string | null }[]).map((r) => r.message_id).filter((x): x is string => !!x);
    if (ids.length) {
      const { data: msgs } = await db.from("messages").select("id, sender_id, created_at, deleted_at").in("id", ids);
      const readCursor = mb?.last_read_at ? Date.parse(mb.last_read_at) : Number.NEGATIVE_INFINITY;
      const afterRead = ((msgs ?? []) as { id: string; sender_id: string; created_at: string; deleted_at: string | null }[]).filter((m) => Date.parse(m.created_at) > readCursor);
      mentionRowsAfterRead = afterRead.length;
      unread = afterRead.filter((m) => !m.deleted_at);
    }
  } else {
    const other = cv.user_low === c.recipientId ? cv.user_high : cv.user_high === c.recipientId ? cv.user_low : null;
    if (other) {
      const { data: msgs } = await db
        .from("messages")
        .select("id, sender_id, created_at")
        .eq("conversation_id", c.conversationId)
        .eq("sender_id", other)
        .is("read_at", null)
        .is("deleted_at", null)
        .gte("created_at", lookback)
        .order("created_at", { ascending: true })
        .limit(200);
      unread = (msgs ?? []) as { id: string; sender_id: string; created_at: string }[];
    }
  }

  // the batch starts after their own last message; unread messages from before it were answered
  const anyUnread = batchStart(unread.map((m) => m.created_at), null);
  const since = batchStart(unread.map((m) => m.created_at), wroteAt);
  const first = since ? unread.find((m) => new Date(m.created_at).toISOString() === since) ?? null : null;
  const senderId = first?.sender_id ?? null;

  const [blocked, request] = await Promise.all([
    senderId ? bothBlocked(db, c.recipientId, senderId) : Promise.resolve(false),
    senderId && !group ? isMessageRequest(db, { recipientId: c.recipientId, senderId, conversationId: c.conversationId, conversationType: cv.type }) : Promise.resolve(false),
  ]);

  return {
    facts: {
      conversationId: c.conversationId,
      conversationType: cv.type,
      recipientId: c.recipientId,
      unreadSince: since ?? anyUnread,
      // a group mention whose message was deleted leaves a row with nothing behind it
      messageExists: group ? unread.length > 0 || mentionRowsAfterRead === 0 : true,
      recipientReplied: !since && !!anyUnread,
      mentionedInUnread: group && !!since,
      muted: mb?.muted === true,
      archived: mb?.archived === true,
      // the inbox rule (0068): a hide lasts until new activity lands
      hidden: !!mb?.hidden_at && Date.parse(mb.hidden_at) >= Date.parse(cv.last_message_at),
      blocked,
      messageRequest: request,
      left: !mb || !!mb.left_at,
    },
    senderId,
    groupTitle: group ? (cv.title ?? null) : null,
  };
}

/* ── wording: never the message itself ───────────────────────────────────── */

export function reminderCopy(def: CampaignDef, c: { conversationId: string; type: string; senderName: string; groupTitle: string | null }) {
  const group = c.type === "group";
  const path = c.type === "secret" ? `/messages/secret/${c.conversationId}` : `/messages/${c.conversationId}`;
  const where = c.groupTitle?.trim() || "a group chat";
  return {
    push: {
      title: c.senderName,
      body: group ? `Mentioned you in ${where}. You have not read it yet.` : "Sent you a message you have not read yet.",
      genericBody: def.copy.push.body,
      url: path,
    },
    email: {
      subject: group ? `${c.senderName} mentioned you on Frenz` : `${c.senderName} is waiting for your reply`,
      heading: group ? `${c.senderName} mentioned you` : `${c.senderName} sent you a message`,
      intro: group ? `You were mentioned in ${where} two days ago and have not read it yet.` : def.copy.email.intro,
      ctaLabel: def.copy.email.ctaLabel,
      ctaPath: path,
    },
  };
}

/* ── the ledger ───────────────────────────────────────────────────────────── */

export type LedgerKey = { campaign_key: string; user_id: string; channel: CampaignChannel; ref: string; anchor: string };
type Key = LedgerKey;

/** Claim one channel's send. Exactly one caller ever wins a fresh row; a FAILED row may be re-claimed (compare-and-set) until MAX_ATTEMPTS. */
export async function claim(db: Db, key: Key, now: Date): Promise<{ id: string; retry: boolean } | null> {
  const at = now.toISOString();
  const ins = await db.from(LEDGER).upsert({ ...key, status: "sending", attempts: 1, claimed_at: at, updated_at: at }, { onConflict: CONFLICT, ignoreDuplicates: true }).select("id");
  if (ins.error) return null;
  const fresh = ((ins.data ?? []) as { id: string }[])[0]?.id;
  if (fresh) return { id: fresh, retry: false };
  const { data: existing } = await db.from(LEDGER).select("id, status, attempts").eq("campaign_key", key.campaign_key).eq("user_id", key.user_id).eq("channel", key.channel).eq("ref", key.ref).eq("anchor", key.anchor).maybeSingle();
  const row = existing as { id: string; status: string; attempts: number } | null;
  if (!row || row.status !== "failed" || row.attempts >= MAX_ATTEMPTS) return null;
  const { data: re } = await db
    .from(LEDGER)
    .update({ status: "sending", attempts: row.attempts + 1, claimed_at: at, updated_at: at })
    .eq("id", row.id)
    .eq("status", "failed")
    .eq("attempts", row.attempts)
    .select("id");
  return ((re ?? []) as { id: string }[]).length ? { id: row.id, retry: true } : null;
}

/** A channel the planner left out for this batch — recorded once (the same key), so the admin can see why. */
export async function recordSkip(db: Db, key: Key, reason: string, now: Date): Promise<void> {
  const at = now.toISOString();
  await db.from(LEDGER).upsert({ ...key, status: "skipped", reason, attempts: 0, updated_at: at }, { onConflict: CONFLICT, ignoreDuplicates: true });
}

export async function finish(db: Db, id: string, status: "sent" | "skipped" | "failed", reason: string | null, now: Date): Promise<void> {
  const at = now.toISOString();
  await db.from(LEDGER).update({ status, reason, updated_at: at, ...(status === "sent" ? { sent_at: at } : {}) }).eq("id", id).eq("status", "sending");
}

/** What a push attempt means for its ledger row. Only a push a device's service ACCEPTED is 'sent'. */
export function pushOutcome(o: SmartPushOutcome | null): { status: "sent" | "skipped" | "failed"; reason: string | null } {
  if (!o) return { status: "failed", reason: "push_error" };
  if (o.decision === "push") {
    if (o.accepted > 0) return { status: "sent", reason: null };
    if (o.devices === 0) return { status: "skipped", reason: "no_device" };
    return { status: "failed", reason: "push_rejected" };
  }
  return { status: "skipped", reason: o.decision === "held" ? "held" : "in_app_only" };
}

export function emailOutcome(o: MemberEmailOutcome): { status: "sent" | "skipped" | "failed"; reason: string | null } {
  if (o === "sent") return { status: "sent", reason: null };
  if (o === "skipped") return { status: "skipped", reason: "email_skipped" };
  return { status: "failed", reason: "email_failed" };
}

/* ── stuck claims (Phase 3) ───────────────────────────────────────────────── */

/**
 * A row left in 'sending' longer than this was claimed by a run that is certainly dead: a run stops starting work
 * after 20 s, the hourly route stops waiting at 35 s, and the platform kills the function at 60 s (vercel.json).
 */
export const STALE_CLAIM_MS = 15 * 60_000;

export type StaleVerdict = "sent" | "not_delivered" | "unknown";

/**
 * What became of a send whose run died between the claim and the record — decided from EVIDENCE only.
 *   push   every attempt lands in push_delivery_log under the push's tag (lib/push/web-push.ts). A 'sent' or
 *          'retried' row after the claim = a device accepted it. Rows, but all 'failed' / 'pruned' = it was tried
 *          and refused. No row at all is NOT proof of anything: the log is written after the fan-out, so a run that
 *          died mid-send leaves none — and the push may well have arrived.
 *   email  there is no per-send email log and the send is not idempotent at Resend's side as this app calls it,
 *          so a dead run's email is always unknown.
 */
export function staleVerdict(channel: CampaignChannel, logStatuses: readonly string[]): StaleVerdict {
  if (channel === "email") return "unknown";
  if (logStatuses.some((s) => s === "sent" || s === "retried")) return "sent";
  return logStatuses.length ? "not_delivered" : "unknown";
}

/**
 * Settle rows stuck in 'sending' — never by blindly resending:
 *   sent           → 'sent' (reason 'reconciled'): nothing is sent again
 *   not_delivered  → 'failed' (reason 'stale_not_delivered'): the ordinary retry may take it, while attempts remain
 *                    and the batch is still due — and a retry writes no second Notification Center row
 *   unknown        → 'failed' (reason 'stale_unverified') with attempts at the ceiling: KEPT for inspection and
 *                    never resent automatically, because a resend could be a duplicate
 * Each row moves by compare-and-set on its own claim time, so two runs recovering together settle it once, and a
 * row that a live run finishes in the meantime is left alone. Each channel is its own row and is settled alone.
 */
export async function recoverStaleClaims(
  db: Db,
  campaignKey: string,
  now: Date,
  limit = 50,
  // Phase 4: the push tag a send used, so its delivery-log evidence can be found (the chat reminder's is the default)
  tagFor: (row: { ref: string }) => string = (row) => `chat-reminder:${row.ref}`,
): Promise<{ reconciled: number; reopened: number; retained: number }> {
  const out = { reconciled: 0, reopened: 0, retained: 0 };
  const cutoff = new Date(now.getTime() - STALE_CLAIM_MS).toISOString();
  const { data, error } = await db.from(LEDGER).select("id, user_id, channel, ref, claimed_at, attempts").eq("campaign_key", campaignKey).eq("status", "sending").lt("claimed_at", cutoff).limit(limit);
  if (error) return out;
  for (const row of (data ?? []) as { id: string; user_id: string; channel: CampaignChannel; ref: string; claimed_at: string; attempts: number }[]) {
    let statuses: string[] = [];
    let evidenceAt: string | null = null;
    if (row.channel === "push") {
      const until = new Date(Date.parse(row.claimed_at) + STALE_CLAIM_MS).toISOString();
      const { data: logs } = await db.from("push_delivery_log").select("status, created_at").eq("user_id", row.user_id).eq("tag", tagFor(row)).gte("created_at", row.claimed_at).lt("created_at", until);
      const l = (logs ?? []) as { status: string; created_at: string }[];
      statuses = l.map((x) => x.status);
      evidenceAt = l.find((x) => x.status === "sent" || x.status === "retried")?.created_at ?? null;
    }
    const verdict = staleVerdict(row.channel, statuses);
    const at = now.toISOString();
    const patch =
      verdict === "sent"
        ? { status: "sent", reason: "reconciled", sent_at: evidenceAt ?? at, updated_at: at }
        : verdict === "not_delivered"
          ? { status: "failed", reason: "stale_not_delivered", updated_at: at }
          : { status: "failed", reason: "stale_unverified", attempts: MAX_ATTEMPTS, updated_at: at };
    const { data: moved } = await db.from(LEDGER).update(patch).eq("id", row.id).eq("status", "sending").eq("claimed_at", row.claimed_at).select("id");
    if (!((moved ?? []) as unknown[]).length) continue; // another run settled it, or a live run finished it
    if (verdict === "sent") out.reconciled++;
    else if (verdict === "not_delivered") out.reopened++;
    else out.retained++;
  }
  return out;
}

/* ── the run ──────────────────────────────────────────────────────────────── */

export async function runChatReminders(opts: { now?: Date; budgetMs?: number; db?: Db } = {}): Promise<ChatReminderRun> {
  const started = Date.now();
  const now = opts.now ?? new Date();
  const budget = opts.budgetMs ?? 20_000;
  const out: ChatReminderRun = { active: false, candidates: 0, due: 0, sent: { push: 0, email: 0 }, failed: { push: 0, email: 0 }, skipped: {}, truncated: false, ms: 0 };
  const skip = (r: string) => (out.skipped[r] = (out.skipped[r] ?? 0) + 1);
  const db = opts.db ?? createAdminClient();
  const def = campaignByKey(CHAT_REMINDER_KEY);
  if (!def || def.trigger.type !== "chat_unread") return { ...out, ms: Date.now() - started };
  const trigger = def.trigger;

  const channels = await activeChannels(db, def);
  if (!channels) return { ...out, ms: Date.now() - started };
  out.active = true;

  // Phase 3: rows a dead run left in 'sending' — settled from evidence before anything new is claimed
  out.recovered = await recoverStaleClaims(db, def.key, now).catch(() => ({ reconciled: 0, reopened: 0, retained: 0 }));

  const { list, truncated } = await findCandidates(db, now);
  out.candidates = list.length;
  out.truncated = truncated;

  for (const c of list) {
    if (Date.now() - started > budget) {
      out.truncated = true;
      break;
    }
    const before = await readFacts(db, c, now);
    const decision = chatReminderDecision(trigger, before.facts, now);
    if (!decision.due || !before.senderId) {
      skip(decision.due ? "no_sender" : decision.reason);
      continue;
    }
    out.due++;

    // the member's channels — each decided on its own (push never suppresses email)
    const [{ data: settings, error: settingsError }, { data: devices }, { data: profile }] = await Promise.all([
      db.from("notification_settings").select("master_enabled, push_enabled, optional_email, engagement_prefs").eq("user_id", c.recipientId).maybeSingle(),
      db.from("push_subscriptions").select("id").eq("user_id", c.recipientId).limit(1),
      db.from("profiles").select("email").eq("id", c.recipientId).maybeSingle(),
    ]);
    if (settingsError) {
      skip("settings_unreadable");
      continue;
    }
    const s = settings as { master_enabled?: boolean; push_enabled?: boolean; optional_email?: boolean; engagement_prefs?: unknown } | null;
    const email = (profile as { email?: string | null } | null)?.email ?? "";
    const plan = planChannels(
      { audience: def.audience, channels },
      {
        categoryChoice: parseEngagementPrefs(s?.engagement_prefs).chat_reminders,
        hasPushDevice: ((devices ?? []) as unknown[]).length > 0,
        pushAllowed: s?.master_enabled !== false && s?.push_enabled !== false,
        hasEmail: email.includes("@"),
        optionalEmail: s?.optional_email !== false,
        marketingEmail: null, // social: never asked
      },
    );

    const claimed: { channel: CampaignChannel; id: string; retry: boolean }[] = [];
    for (const channel of def.channels) {
      const key: Key = { campaign_key: def.key, user_id: c.recipientId, channel, ref: c.conversationId, anchor: decision.anchor };
      const p = plan[channel];
      if (!p.send) {
        await recordSkip(db, key, (p as { reason: ChannelSkip }).reason, now);
        skip(`${channel}_${(p as { reason: ChannelSkip }).reason}`);
        continue;
      }
      const won = await claim(db, key, now);
      if (won) claimed.push({ channel, ...won });
      else skip(`${channel}_already_handled`);
    }
    if (!claimed.length) continue;

    // 🔴 recheck immediately before delivery: read, replied, muted, archived, hidden, left, blocked, deleted
    const after = await readFacts(db, c, now);
    const recheck = chatReminderDecision(trigger, after.facts, now);
    if (!recheck.due || recheck.anchor !== decision.anchor) {
      const reason = recheck.due ? "recheck_new_batch" : `recheck_${recheck.reason}`;
      for (const k of claimed) await finish(db, k.id, "skipped", reason, now);
      skip(reason);
      continue;
    }

    const { data: sender } = await db.from("profiles").select("display_name, handle, avatar_url").eq("id", before.senderId).maybeSingle();
    const sp = sender as { display_name?: string | null; handle?: string | null; avatar_url?: string | null } | null;
    const senderName = sp?.display_name || (sp?.handle ? `@${sp.handle}` : "Someone");
    const copy = reminderCopy(def, { conversationId: c.conversationId, type: after.facts.conversationType, senderName, groupTitle: after.groupTitle });

    await Promise.all(
      claimed.map(async (k) => {
        let result: { status: "sent" | "skipped" | "failed"; reason: string | null };
        if (k.channel === "push") {
          const o = await sendSmartPush(
            c.recipientId,
            { ...copy.push, icon: sp?.avatar_url ?? undefined, tag: `chat-reminder:${c.conversationId}`, conversationId: c.conversationId, actorId: before.senderId ?? undefined },
            def.priority,
            "social",
            // a retried push must not write a second Notification Center row
            k.retry ? "already-recorded" : { type: def.notificationType, actorId: before.senderId, conversationId: c.conversationId },
          ).catch(() => null);
          result = pushOutcome(o);
        } else {
          // Phase 3: the button goes through the signed click link of THIS row (clicked_at); without a key, straight to the chat
          const mail = { ...copy.email, ctaPath: clickPath(k.id) ?? copy.email.ctaPath, person: { name: senderName, handle: sp?.handle ?? null, avatarUrl: sp?.avatar_url ?? null }, settingsPath: "/account/notifications" };
          const o = await emailMember(c.recipientId, mail, "chat_reminder").catch(() => "failed" as const);
          result = emailOutcome(o);
        }
        await finish(db, k.id, result.status, result.reason, now);
        if (result.status === "sent") out.sent[k.channel]++;
        else if (result.status === "failed") out.failed[k.channel]++;
        else skip(`${k.channel}_${result.reason}`);
      }),
    );
  }
  return { ...out, ms: Date.now() - started };
}
