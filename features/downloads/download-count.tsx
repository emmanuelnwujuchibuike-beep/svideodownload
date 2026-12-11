"use client";

import { LoaderCircle } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

import { DOWNLOAD_COMPLETED_EVENT } from "@/lib/downloads/completion-event";
import { parseDownloadStats, SAMPLE_MULTIPLIER, type DownloadStats } from "@/lib/downloads/download-stats-model";
import { formatCompactNumber } from "@/lib/utils";

const loadSheet = () => import("./download-count-sheet");
const DownloadCountSheet = dynamic(() => loadSheet().then((m) => m.DownloadCountSheet), { ssr: false });

/**
 * The download count beside the paste box (owner, 2026-12-03/04): the LAST 24 HOURS only — "+591" in green with
 * "Downloads · 24h" under it (all time is in the sheet). A tap shows its spinner the same frame and opens the sheet.
 *
 * 🔴 NEVER AN OLD COUNT (owner, 2026-12-04: "it should update every download, it shouldn't cache old download count"):
 * the figures are fetched fresh — `cache: "no-store"`, a no-store route — the moment the page opens, again when the sheet
 * opens, and again after every download that finishes on this device. The number baked into the page is only the first
 * frame's placeholder until the live one arrives.
 */

function loadStats(): Promise<DownloadStats | null> {
  return fetch(`/api/downloads/stats?t=${Date.now()}`, { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then(parseDownloadStats)
    .catch(() => null);
}

export function DownloadCount({ initial }: { initial: { value: number; sample: boolean } }) {
  const [stats, setStats] = useState<DownloadStats | null>(null);
  const [opening, setOpening] = useState(false);
  const [open, setOpen] = useState(false);
  const alive = useRef(true);
  /*
    🔴 A FINISHED DOWNLOAD MOVES THE COUNT AT ONCE — ×10 WHILE THE SAMPLE IS ON (owner, 2026-12-04: "new Download doesn't
    record and follow the 10x Download"). A member's download is written to the server by the history sync, AFTER it
    finishes (app/api/download/route.ts records guests only), so a re-read the same moment found nothing new and the
    figure stood still. Now the figure steps up by one download (×10 with the sample) the moment it finishes — `floor`
    — and the server is asked again a few seconds later; the figure shown is never lower than either.
  */
  const [floor, setFloor] = useState(0);
  const [failed, setFailed] = useState(false);
  const timers = useRef<number[]>([]);

  useEffect(() => {
    alive.current = true;
    const pending = timers.current;
    const refresh = () => void loadStats().then((s) => alive.current && s && setStats(s));
    // the first read: on failure it is asked once more, then the figure is left out (never a stale one) — 2026-12-10
    void loadStats().then((s) => {
      if (!alive.current) return;
      if (s) setStats(s);
      else void loadStats().then((s2) => alive.current && (s2 ? setStats(s2) : setFailed(true)));
    });
    const onCompleted = () => {
      setFloor((f) => Math.max(f, shownRef.current) + (sampleRef.current ? SAMPLE_MULTIPLIER : 1));
      // the member's row lands with the history sync — ask again once it has had time to
      for (const ms of [4000, 15000]) pending.push(window.setTimeout(refresh, ms));
    };
    window.addEventListener(DOWNLOAD_COMPLETED_EVENT, onCompleted);
    return () => {
      alive.current = false;
      window.removeEventListener(DOWNLOAD_COMPLETED_EVENT, onCompleted);
      for (const t of pending) window.clearTimeout(t);
    };
  }, []);

  /*
    🔴 NEVER A WRONG NUMBER (owner, 2026-12-10: "it always shows a wrong lower number after landing before the main number
    ... rather it should use a spinner"). The figure baked into the page is days old (the landing is static), so it is NOT
    shown: a spinner holds the place until the live figure arrives. `initial` only keeps the sample flag.
  */
  const live = stats !== null;
  const day = Math.max(stats?.last24h ?? 0, floor);
  const sample = stats?.sample ?? initial.sample;
  const shownRef = useRef(day);
  shownRef.current = day;
  const sampleRef = useRef(sample);
  sampleRef.current = sample;

  const tap = () => {
    if (opening) return;
    setOpening(true);
    // the sheet's code and FRESH figures, together; the sheet opens once both are here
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
        aria-label={live ? `Downloads on Frenzsave in the last 24 hours: ${day.toLocaleString()}. Open the details.` : "Downloads on Frenzsave in the last 24 hours. Open the details."}
        className="relative m-0 shrink-0 rounded-xl px-1.5 py-1 text-right leading-none transition active:scale-[0.96] active:bg-black/[0.04] dark:active:bg-white/[0.06]"
      >
        {live ? (
          <span className={`block text-[15px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400 ${opening ? "opacity-0" : ""}`}>+{formatCompactNumber(day)}</span>
        ) : (
          // the same 15px line box, so nothing moves when the figure lands
          <span className="flex h-[15px] items-center justify-end" aria-hidden>
            {failed ? null : <LoaderCircle className="h-3.5 w-3.5 animate-spin text-emerald-600 dark:text-emerald-400" />}
          </span>
        )}
        <span className={`mt-1 block text-[10.5px] font-semibold uppercase tracking-[0.04em] text-[#8f8f9f] dark:text-frenz-muted ${opening ? "opacity-0" : ""}`}>
          Downloads · 24h
        </span>
        {opening ? (
          <span className="absolute inset-0 flex items-center justify-center" aria-hidden>
            <LoaderCircle className="h-5 w-5 animate-spin text-frenz-violet" />
          </span>
        ) : null}
      </button>
      {open ? <DownloadCountSheet stats={stats} fallbackTotal={null} sample={sample} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
