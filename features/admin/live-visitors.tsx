"use client";

import { ChevronRight, Globe2, Loader2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useState } from "react";

import type { PersonRef, VisitorRoster, VisitorRow } from "@/lib/admin/person";
import { cn, formatCompactNumber } from "@/lib/utils";

import { adminJson, useAdminLive } from "./live/use-admin-live";

/**
 * Live activity -> Visitors: EVERYONE active in the window, signed in or anonymous, each with their newest IP address,
 * network, device and location — and the same person sheet and ban as Signed-in members (owner, 2026-11-27: "live
 * activity section should also have same details and banning for all users including anonymous users").
 *
 * Polls through the shared admin scheduler at the "stats" tier (60 s), and only while this tab is on screen
 * (useAdminLive reads the panel's visibility) — never a timer of its own (the cost rule for features/admin).
 */

const PersonDetail = dynamic(() => import("./person-detail").then((m) => m.PersonDetail), { ssr: false });

const WINDOWS = [
  { hours: 1, label: "1h" },
  { hours: 6, label: "6h" },
  { hours: 24, label: "24h" },
] as const;

function ago(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 60_000) return "just now";
  const m = Math.floor(ms / 60_000);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
}

const isLive = (iso: string) => Date.now() - new Date(iso).getTime() < 5 * 60_000;

export function LiveVisitors() {
  const [hours, setHours] = useState<number>(1);
  const [filter, setFilter] = useState<"all" | "anonymous" | "members">("all");
  const [open, setOpen] = useState<{ ref: PersonRef; title: string; avatarUrl: string | null } | null>(null);

  const { data, error } = useAdminLive<VisitorRoster>({
    key: `admin:visitors:${hours}`,
    tier: "stats",
    fetcher: useCallback(() => adminJson<VisitorRoster>(`/api/admin/visitors?hours=${hours}`), [hours]),
    quiet: useCallback((v: VisitorRoster) => v.visitors.length === 0, []),
  });

  const all = data?.visitors ?? [];
  const list = all.filter((v) => (filter === "all" ? true : filter === "members" ? !!v.userId : !v.userId));
  const anon = all.filter((v) => !v.userId).length;

  const openRow = (v: VisitorRow) =>
    setOpen({
      // a visitor who signed in is opened as the MEMBER (every device they used); an anonymous one as the visitor
      ref: v.userId ? { kind: "user", id: v.userId } : { kind: "visitor", id: v.visitorId },
      title: v.displayName || (v.handle ? `@${v.handle}` : `Anonymous visitor ${v.visitorId.slice(0, 6)}`),
      avatarUrl: v.avatarUrl,
    });

  return (
    <section className="mt-6 overflow-hidden rounded-3xl border border-border/70 bg-card p-6 shadow-card">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold">
          <Globe2 className="h-5 w-5 text-primary" /> Visitors — everyone, anonymous included
        </h2>
        <div className="flex gap-1 rounded-full bg-secondary/50 p-1">
          {WINDOWS.map((w) => (
            <button key={w.hours} type="button" onClick={() => setHours(w.hours)} className={cn("rounded-full px-3 py-1 text-[12.5px] font-semibold transition-colors", hours === w.hours ? "bg-card shadow-sm" : "text-muted-foreground")}>
              {w.label}
            </button>
          ))}
        </div>
      </div>
      <p className="mb-4 text-xs leading-relaxed text-muted-foreground">
        Every browser that recorded activity in the window. Tap one for its devices, IP addresses, network, visits, pages and the ban. Visitors who turned analytics off are not recorded.
      </p>

      {data && !data.devicesReady ? (
        <p className="mb-4 rounded-2xl bg-amber-500/10 px-4 py-3 text-xs text-amber-700 dark:text-amber-300">IP addresses, device IDs and network appear once migration 0329 is applied.</p>
      ) : null}
      {data?.partial ? <p className="mb-4 rounded-2xl bg-amber-500/10 px-4 py-3 text-xs text-amber-700 dark:text-amber-300">This window held more activity than one read returns — the list is partial. Pick a shorter window.</p> : null}

      {error && !data ? <p className="rounded-2xl bg-secondary/40 px-4 py-6 text-center text-sm text-muted-foreground">Could not read visitors just now. It will retry.</p> : null}
      {!data && !error ? (
        <p className="flex items-center justify-center gap-2 rounded-2xl bg-secondary/40 px-4 py-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Reading visitors…
        </p>
      ) : null}

      {data ? (
        <>
          <div className="mb-3 grid grid-cols-3 gap-3">
            <Mini label="Visitors" value={formatCompactNumber(all.length)} />
            <Mini label="Anonymous" value={formatCompactNumber(anon)} />
            <Mini label="Active in last 5 min" value={formatCompactNumber(all.filter((v) => isLive(v.lastSeen)).length)} />
          </div>
          <div className="mb-3 flex gap-1">
            {(["all", "anonymous", "members"] as const).map((f) => (
              <button key={f} type="button" onClick={() => setFilter(f)} className={cn("rounded-full px-3 py-1 text-[12.5px] font-semibold capitalize", filter === f ? "bg-primary text-primary-foreground" : "bg-secondary/60 text-muted-foreground")}>
                {f}
              </button>
            ))}
          </div>
          {list.length === 0 ? (
            <p className="rounded-2xl bg-secondary/40 px-4 py-6 text-center text-sm text-muted-foreground">No visitors in this window.</p>
          ) : (
            <ul className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/60">
              {list.map((v) => (
                <li key={v.visitorId}>
                  <button type="button" onClick={() => openRow(v)} className="flex w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-secondary/40">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-secondary text-[12px] font-semibold text-muted-foreground">
                      {v.avatarUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={v.avatarUrl} alt="" className="h-full w-full object-cover" />
                      ) : (
                        (v.displayName || v.handle || "?").charAt(0).toUpperCase()
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[14px] font-semibold">{v.displayName || (v.handle ? `@${v.handle}` : `Anonymous · ${v.visitorId.slice(0, 6)}`)}</span>
                        {isLive(v.lastSeen) ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" aria-label="active now" /> : null}
                        {v.banned ? <span className="shrink-0 rounded-full bg-rose-500/12 px-1.5 py-0.5 text-[10px] font-bold text-rose-600">Banned</span> : null}
                      </div>
                      <p className="truncate text-[12px] text-muted-foreground">
                        {ago(v.lastSeen)} · {[v.city, v.country].filter(Boolean).join(", ") || "location —"} · {[v.device, v.os, v.browser].filter(Boolean).join(" · ") || "device —"}
                      </p>
                      <p className="truncate font-mono text-[11px] text-muted-foreground">
                        {v.ip ?? "IP —"}
                        {v.network ? ` · ${v.network}` : ""} · {v.sessions} visit{v.sessions === 1 ? "" : "s"} · {v.pageViews} pages{v.downloads ? ` · ${v.downloads} downloads` : ""}
                        {v.lastPath ? ` · ${v.lastPath}` : ""}
                      </p>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}

      {/* a ban shows in the sheet at once; the list's "Banned" tag follows on its next 60 s read */}
      {open ? <PersonDetail personRef={open.ref} title={open.title} avatarUrl={open.avatarUrl} onClose={() => setOpen(null)} /> : null}
    </section>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-border/60 bg-secondary/25 p-3">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="text-lg font-bold tracking-tight">{value}</p>
    </div>
  );
}
