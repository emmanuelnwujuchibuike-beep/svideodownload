"use client";

import { X } from "lucide-react";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import type { DownloadStats } from "@/lib/downloads/download-stats-model";
import { PLATFORMS } from "@/lib/platforms";
import { formatCompactNumber } from "@/lib/utils";
import type { PlatformId } from "@/types";

/**
 * The full download figures, opened from the count beside the paste box (owner, 2026-12-04: "when it opens it shows the
 * full details of top downloads by platform and time"). Its own chunk — loaded on the tap, never with the page.
 *
 *   · by time: the last 24 hours, 7 days, 30 days and all time (stat tiles — single numbers, not a chart);
 *   · the last 24 hours by hour: one series, one hue, thin bars on a baseline, each bar labelled for screen readers and on
 *     hover/tap (the dataviz rules — no legend for a single series, the title names it);
 *   · the top platforms: all time, with each one's last 24 hours.
 * While the admin's Sample switch is on, every figure is ×10 and the sheet says so at the top.
 * Portaled to <body> (a fixed overlay inside the blurred page chrome must be — docs/HANDOFF hard law).
 */
export function DownloadCountSheet({ stats, fallbackTotal, sample, onClose }: { stats: DownloadStats | null; fallbackTotal: number; sample: boolean; onClose: () => void }) {
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.style.overflow = prev;
    };
  }, [onClose]);

  const name = (id: string) => PLATFORMS[id as PlatformId]?.name ?? id.charAt(0).toUpperCase() + id.slice(1);
  const tiles: [string, number | null][] = [
    ["Last 24 hours", stats?.last24h ?? null],
    ["Last 7 days", stats?.last7d ?? null],
    ["Last 30 days", stats?.last30d ?? null],
    ["All time", stats?.total ?? fallbackTotal],
  ];
  const hours = stats?.hours ?? [];
  const peak = Math.max(1, ...hours.map((h) => h.n));
  const platforms = stats?.platforms ?? [];
  const top = Math.max(1, ...platforms.map((p) => p.total));
  const hourLabel = (iso: string) => new Date(iso).toLocaleTimeString(undefined, { hour: "numeric" });

  return createPortal(
    <div className="fixed inset-0 z-[150] flex items-end justify-center bg-black/45 animate-in fade-in duration-150 sm:items-center" role="presentation" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="dl-count-title"
        onClick={(e) => e.stopPropagation()}
        className="max-h-[88dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-[28px] bg-white text-frenz-ink shadow-2xl animate-in slide-in-from-bottom-6 duration-200 dark:bg-neutral-950 sm:rounded-[28px]"
      >
        <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-black/5 bg-white/90 px-5 pb-3 pt-4 backdrop-blur-xl dark:border-white/10 dark:bg-neutral-950/90">
          <div className="min-w-0 flex-1">
            <p id="dl-count-title" className="m-0 text-[18px] font-bold tracking-tight">
              Downloads on Frenzsave
            </p>
            <p className="m-0 mt-0.5 text-[12.5px] text-frenz-muted">Every file saved, from every platform</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black/5 dark:bg-white/10">
            <X className="h-4 w-4" strokeWidth={2.5} aria-hidden />
          </button>
        </div>

        <div className="space-y-5 px-5 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] pt-4">
          {sample ? (
            <p className="m-0 rounded-xl bg-amber-500/10 px-3 py-2 text-[12.5px] font-semibold text-amber-700 dark:text-amber-300">Sample figures — a test view, not the real totals.</p>
          ) : null}

          {/* by time */}
          <div className="grid grid-cols-2 gap-2.5">
            {tiles.map(([label, v]) => (
              <div key={label} className="rounded-2xl bg-black/[0.035] px-3.5 py-3 dark:bg-white/[0.06]">
                <p className="m-0 text-[22px] font-bold tabular-nums leading-none">{v === null ? "—" : formatCompactNumber(v)}</p>
                <p className="m-0 mt-1.5 text-[12px] font-medium text-frenz-muted">{label}</p>
              </div>
            ))}
          </div>

          {/* the last 24 hours, by hour */}
          {hours.length ? (
            <section aria-labelledby="dl-hours-title">
              <div className="flex items-baseline justify-between">
                <h3 id="dl-hours-title" className="m-0 text-[14px] font-bold">
                  Last 24 hours, by hour
                </h3>
                <span className="text-[12px] font-semibold tabular-nums text-frenz-muted" aria-live="polite">
                  {hover !== null && hours[hover] ? `${hourLabel(hours[hover]!.at)} · ${hours[hover]!.n.toLocaleString()}` : `Busiest hour ${formatCompactNumber(peak)}`}
                </span>
              </div>
              <div className="mt-3 flex h-28 items-end gap-[2px] border-b border-black/10 dark:border-white/15" role="list" onPointerLeave={() => setHover(null)}>
                {hours.map((h, i) => (
                  <button
                    key={h.at}
                    type="button"
                    role="listitem"
                    aria-label={`${hourLabel(h.at)}: ${h.n.toLocaleString()} downloads`}
                    onPointerEnter={() => setHover(i)}
                    onFocus={() => setHover(i)}
                    onClick={() => setHover(i)}
                    className="flex h-full min-w-0 flex-1 items-end"
                  >
                    <span
                      className={`block w-full rounded-t-[4px] ${hover === i ? "bg-frenz-violet" : "bg-frenz-violet/55"}`}
                      style={{ height: `${Math.max(h.n > 0 ? 4 : 1, (h.n / peak) * 100)}%` }}
                    />
                  </button>
                ))}
              </div>
              <div className="mt-1.5 flex justify-between text-[11px] text-frenz-muted">
                <span>{hourLabel(hours[0]!.at)}</span>
                <span>Now</span>
              </div>
            </section>
          ) : null}

          {/* top platforms */}
          {platforms.length ? (
            <section aria-labelledby="dl-plat-title">
              <h3 id="dl-plat-title" className="m-0 text-[14px] font-bold">
                Top platforms
              </h3>
              <ol className="m-0 mt-3 list-none space-y-2.5 p-0">
                {platforms.map((p, i) => (
                  <li key={p.platform}>
                    <div className="flex items-baseline justify-between gap-3 text-[13.5px]">
                      <span className="min-w-0 truncate font-semibold">
                        <span className="mr-1.5 tabular-nums text-frenz-muted">{i + 1}</span>
                        {name(p.platform)}
                      </span>
                      <span className="shrink-0 tabular-nums">
                        <b>{formatCompactNumber(p.total)}</b>
                        {p.last24h !== null ? <span className="ml-2 text-[12px] font-semibold text-emerald-600 dark:text-emerald-400">+{formatCompactNumber(p.last24h)} · 24h</span> : null}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-black/[0.05] dark:bg-white/[0.08]" aria-hidden>
                      <div className="h-full rounded-full bg-frenz-violet" style={{ width: `${Math.max(2, (p.total / top) * 100)}%` }} />
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          {!stats ? <p className="m-0 text-center text-[13px] text-frenz-muted">The details couldn&apos;t load just now — try again in a moment.</p> : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}
