import "server-only";

import { createHash } from "node:crypto";

import {
  abortPrivateMultipart,
  completePrivateMultipart,
  deletePrivate,
  hasPrivateR2,
  listPrivatePrefix,
  putPrivatePart,
  startPrivateMultipart,
} from "@/lib/storage/r2";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  THE MEMBER'S DOWNLOAD VAULT
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-12-14: "member should never have to download again, even snapchat, the media shouldnt expire on the
 * server and device, so nothing should clear it."
 *
 * A Snapchat story is gone from Snapchat after a day, so a history entry whose file was no longer on the phone could
 * not be played or saved again. Now every SIGNED-IN member's download is copied into the private bucket by the worker
 * WHILE it streams to the phone (`teeIntoVault`): the phone sends nothing extra (no second upload, no extra heat or
 * data), and the copy never holds the download up — any storage failure just leaves that one file out of the vault.
 *
 * One object per download, keyed by the member and the history identity (url | formatId | kind — the same triple
 * history and the on-device library use), so downloading the same thing again overwrites rather than adds. Nothing
 * expires it: only the member's own Remove / Clear history (DELETE /api/vault) or their account being deleted
 * (purge-deleted-accounts) takes it away. Guests have no vault — there is no account to keep it under.
 *
 * Read back through GET /api/vault: the member's own key only, as a short-lived private link.
 */

export const VAULT_PREFIX = "vault/";

/** A member's folder. Their id is a uuid; anything else is refused rather than written somewhere odd. */
export function vaultFolder(userId: string): string {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new Error("bad user id");
  return `${VAULT_PREFIX}${userId.toLowerCase()}/`;
}

/** The object key of one download in a member's vault. */
export function vaultKey(userId: string, url: string, formatId: string, kind: string): string {
  const id = createHash("sha256").update(`${url}|${formatId}|${kind}`).digest("hex").slice(0, 48);
  return `${vaultFolder(userId)}${id}`;
}

export const vaultEnabled = (): boolean => hasPrivateR2;

/** 8 MiB pieces: above storage's 5 MiB minimum, and at most two in memory per download (one sending, one filling). */
export const VAULT_PART_BYTES = 8 * 1024 * 1024;

export type VaultIo = {
  start: (key: string, contentType: string) => Promise<string>;
  put: (key: string, uploadId: string, n: number, bytes: Uint8Array) => Promise<boolean>;
  complete: (key: string, uploadId: string, parts: number) => Promise<boolean>;
  abort: (key: string, uploadId: string) => Promise<void>;
};

const r2Io: VaultIo = { start: startPrivateMultipart, put: putPrivatePart, complete: completePrivateMultipart, abort: abortPrivateMultipart };

function concat(chunks: Uint8Array[], size: number): Uint8Array {
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/**
 * The phone's stream, with a copy sent to the vault on the side.
 *
 * Pull-driven: each chunk read from the source goes to the phone at once and into the current piece. A full piece is
 * sent while the next one fills; the stream only waits on storage when a SECOND piece is full and the first is still
 * sending — so memory stays at two pieces however big the file is (the worker runs in a small container: 2026-12-13
 * heap OOM). The vault is a passenger: a refused piece, a failed start, or a phone that hangs up ends the copy (the
 * unfinished upload is aborted, storage drops its pieces) and the phone's stream carries on untouched.
 */
export function teeIntoVault(source: ReadableStream<Uint8Array>, key: string, contentType: string, io: VaultIo = r2Io, partBytes = VAULT_PART_BYTES): ReadableStream<Uint8Array> {
  const reader = source.getReader();
  let uploadId: Promise<string | null> | null = io.start(key, contentType).catch(() => null);
  let alive = true; // the copy is still wanted and nothing has failed
  let buf: Uint8Array[] = [];
  let bufSize = 0;
  let parts = 0;
  let sending: Promise<boolean> = Promise.resolve(true);

  const giveUp = async () => {
    if (!alive) return;
    alive = false;
    buf = [];
    bufSize = 0;
    const id = await uploadId;
    if (id) await io.abort(key, id).catch(() => undefined);
  };

  const flush = async () => {
    if (!alive || bufSize === 0) return;
    const bytes = concat(buf, bufSize);
    buf = [];
    bufSize = 0;
    // wait for the piece before this one: never more than one sending
    if (!(await sending)) return giveUp();
    const id = await uploadId;
    if (!id) return giveUp();
    const n = ++parts;
    sending = io.put(key, id, n, bytes).catch(() => false);
  };

  const finish = async () => {
    if (!alive) return;
    await flush();
    if (!alive) return;
    const ok = await sending;
    const id = await uploadId;
    if (!ok || !id || parts === 0) return giveUp();
    const done = await io.complete(key, id, parts).catch(() => false);
    if (!done) return giveUp();
    alive = false; // finished: nothing left to abort
  };

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      let r: ReadableStreamReadResult<Uint8Array>;
      try {
        r = await reader.read();
      } catch (e) {
        await giveUp();
        controller.error(e);
        return;
      }
      if (r.done) {
        controller.close();
        // the phone has everything; the copy finishes on its own time and never fails the download
        await finish().catch(() => giveUp());
        return;
      }
      controller.enqueue(r.value);
      if (!alive) return;
      buf.push(r.value);
      bufSize += r.value.length;
      if (bufSize >= partBytes) await flush().catch(() => giveUp());
    },
    async cancel(reason) {
      // the phone hung up: an incomplete file is no copy at all
      await giveUp();
      await reader.cancel(reason).catch(() => undefined);
      uploadId = null;
    },
  });
}

/** Deletes some of a member's vault files (their Remove). Best effort per file. */
export async function deleteVaultItems(userId: string, items: { url: string; formatId: string; kind: string }[]): Promise<void> {
  for (const it of items) await deletePrivate(vaultKey(userId, it.url, it.formatId, it.kind));
}

/** Deletes a member's whole vault (Clear history, or their account being purged). Returns how many files went. */
export async function purgeVault(userId: string, keep: ReadonlySet<string> = new Set()): Promise<number> {
  // `keep`: Clear history never takes a Private History file (0354) — only the private item's own Delete does
  const keys = (await listPrivatePrefix(vaultFolder(userId))).filter((k) => !keep.has(k));
  for (const k of keys) await deletePrivate(k);
  return keys.length;
}
