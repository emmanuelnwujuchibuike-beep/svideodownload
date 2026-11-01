"use client";

import { Check, Loader2, X } from "lucide-react";
import { useState } from "react";

type Reply = { ok?: boolean; ingested?: number; skipped?: string[]; remaining?: number; firstError?: string | null; error?: string };

/**
 * Admin → Media → "Send videos to streaming" (owner 2026-10-31: "use streaming for the publish, feed and reels, AI
 * reels"). New publishes reach Cloudflare Stream on their own (lib/media/stream-ingest.ts); this sends the videos
 * published before that, a batch at a time, until none is left — and if Cloudflare refuses, shows why in its own words.
 */
export function StreamBackfill() {
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(0);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const run = async () => {
    setBusy(true);
    setError(null);
    setDone(false);
    let total = 0;
    const skip: string[] = [];
    // batches until nothing is left, nothing moves, or Cloudflare refuses
    for (let i = 0; i < 40; i++) {
      const qs = new URLSearchParams({ limit: "25" });
      if (skip.length) qs.set("skip", skip.slice(-500).join(","));
      const res = await fetch(`/api/admin/stream-backfill?${qs}`, { method: "POST" }).catch(() => null);
      const j = (await res?.json().catch(() => null)) as Reply | null;
      if (!j || j.error) {
        setError(j?.error ?? "Couldn't reach this server.");
        break;
      }
      total += j.ingested ?? 0;
      skip.push(...(j.skipped ?? []));
      setSent(total);
      setRemaining(j.remaining ?? null);
      if (j.firstError) {
        setError(j.firstError);
        break;
      }
      if (!j.ingested) {
        setDone(true);
        break;
      }
    }
    setBusy(false);
  };

  return (
    <div id="stream-backfill" className="mb-4 rounded-2xl border-2 border-primary/40 bg-primary/5 p-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold">Streaming backfill</p>
          <p className="text-xs text-muted-foreground">New videos stream on their own. This sends the older ones to Cloudflare Stream.</p>
        </div>
        <button type="button" onClick={() => void run()} disabled={busy} className="h-9 shrink-0 rounded-xl bg-foreground px-3 text-xs font-semibold text-background disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send videos to streaming"}
        </button>
      </div>
      {sent || remaining !== null || error ? (
        <p className="mt-3 flex gap-2 text-xs">
          {error ? <X className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" /> : <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />}
          <span>
            Sent {sent}
            {remaining !== null ? ` · ${remaining} without a streaming copy` : ""}
            {done && remaining ? " (the rest have no file Cloudflare can fetch yet)" : ""}
            {error ? <span className="block break-words text-rose-600">{error}</span> : null}
          </span>
        </p>
      ) : null}
    </div>
  );
}
