import { createHash } from "node:crypto";
import { after, NextResponse } from "next/server";
import { z } from "zod";

import { hasResend, sendProductEmail } from "@/lib/email/resend";
import {
  changePrivatePin,
  completePrivatePinReset,
  formatBytes,
  lockPrivate,
  memberEmail,
  memberId,
  privatePinStatus,
  privateRows,
  privateStorage,
  privateUnlocked,
  requestPrivatePinReset,
  SEP,
  setPrivatePin,
  setPrivateTimeout,
  TIMEOUT_CHOICES,
  unlockPrivate,
  unpackFormat,
} from "@/lib/private-history/server";
import { clientId, otpLimiter } from "@/lib/rate-limit";
import { deletePrivate, headPrivate, presignPrivateGet, presignPrivatePut } from "@/lib/storage/r2";
import { getUserPlan } from "@/lib/monetization/plan";
import { createAdminClient } from "@/lib/supabase/admin";
import { vaultEnabled, vaultKey } from "@/lib/vault/vault";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * PRIVATE HISTORY (owner 2026-12-15, migration 0354, lib/private-history/server.ts).
 *
 * GET  /api/history/private → { signedIn, pinSet, lockedUntil, unlocked, timeoutMinutes, vault, items }
 *      LOCKED: each item is only { id, match, title, kind, platform, createdAt } — no link, no picture. `match` is a
 *      one-way fingerprint (sha256 of url|formatId|kind, the vault's own) so every device can drop its local copy of an
 *      item made private elsewhere without the server ever sending the link to a locked browser.
 *      UNLOCKED (this browser's session): + url, thumbnail, formatId, quality, size.
 * POST /api/history/private { action, ... } — every private operation, each checked here:
 *      set_pin · unlock · lock · change_pin · reset_request · reset_complete · timeout       (the PIN)
 *      prepare (a vault upload link for a device copy) · move (make items private)          (needs a PIN, not a session)
 *      unprivate · delete · link                                                            (need the unlock session)
 * Every row is read and written with the service role, ALWAYS scoped to the verified member id — never an id from the
 * request alone. A locked browser gets no URL, no picture, no file.
 */

const noStore = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: noStore });

/**
 * A write that sets downloads.private_bytes (0356), retried WITHOUT it while 0356 isn't applied (42703): the storage read
 * then measures the kept files themselves (lib/private-history/server.ts), so the cap still holds.
 */
async function withBytes<R extends { error: { code?: string } | null }>(write: (bytes: boolean) => PromiseLike<R>): Promise<R> {
  const r = await write(true);
  return r.error?.code === "42703" ? write(false) : r;
}

/** Free is full: the same plain answer from prepare and move (a signed-in member, so naming Pro is right). */
function storageFull(used: number, limit: number) {
  return {
    error: `Private holds up to ${formatBytes(limit)} on Free, and you're using ${formatBytes(used)}. Remove something from Private, or go Pro for unlimited Private storage.`,
    reason: "storage_full",
    used,
    limit,
  };
}

export async function GET() {
  const uid = await memberId();
  if (!uid) return json({ signedIn: false });
  const status = await privatePinStatus(uid);
  if (!status) return json({ error: "Private History isn't available right now." }, 503);
  const unlocked = status.set ? await privateUnlocked(uid) : false;
  const [rows, storage] = await Promise.all([status.set ? privateRows(uid) : Promise.resolve([]), privateStorage(uid)]);
  if (!rows) return json({ error: "Private History isn't available right now." }, 503);
  const seen = new Set<string>();
  const items = rows.flatMap((r) => {
    const f = unpackFormat(r.format);
    const match = createHash("sha256").update(`${r.source_url}|${f.formatId}|${f.kind}`).digest("hex").slice(0, 48);
    if (seen.has(match)) return []; // one tile per download, however many rows it had (Return / Delete take them all)
    seen.add(match);
    // LOCKED: the whole Private tab sits behind the PIN (owner 2026-12-15) — only the id and the one-way fingerprint
    // (so each device can drop its own copy of an item made private elsewhere), not even a title
    if (!unlocked) return [{ id: r.id, match }];
    return [{ id: r.id, match, title: r.title ?? "", kind: f.kind, platform: r.platform, createdAt: r.created_at, url: r.source_url, thumbnail: r.thumbnail, formatId: f.formatId, qualityLabel: f.qualityLabel, size: f.size }];
  });
  return json({ signedIn: true, pinSet: status.set, lockedUntil: status.lockedUntil, unlocked, timeoutMinutes: status.timeoutMinutes, vault: vaultEnabled(), storage, items });
}

const pin = z.string().max(12);
const media = { url: z.string().min(1).max(4096), formatId: z.string().min(1).max(256), kind: z.string().min(1).max(16) };
const moveItem = z.object({
  ...media,
  remoteId: z.string().uuid().nullable().optional(),
  platform: z.string().min(1).max(64),
  title: z.string().max(500).nullable().optional(),
  thumbnail: z.string().max(4096).nullable().optional(),
  qualityLabel: z.string().max(120).optional(),
  size: z.number().int().nonnegative().nullable().optional(),
});
const ids = z.array(z.string().uuid()).min(1).max(500);

const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("set_pin"), pin, confirm: pin }),
  z.object({ action: z.literal("unlock"), pin }),
  z.object({ action: z.literal("lock"), everywhere: z.boolean().optional() }),
  z.object({ action: z.literal("change_pin"), current: pin, next: pin, confirm: pin }),
  z.object({ action: z.literal("reset_request") }),
  z.object({ action: z.literal("reset_complete"), code: z.string().max(12), next: pin, confirm: pin }),
  z.object({ action: z.literal("timeout"), minutes: z.number().int() }),
  z.object({ action: z.literal("prepare"), ...media, contentType: z.string().max(120).optional(), size: z.number().int().nonnegative().optional() }),
  z.object({ action: z.literal("move"), items: z.array(moveItem).min(1).max(200) }),
  z.object({ action: z.literal("unprivate"), ids }),
  z.object({ action: z.literal("delete"), ids }),
  z.object({ action: z.literal("link"), id: z.string().uuid() }),
]);

export async function POST(request: Request) {
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Invalid request." }, 400);
  const b = parsed.data;

  // Lock never depends on anything but itself: even a signed-out browser loses its cookie
  if (b.action === "lock") {
    await lockPrivate(await memberId(), !!b.everywhere);
    return json({ ok: true });
  }

  const uid = await memberId();
  if (!uid) return json({ error: "Please sign in." }, 401);

  switch (b.action) {
    case "set_pin": {
      const r = await setPrivatePin(uid, b.pin, b.confirm);
      if (r.ok) {
        // owner 2026-12-16: admins see each new Private PIN in Live activity (Members). After the answer, never fails the set-up.
        after(async () => {
          try {
            const plan = await getUserPlan(uid);
            await createAdminClient().from("events").insert({ type: "private_pin_set", user_id: uid, metadata: { plan } });
          } catch {
            /* the feed row is a nicety; the PIN is already saved */
          }
        });
      }
      return r.ok ? json({ ok: true }) : json({ error: r.error }, r.status);
    }
    case "unlock": {
      const r = await unlockPrivate(uid, b.pin);
      return r.ok ? json({ ok: true, timeoutMinutes: r.timeoutMinutes }) : json({ error: r.error, reason: r.reason, retryAfter: r.retryAfter ?? null }, r.status);
    }
    case "change_pin": {
      const r = await changePrivatePin(uid, b.current, b.next, b.confirm);
      return r.ok ? json({ ok: true }) : json({ error: r.error, reason: r.reason }, r.status);
    }
    case "reset_request": {
      const generic = { ok: true, message: "If your account can reset its Private PIN, a code is on its way to your confirmed email address." };
      const [byUser, byIp] = await Promise.all([otpLimiter.limit(`history-pin-reset:${uid}`), otpLimiter.limit(`history-pin-reset-ip:${clientId(request.headers)}`)]);
      if (!byUser.success || !byIp.success) return json({ error: "Too many requests — wait a moment." }, 429);
      const me = await memberEmail();
      if (!me?.email || !hasResend) return json(generic);
      const to = me.email;
      const ok = await requestPrivatePinReset(uid, (code, minutes) =>
        sendProductEmail(to, {
          subject: "Your Private History PIN reset code",
          heading: "Reset your Private History PIN",
          intro: `Your code is ${code}. It expires in ${minutes} minutes and works once.`,
          body: "If you didn't ask to reset the PIN that protects your Private History, ignore this email and don't share the code with anyone — Frenz will never ask you for it.",
        }),
      );
      return ok ? json(generic) : json({ error: "That isn't available right now. Try again shortly." }, 503);
    }
    case "reset_complete": {
      const r = await completePrivatePinReset(uid, b.code, b.next, b.confirm);
      if (!r.ok) return json({ error: r.error }, r.status);
      await lockPrivate(uid); // the reset already ended every session in the database; this browser's cookie goes too
      return json({ ok: true });
    }
    case "timeout": {
      if (!(TIMEOUT_CHOICES as readonly number[]).includes(b.minutes)) return json({ error: "Invalid request." }, 400);
      return (await setPrivateTimeout(uid, b.minutes)) ? json({ ok: true }) : json({ error: "That couldn't be saved." }, 503);
    }
    case "prepare": {
      // before an item goes private: does the vault already keep it? If not, a 10-minute upload link for the device copy
      if (!vaultEnabled()) return json({ error: "Private storage isn't available right now." }, 503);
      const key = vaultKey(uid, b.url, b.formatId, b.kind);
      const kept = await headPrivate(key);
      if (kept && kept.size > 0) return json({ kept: true });
      // Free is full (or this file would overfill it): refuse BEFORE anything is uploaded
      const st = await privateStorage(uid);
      if (!st) return json({ error: "Private History isn't available right now." }, 503);
      if (st.limit !== null && st.used + (b.size ?? 0) > st.limit) return json(storageFull(st.used, st.limit), 403);
      return json({ kept: false, putUrl: await presignPrivatePut(key, 600) });
    }
    case "move": {
      const status = await privatePinStatus(uid);
      if (!status) return json({ error: "Private History isn't available right now." }, 503);
      if (!status.set) return json({ error: "Create your Private PIN first.", reason: "no_pin" }, 409);
      // what each item keeps in the private vault — counted against the plan cap BEFORE any row changes (Free: 1 GB)
      const sizes = await Promise.all(b.items.map(async (it) => (vaultEnabled() ? (await headPrivate(vaultKey(uid, it.url, it.formatId, it.kind)))?.size ?? 0 : 0)));
      // every private item lives in the member's private server storage (owner 2026-12-15) — never only at its source
      if (!vaultEnabled()) return json({ error: "Private storage isn't available right now." }, 503);
      const unsaved = b.items.findIndex((_, n) => !sizes[n]);
      if (unsaved >= 0) return json({ error: `"${b.items[unsaved]!.title || "That item"}" isn't saved to your Private storage yet. Try again.`, reason: "not_saved" }, 409);
      const st = await privateStorage(uid);
      if (!st) return json({ error: "Private History isn't available right now." }, 503);
      const adding = sizes.reduce((a, n) => a + n, 0);
      if (st.limit !== null && st.used + adding > st.limit) return json(storageFull(st.used, st.limit), 403);
      const db = createAdminClient();
      const now = new Date().toISOString();
      const moved: { url: string; formatId: string; kind: string; id: string; kept: boolean }[] = [];
      for (const [n, it] of b.items.entries()) {
        const bytes = sizes[n] ?? 0;
        // EVERY row of the member's for this download (its synced id + any duplicate by url + format + kind): one left
        // behind would keep the link in normal History
        const found = new Set<string>();
        if (it.remoteId) {
          const { data } = await db.from("downloads").select("id").eq("id", it.remoteId).eq("user_id", uid).maybeSingle();
          const id = (data as { id: string } | null)?.id;
          if (id) found.add(id);
        }
        {
          const { data, error } = await db.from("downloads").select("id, format").eq("user_id", uid).eq("source_url", it.url).limit(200);
          if (error) return json({ error: "Couldn't make that private. Try again." }, 503);
          for (const r of (data ?? []) as { id: string; format: string | null }[]) {
            const f = unpackFormat(r.format);
            if (f.formatId === it.formatId && f.kind === it.kind) found.add(r.id);
          }
        }
        let rowId: string | null = [...found][0] ?? null;
        if (rowId) {
          const { error } = await withBytes((b2) => db.from("downloads").update({ is_private: true, private_since: now, ...(b2 ? { private_bytes: bytes } : {}) }).in("id", [...found]).eq("user_id", uid));
          if (error) return json({ error: "Couldn't make that private. Try again." }, 503);
        } else {
          // never synced (made on this device before sign-in): the private row is created here
          const format = [it.formatId, it.kind, it.qualityLabel ?? "", it.size ?? "", "", ""].join(SEP);
          const { data, error } = await withBytes((b2) =>
            db
              .from("downloads")
              .insert({ user_id: uid, source_url: it.url, platform: it.platform, title: it.title ?? null, thumbnail: it.thumbnail ?? null, format, is_private: true, private_since: now, ...(b2 ? { private_bytes: bytes } : {}) })
              .select("id")
              .single(),
          );
          if (error || !data) return json({ error: "Couldn't make that private. Try again." }, 503);
          rowId = (data as { id: string }).id;
        }
        const kept = bytes > 0;
        moved.push({ url: it.url, formatId: it.formatId, kind: it.kind, id: rowId, kept });
      }
      return json({ ok: true, moved });
    }
    case "unprivate":
    case "delete":
    case "link": {
      if (!(await privateUnlocked(uid))) return json({ error: "Enter your Private PIN.", reason: "locked" }, 401);
      const db = createAdminClient();
      if (b.action === "link") {
        const { data } = await db.from("downloads").select("source_url, format").eq("id", b.id).eq("user_id", uid).eq("is_private", true).maybeSingle();
        const row = data as { source_url: string; format: string | null } | null;
        if (!row) return json({ error: "Not found." }, 404);
        const f = unpackFormat(row.format);
        const key = vaultKey(uid, row.source_url, f.formatId, f.kind);
        const kept = vaultEnabled() ? await headPrivate(key) : null;
        if (!kept || kept.size <= 0) return json({ url: null, source: row.source_url });
        return json({ url: await presignPrivateGet(key, 300), size: kept.size, contentType: kept.contentType, source: row.source_url });
      }
      // the chosen rows, widened to every private row of the same download (url + format + kind)
      const all = await privateRows(uid);
      if (!all) return json({ error: "Private History isn't available right now." }, 503);
      const sig = (r: { source_url: string; format: string | null }) => {
        const f = unpackFormat(r.format);
        return `${r.source_url}|${f.formatId}|${f.kind}`;
      };
      const chosen = new Set(all.filter((r) => b.ids.includes(r.id)).map(sig));
      const rows = all.filter((r) => chosen.has(sig(r)));
      if (b.action === "unprivate") {
        if (!rows.length) return json({ ok: true });
        const { error } = await withBytes((b2) => db.from("downloads").update({ is_private: false, private_since: null, ...(b2 ? { private_bytes: null } : {}) }).in("id", rows.map((r) => r.id)).eq("user_id", uid).eq("is_private", true));
        return error ? json({ error: "Couldn't move that back. Try again." }, 503) : json({ ok: true });
      }
      // delete: the rows and their kept files
      if (vaultEnabled()) {
        for (const r of rows) {
          const f = unpackFormat(r.format);
          await deletePrivate(vaultKey(uid, r.source_url, f.formatId, f.kind)).catch(() => undefined);
        }
      }
      if (rows.length) {
        const { error } = await db.from("downloads").delete().in("id", rows.map((r) => r.id)).eq("user_id", uid).eq("is_private", true);
        if (error) return json({ error: "Couldn't delete that. Try again." }, 503);
      }
      return json({ ok: true, removed: rows.length });
    }
  }
}
