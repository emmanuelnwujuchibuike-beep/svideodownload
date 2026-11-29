import "server-only";

import { hashToken, optionalEmailAllowedMany, unsubscribeTokenFor } from "@/lib/email/consent";
import { chunk, dedupeByEmail, fromLine, type InstantEmailInput } from "@/lib/email/admin-send-input";
import { hasResend, renderProductEmail, sendRenderedBatch, type RenderedEmail } from "@/lib/email/resend";
import { SITE_URL } from "@/lib/site";
import { createAdminClient } from "@/lib/supabase/admin";
import { paginatedSelect } from "@/lib/supabase/paginate";

/**
 * The admin's INSTANT email (owner, 2026-11-28) — sent now, not scheduled, to everyone, to picked members, or to one
 * member or address. See lib/email/admin-send-input.ts for what may be sent.
 *
 * ── Who gets it ─────────────────────────────────────────────────────────────
 *   all / members  every member with an email on file, ONCE per address — EXCEPT members who turned optional email
 *                  off (the global switch, or an unsubscribe link). Those are counted and reported, never emailed:
 *                  a broadcast must honour an unsubscribe. Each email carries its own one-click unsubscribe.
 *   one            exactly the member or address the admin chose — a direct message, like the support desk's
 *                  "New email", so no opt-out filter and no unsubscribe link.
 *
 * ── How it is sent ──────────────────────────────────────────────────────────
 * Resend's batch endpoint, 100 emails a call, one call at a time with a short pause (Resend's default limit is a few
 * calls a second). Every batch carries the key `<sendId>:<n>`, stable for the composed email, so a retried or
 * double-tapped send is not delivered twice. The work stops starting new batches before the function's time runs out
 * and the answer says how many were NOT sent — "sent" only ever counts what Resend accepted.
 */

type Db = ReturnType<typeof createAdminClient>;
interface Recipient {
  id: string | null;
  email: string;
  name: string | null;
}

export interface InstantEmailResult {
  ok: boolean;
  error?: string;
  /** Addresses Resend accepted. */
  sent: number;
  /** Addresses in batches Resend refused. */
  failed: number;
  /** Members skipped because they turned optional email off. */
  optedOut: number;
  /** Members with no email address on file (all / members only). */
  noEmail: number;
  /** Not attempted because the time ran out — send again with the same email to finish (batches already sent are skipped). */
  notStarted: number;
  /** The recipient of a single send, for the confirmation. */
  to?: string;
  from: string;
}

const BATCH = 100;
const PAUSE_MS = 600;
/** Stop starting batches here; the route's maxDuration is 300 s. */
const BUDGET_MS = 250_000;
/** "All members", bounded so a runaway read cannot hold the function. */
const ALL_CAP = 100_000;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type ProfileRow = { id: string; email: string | null; display_name: string | null; handle: string | null };
const nameOf = (p: ProfileRow) => p.display_name || (p.handle ? p.handle : null);

async function resolveRecipients(db: Db, a: InstantEmailInput["audience"]): Promise<{ list: Recipient[]; noEmail: number; error?: string }> {
  if (a.mode === "one") {
    if (a.userId) {
      const { data } = await db.from("profiles").select("id, email, display_name, handle").eq("id", a.userId).maybeSingle();
      const p = data as ProfileRow | null;
      if (!p) return { list: [], noEmail: 0, error: "That member doesn't exist." };
      if (!p.email) return { list: [], noEmail: 1, error: "This member has no email address on file." };
      return { list: [{ id: p.id, email: p.email, name: nameOf(p) }], noEmail: 0 };
    }
    const typed = (a.email ?? "").toLowerCase();
    const { data } = await db.from("profiles").select("id, email, display_name, handle").ilike("email", typed.replace(/[%_\\]/g, "\\$&")).limit(1);
    const p = ((data ?? []) as ProfileRow[])[0];
    return { list: [{ id: p?.id ?? null, email: typed, name: p ? nameOf(p) : null }], noEmail: 0 };
  }

  let rows: ProfileRow[] = [];
  if (a.mode === "all") {
    const r = await paginatedSelect<ProfileRow>((from, to) => db.from("profiles").select("id, email, display_name, handle").order("id").range(from, to), ALL_CAP);
    if (r.error) return { list: [], noEmail: 0, error: "The member list couldn't be read, so nothing was sent." };
    rows = r.rows;
  } else {
    for (const ids of chunk(a.userIds, 200)) {
      const { data, error } = await db.from("profiles").select("id, email, display_name, handle").in("id", ids);
      if (error) return { list: [], noEmail: 0, error: "The members couldn't be read, so nothing was sent." };
      rows.push(...((data ?? []) as ProfileRow[]));
    }
  }
  const withEmail = rows.filter((p): p is ProfileRow & { email: string } => !!p.email);
  return { list: dedupeByEmail(withEmail).map((p) => ({ id: p.id, email: p.email, name: nameOf(p) })), noEmail: rows.length - withEmail.length };
}

/** Members who did NOT turn optional email off. A failed read sends nothing to that slice — never on a guess. */
async function filterOptedOut(db: Db, list: Recipient[]): Promise<{ keep: Recipient[]; optedOut: number; error?: string }> {
  const keep: Recipient[] = [];
  let optedOut = 0;
  for (const part of chunk(list, 200)) {
    const ids = part.map((r) => r.id).filter((x): x is string => !!x);
    const allowed = await optionalEmailAllowedMany(ids, db);
    if (!allowed) return { keep: [], optedOut: 0, error: "Email preferences couldn't be read, so nothing was sent." };
    for (const r of part) {
      if (r.id && !allowed.has(r.id)) optedOut++;
      else keep.push(r);
    }
  }
  return { keep, optedOut };
}

/** One upsert per batch for the members' unsubscribe tokens; null links when it fails (the email still honours the switch). */
async function unsubscribeLinks(db: Db, part: Recipient[]): Promise<Map<string, string>> {
  const rows: { token_hash: string; user_id: string; token: string }[] = [];
  for (const r of part) {
    if (!r.id) continue;
    const token = unsubscribeTokenFor(r.id);
    if (token) rows.push({ token_hash: hashToken(token), user_id: r.id, token });
  }
  const out = new Map<string, string>();
  if (!rows.length) return out;
  const { error } = await db.from("email_unsubscribe_tokens").upsert(rows.map(({ token_hash, user_id }) => ({ token_hash, user_id })), { onConflict: "user_id" });
  if (error) return out;
  for (const r of rows) out.set(r.user_id, `${SITE_URL}/api/email/unsubscribe?t=${r.token}`);
  return out;
}

function render(input: InstantEmailInput, from: string, r: Recipient, unsubscribeUrl: string | undefined): RenderedEmail {
  const first = r.name?.replace(/^@/, "").split(/\s+/)[0];
  const href = input.cta ? (input.cta.href.startsWith("/") ? `${SITE_URL}${input.cta.href}` : input.cta.href) : undefined;
  return renderProductEmail(r.email, {
    from,
    subject: input.subject,
    heading: esc(input.heading || input.subject),
    intro: esc(first ? `Hi ${first},` : "Hi there,"),
    body: esc(input.body),
    ...(input.cta && href ? { ctaLabel: esc(input.cta.label), ctaHref: href } : {}),
    unsubscribeUrl,
  });
}

export async function sendInstantEmail(input: InstantEmailInput, startedAt = Date.now()): Promise<InstantEmailResult> {
  const from = fromLine(input.from.local, input.from.name);
  const base = { sent: 0, failed: 0, optedOut: 0, noEmail: 0, notStarted: 0, from: from ?? "" };
  if (!from) return { ...base, ok: false, error: "That sender address isn't allowed." };
  if (!hasResend) return { ...base, ok: false, error: "Email isn't configured here (no Resend key)." };
  const db = createAdminClient();

  const resolved = await resolveRecipients(db, input.audience);
  if (resolved.error) return { ...base, noEmail: resolved.noEmail, ok: false, error: resolved.error };
  const bulk = input.audience.mode !== "one";
  let list = resolved.list;
  let optedOut = 0;
  if (bulk) {
    const f = await filterOptedOut(db, list);
    if (f.error) return { ...base, noEmail: resolved.noEmail, ok: false, error: f.error };
    list = f.keep;
    optedOut = f.optedOut;
  }
  const result: InstantEmailResult = { ...base, ok: true, optedOut, noEmail: resolved.noEmail, ...(bulk ? {} : { to: list[0]?.email }) };
  if (!list.length) return { ...result, ok: false, error: bulk ? "Nobody to send to — no member with an email who hasn't turned email off." : "Nobody to send to." };

  const batches = chunk(list, BATCH);
  for (let i = 0; i < batches.length; i++) {
    const part = batches[i]!;
    if (Date.now() - startedAt > BUDGET_MS) {
      result.notStarted += batches.slice(i).reduce((n, b) => n + b.length, 0);
      break;
    }
    const links = bulk ? await unsubscribeLinks(db, part) : new Map<string, string>();
    const emails = part.map((r) => render(input, from, r, r.id ? links.get(r.id) : undefined));
    let res = await sendRenderedBatch(emails, `admin-instant:${input.sendId}:${i}`);
    // rate-limited or a passing server error: the same key again is safe — Resend will not send a batch twice
    for (let attempt = 0; !res.ok && (res.status === 429 || res.status >= 500 || res.status === 0) && attempt < 3; attempt++) {
      await sleep(1500 * (attempt + 1));
      res = await sendRenderedBatch(emails, `admin-instant:${input.sendId}:${i}`);
    }
    if (res.ok) result.sent += part.length;
    else result.failed += part.length;
    if (i < batches.length - 1) await sleep(PAUSE_MS);
  }
  if (!result.sent) result.ok = false;
  if (!result.ok && !result.error) result.error = "Resend refused the email. Check the sender address and try again.";
  return result;
}
