"use client";

import { LoaderCircle } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

import { downloadStatsUrl, parseDownloadStats, type DownloadStats } from "@/lib/downloads/download-stats-model";
import { formatCompactNumber } from "@/lib/utils";

const loadSheet = () => import("./download-count-sheet");
const DownloadCountSheet = dynamic(() => loadSheet().then((m) => m.DownloadCountSheet), { ssr: false });

/**
 * The download count beside the paste box (owner, 2026-12-03/04: "just the numbers and the title … it doesn't update on
 * refresh … it doesn't show the last 24 hours … I want it clickable, a spinner on tap at once, and when it opens it shows
 * the full details of top downloads by platform and time").
 *
 *   · first paint: the number baked into the page — no request, no layout shift;
 *   · then, when the browser is idle, the live figures (/api/downloads/stats, a 30-second CDN bucket — so a refresh shows
 *     new downloads within half a minute, and repeats are CDN hits, not function calls): the total and the last 24 hours;
 *   · a tap shows its spinner the same frame and opens the sheet (its own chunk, fetched on the tap — or warmed on press)
 *     with every figure. While the admin's Sample switch is on, every figure is ×10 and says "Sample".
 */

let shared: Promise<DownloadStats | null> | null = null;
let sharedUrl = "";
function loadStats(): Promise<DownloadStats | null> {
  const url = downloadStatsUrl();
  if (!shared || sharedUrl !== url) {
    sharedUrl = url;
    shared = fetch(url)
      .then((r) => (r.ok ? r.json() : null))
      .then(parseDownloadStats)
      .catch(() => null);
  }
  return shared;
}

export function DownloadCount({ initial }: { initial: { value: number; sample: boolean } }) {
  const [stats, setStats] = useState<DownloadStats | null>(null);
  const [opening, setOpening] = useState(false);
  const [open, setOpen] = useState(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    const w = window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    const go = () => void loadStats().then((s) => alive.current && s && setStats(s));
    const id = w.requestIdleCallback ? w.requestIdleCallback(go, { timeout: 2500 }) : window.setTimeout(go, 1200);
    return () => {
      alive.current = false;
      if (w.requestIdleCallback) w.cancelIdleCallback?.(id);
      else window.clearTimeout(id);
    };
  }, []);

  const total = stats?.total ?? initial.value;
  const sample = stats?.sample ?? initial.sample;
  const day = stats?.last24h ?? null;

  const tap = () => {
    if (opening) return;
    setOpening(true);
    // the sheet's code and the figures, together; the sheet opens once both are here (usually within the spinner's first turn)
    void Promise.all([loadSheet(), loadStats()]).then(([, s]) => {
      if (!alive.current) return;
      if (s) setStats(s);
      setOpening(false);
      setOpen(true);
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={tap}
        onPointerDown={() => void loadSheet().catch(() => undefined)}
        aria-haspopup="dialog"
        aria-label={`${sample ? "Sample figures" : "Downloads on Frenzsave"}: ${total.toLocaleString()} in total${day !== null ? `, ${day.toLocaleString()} in the last 24 hours` : ""}. Open the details.`}
        className="relative m-0 shrink-0 rounded-xl px-1.5 py-1 text-right leading-none transition active:scale-[0.96] active:bg-black/[0.04] dark:active:bg-white/[0.06]"
      >
        <span className={`block text-[15px] font-bold tabular-nums text-frenz-ink ${opening ? "opacity-0" : ""}`}>{formatCompactNumber(total)}</span>
        <span className={`mt-1 block text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#8f8f9f] dark:text-frenz-muted ${opening ? "opacity-0" : ""}`}>
          {sample ? "Sample total" : "Total downloads"}
        </span>
        {day !== null ? (
          <span className={`mt-1 block text-[10.5px] font-semibold tabular-nums text-emerald-600 dark:text-emerald-400 ${opening ? "opacity-0" : ""}`}>+{formatCompactNumber(day)} · 24h</span>
        ) : null}
        {opening ? (
          <span className="absolute inset-0 flex items-center justify-center" aria-hidden>
            <LoaderCircle className="h-5 w-5 animate-spin text-frenz-violet" />
          </span>
        ) : null}
      </button>
      {open ? <DownloadCountSheet stats={stats} fallbackTotal={total} sample={sample} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
