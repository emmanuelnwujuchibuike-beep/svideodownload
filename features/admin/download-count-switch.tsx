"use client";

import { Download, Loader2 } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

/**
 * Admin → Landing → Download count (owner, 2026-12-03). The total downloads shown beside the platforms line under the
 * paste box, and its test switch: "Sample ×10" shows ten times the real figure, LABELLED "Sample total" on the page, so
 * the owner can try the look with bigger figures and switch it back off. Off: the real total (every file counted).
 * Saving rebuilds the landing and the Download page.
 */
export function DownloadCountSwitch({ initialSample, realTotal }: { initialSample: boolean; realTotal: number | null }) {
  const [sample, setSample] = useState(initialSample);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const save = async (next: boolean) => {
    if (saving) return;
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/downloads-counter", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sample: next }) });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(j.error ?? "Couldn't save that.");
      setSample(next);
      setMsg({ ok: true, text: next ? "On — the page shows ×10, labelled “Sample total”." : "Off — the page shows the real total." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't save that." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <Download className="h-5 w-5" strokeWidth={2.4} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-bold">Download count</h3>
          <p className="text-[12.5px] text-muted-foreground">
            Shown beside the platforms under the paste box. Every file counts — a link with 6 photos is 6 downloads.
            {realTotal !== null ? ` Real last 24 hours now: ${realTotal.toLocaleString()}.` : ""}
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={sample}
          aria-label={sample ? "Turn the sample figures off" : "Turn the sample figures on"}
          disabled={saving}
          onClick={() => void save(!sample)}
          className={cn("relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-60", sample ? "bg-amber-500" : "bg-muted-foreground/30")}
        >
          <span className={cn("absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-[left]", sample ? "left-[22px]" : "left-0.5")} />
        </button>
      </div>
      <p className="mt-3 flex items-center gap-2 text-[12.5px] font-medium">
        {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
        <span className={sample ? "text-amber-600" : "text-muted-foreground"}>
          {sample ? "Sample ×10 is ON — visitors see the figure labelled “Sample total”." : "Sample ×10 is off — visitors see the real total."}
        </span>
      </p>
      {msg ? <p className={cn("mt-1 text-[12.5px]", msg.ok ? "text-emerald-600" : "text-rose-600")}>{msg.text}</p> : null}
    </section>
  );
}
