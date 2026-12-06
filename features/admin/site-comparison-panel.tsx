"use client";

import { Download, Eye, Loader2, RefreshCw, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import type { SiteComparison, WindowHours } from "@/lib/admin/site-comparison";
import { cn } from "@/lib/utils";

/**
 * Admin → Activity → Download sites (owner, 2026-12-05): frenzsave.com against download.frenzsave.com, with
 * ad.frenzsave.com's visits beside them. Rewritten the same day ("this table and explanations is not understandable"):
 * pick ONE time window, read one plain sentence about where the downloads came from, then one card per site with three
 * labelled numbers. Read when the tab opens and on Refresh; no timer (an admin page left open must cost nothing).
 */
const WINDOWS: { h: WindowHours; label: string; phrase: string }[] = [
  { h: 1, label: "1 hour", phrase: "the last hour" },
  { h: 6, label: "6 hours", phrase: "the last 6 hours" },
  { h: 12, label: "12 hours", phrase: "the last 12 hours" },
  { h: 24, label: "24 hours", phrase: "the last 24 hours" },
];

const n = (v: number) => v.toLocaleString();

export function SiteComparisonPanel() {
  const [data, setData] = useState<SiteComparison | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [h, setH] = useState<WindowHours>(24);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/site-comparison", { cache: "no-store" });
      const j = (await res.json()) as SiteComparison & { ok?: boolean; error?: string };
      if (!res.ok || !j.ok) throw new Error(j.error ?? "Couldn't read the figures.");
      setData(j);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't read the figures.");
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const win = WINDOWS.find((w) => w.h === h)!;
  const main = data?.sites.find((s) => s.id === "main")?.windows[h];
  const dl = data?.sites.find((s) => s.id === "download")?.windows[h];
  const total = (main?.downloads ?? 0) + (dl?.downloads ?? 0);
  const share = total > 0 && dl ? Math.round((dl.downloads / total) * 100) : 0;

  return (
    <section className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[16px] font-bold">Where downloads and visits come from</h3>
          <p className="mt-0.5 text-[13px] leading-snug text-muted-foreground">frenzsave.com compared with download.frenzsave.com and ad.frenzsave.com.</p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          aria-label="Refresh"
          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-xl border border-border px-3 text-[13px] font-semibold disabled:opacity-60"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          <span className="hidden sm:inline">Refresh</span>
        </button>
      </div>

      {/* one time window at a time */}
      <div role="tablist" aria-label="Time window" className="grid grid-cols-4 gap-1 rounded-2xl bg-secondary/60 p-1">
        {WINDOWS.map((w) => (
          <button
            key={w.h}
            type="button"
            role="tab"
            aria-selected={w.h === h}
            onClick={() => setH(w.h)}
            className={cn(
              "min-h-10 rounded-xl text-[13px] font-semibold transition",
              w.h === h ? "bg-background text-foreground shadow-sm" : "text-muted-foreground",
            )}
          >
            {w.label}
          </button>
        ))}
      </div>

      {error ? <p className="text-[13px] font-medium text-rose-500">{error}</p> : null}

      {/* the answer, in one sentence */}
      {main && dl ? (
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-[15px] leading-relaxed">
            In {win.phrase}, <b className="tabular-nums">{n(total)}</b> {total === 1 ? "download was" : "downloads were"} completed:{" "}
            <b className="tabular-nums">{n(main.downloads)}</b> on frenzsave.com and{" "}
            <b className="tabular-nums text-violet-600 dark:text-violet-300">{n(dl.downloads)}</b> on download.frenzsave.com.
          </p>
          {total > 0 ? (
            <>
              <div className="mt-3 flex h-2.5 overflow-hidden rounded-full bg-secondary" aria-hidden>
                <div className="h-full bg-foreground/70" style={{ width: `${100 - share}%` }} />
                <div className="h-full bg-violet-500" style={{ width: `${share}%` }} />
              </div>
              <div className="mt-1.5 flex justify-between text-[12px] text-muted-foreground">
                <span>frenzsave.com {100 - share}%</span>
                <span>download. {share}%</span>
              </div>
            </>
          ) : null}
        </div>
      ) : null}

      {/* one card per site, three labelled numbers */}
      {data ? (
        <div className="grid gap-3 lg:grid-cols-3">
          {data.sites.map((s) => {
            const f = s.windows[h];
            return (
              <div key={s.id} className="rounded-2xl border border-border bg-card p-4">
                <p className="truncate text-[15px] font-bold">{s.label}</p>
                <dl className="mt-3 space-y-2.5">
                  {s.id === "ad" ? (
                    <Figure icon={Download} label="Downloads" value={null} note="Advertisers' site, nothing is downloaded here" />
                  ) : (
                    <Figure icon={Download} label="Downloads" value={f.downloads} note="files saved" />
                  )}
                  <Figure icon={Users} label="Visitors" value={f.visitors} note="different phones or computers" />
                  <Figure icon={Eye} label="Pages opened" value={f.pageViews} note="every page view" />
                </dl>
              </div>
            );
          })}
        </div>
      ) : null}

      {data ? (
        <p className="text-[12px] leading-relaxed text-muted-foreground">
          Updated {new Date(data.at).toLocaleTimeString()}. Bots are not counted.
          {data.capped ? " A very busy day: the count stopped at its limit, so these numbers are the minimum." : ""} Visits to
          download.frenzsave.com before 5 December 2026 are counted under frenzsave.com.
        </p>
      ) : null}
    </section>
  );
}

function Figure({ icon: Icon, label, value, note }: { icon: typeof Download; label: string; value: number | null; note: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-secondary text-muted-foreground">
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <dt className="text-[13.5px] font-semibold">{label}</dt>
        <dd className="text-[12px] leading-snug text-muted-foreground">{note}</dd>
      </div>
      <dd className="shrink-0 text-[20px] font-bold tabular-nums">{value === null ? "—" : n(value)}</dd>
    </div>
  );
}
