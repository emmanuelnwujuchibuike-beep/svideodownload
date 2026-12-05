"use client";

import { Loader2, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import type { SiteComparison, WindowHours } from "@/lib/admin/site-comparison";
import { cn } from "@/lib/utils";

/**
 * Admin → Activity → Download sites (owner, 2026-12-05): frenzsave.com against download.frenzsave.com — downloads,
 * visitors and page views over the last 1, 6, 12 and 24 hours — with ad.frenzsave.com's visits beside them. Read when
 * the tab opens and on Refresh; no timer (an admin page left open must cost nothing).
 */
const WINDOWS: WindowHours[] = [1, 6, 12, 24];
const METRICS = [
  { key: "downloads", label: "Downloads" },
  { key: "visitors", label: "Visitors" },
  { key: "pageViews", label: "Page views" },
] as const;

export function SiteComparisonPanel() {
  const [data, setData] = useState<SiteComparison | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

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

  const main = data?.sites.find((s) => s.id === "main");
  const dl = data?.sites.find((s) => s.id === "download");

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-bold">frenzsave.com vs download.frenzsave.com</h3>
          <p className="text-[12.5px] text-muted-foreground">Completed downloads, visitors (devices) and page views, from each site&apos;s own pages. Bots excluded.</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex h-9 items-center gap-2 rounded-xl border border-border px-3 text-[13px] font-semibold disabled:opacity-60">
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Refresh
        </button>
      </div>

      {error ? <p className="text-[13px] font-medium text-rose-500">{error}</p> : null}

      {/* the share of downloads each site brought, per window */}
      {main && dl ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {WINDOWS.map((h) => {
            const a = main.windows[h].downloads;
            const b = dl.windows[h].downloads;
            const total = a + b;
            const share = total > 0 ? Math.round((b / total) * 100) : null;
            return (
              <div key={h} className="rounded-2xl border border-border bg-card p-3">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Last {h}h</p>
                <p className="mt-1 text-[13px]">
                  <span className="font-bold tabular-nums">{a.toLocaleString()}</span> <span className="text-muted-foreground">frenzsave.com</span>
                </p>
                <p className="text-[13px]">
                  <span className="font-bold tabular-nums text-violet-600 dark:text-violet-300">{b.toLocaleString()}</span> <span className="text-muted-foreground">download.</span>
                </p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary" aria-hidden>
                  <div className="h-full bg-violet-500" style={{ width: `${share ?? 0}%` }} />
                </div>
                <p className="mt-1 text-[11px] text-muted-foreground">{share === null ? "No downloads yet" : `${share}% of downloads from download.`}</p>
              </div>
            );
          })}
        </div>
      ) : null}

      {data ? (
        <div className="overflow-x-auto rounded-2xl border border-border">
          <table className="w-full min-w-[560px] text-[13px]">
            <thead className="bg-secondary/50 text-left text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Site</th>
                <th className="px-3 py-2">Figure</th>
                {WINDOWS.map((h) => (
                  <th key={h} className="px-3 py-2 text-right">
                    {h}h
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.sites.flatMap((s) =>
                METRICS.map((m, i) => (
                  <tr key={`${s.id}-${m.key}`} className={cn("border-t border-border/60", i === 0 && "border-border")}>
                    <td className="px-3 py-2 font-semibold">{i === 0 ? s.label : ""}</td>
                    <td className="px-3 py-2 text-muted-foreground">{m.label}</td>
                    {WINDOWS.map((h) => (
                      <td key={h} className="px-3 py-2 text-right tabular-nums">
                        {s.id === "ad" && m.key === "downloads" ? "—" : s.windows[h][m.key].toLocaleString()}
                      </td>
                    ))}
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      ) : null}

      {data ? (
        <p className="text-[11.5px] text-muted-foreground">
          Read {new Date(data.at).toLocaleTimeString()}.{data.capped ? " Very busy day: the read stopped at its limit, so these are minimums." : ""} Visits from download.frenzsave.com before 5 December 2026 were recorded as frenzsave.com&apos;s.
        </p>
      ) : null}
    </section>
  );
}
