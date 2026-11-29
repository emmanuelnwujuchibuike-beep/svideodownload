"use client";

import { Ban, Loader2, RefreshCw, Undo2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { Portal } from "@/components/ui/portal";
import type { PersonDevice, PersonEvent, PersonProfile, PersonRef } from "@/lib/admin/person";
import { formatDuration } from "@/lib/admin/person-rollup";
import { cn, formatCompactNumber } from "@/lib/utils";

import { adminJson } from "./live/use-admin-live";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  ONE PERSON — signed in or anonymous — and the ban
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-11-27 (screenshot of the member sheet): "doesn't show near enough details of each user … show all
 * details, device IP for banning just like how the app ratings banning does, time spent on the app before going
 * off, interaction of each page, all device ID and IP, and location, network and all device details, and live
 * activity should also have same details and banning for all users including anonymous users."
 *
 * Opened from Signed-in members AND from Live activity -> Visitors (anonymous included). Tabs, never a long scroll
 * (the owner's 2026-09-27 rule for this sheet): Overview · Devices · Visits · Pages · Downloads · Activity.
 * Fetched once on open (and on Refresh) — never polled. Portalled, safe-area padded, as the old member sheet was.
 *
 * Counts that come from events say "events"; a download is counted once, when requested (lib/admin/person.ts).
 */

type Tab = "overview" | "devices" | "visits" | "pages" | "downloads" | "activity";
const TABS: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "devices", label: "Devices & IP" },
  { id: "visits", label: "Visits" },
  { id: "pages", label: "Pages" },
  { id: "downloads", label: "Downloads" },
  { id: "activity", label: "Activity" },
];

const WINDOWS = [
  { hours: 24, label: "24h" },
  { hours: 24 * 7, label: "7d" },
  { hours: 24 * 30, label: "30d" },
] as const;

function ago(iso: string | null): string {
  if (!iso) return "—";
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 60_000) return "just now";
  const m = Math.floor(ms / 60_000);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

const when = (iso: string) => new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const place = (p: { city?: string | null; region?: string | null; country?: string | null } | null) => (p ? [p.city, p.region, p.country].filter(Boolean).join(", ") : "") || "—";

function networkLine(n: Record<string, unknown> | null): string {
  if (!n) return "—";
  if (n.online === false) return "Offline";
  const parts = [n.type, n.effectiveType && `${String(n.effectiveType).toUpperCase()} speed`, typeof n.downlinkMbps === "number" && `${n.downlinkMbps} Mbps`, typeof n.rttMs === "number" && `${n.rttMs} ms`, n.saveData === true && "Data saver"];
  return parts.filter(Boolean).join(" · ") || "—";
}

export interface PersonDetailProps {
  personRef: PersonRef;
  /** What the opener already knows, shown while the full profile loads. */
  title: string;
  avatarUrl?: string | null;
  onClose: () => void;
  /** After a ban or a lift, so the list behind can re-read. */
  onChanged?: () => void;
}

export function PersonDetail({ personRef, title, avatarUrl, onClose, onChanged }: PersonDetailProps) {
  const [hours, setHours] = useState<number>(24 * 7);
  const [tab, setTab] = useState<Tab>("overview");
  const [data, setData] = useState<PersonProfile | null>(null);
  const [failed, setFailed] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    const q = personRef.kind === "user" ? `user=${personRef.id}` : `visitor=${encodeURIComponent(personRef.id)}`;
    adminJson<PersonProfile>(`/api/admin/person?${q}&hours=${hours}`)
      .then((r) => !cancelled && setData(r))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [personRef.kind, personRef.id, hours, nonce]);

  // Escape closes; the page behind does not scroll — both restored on unmount
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [onClose]);

  const name = data?.member ? data.member.displayName || (data.member.handle ? `@${data.member.handle}` : title) : title;
  const reload = useCallback(() => setNonce((n) => n + 1), []);

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[2147483000] flex items-stretch justify-center bg-black/55"
        style={{ paddingTop: "calc(0.5rem + var(--frenz-safe-top))", paddingBottom: "calc(0.5rem + env(safe-area-inset-bottom))", paddingLeft: "0.5rem", paddingRight: "0.5rem" }}
        role="dialog"
        aria-modal="true"
        aria-label={`Details for ${name}`}
        onClick={onClose}
      >
        <div onClick={(e) => e.stopPropagation()} className="flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-border/70 bg-card shadow-2xl">
          {/* ── WHO, and the ban ── */}
          <div className="flex items-start gap-3 border-b border-border/60 px-4 py-3.5 sm:px-5">
            <Avatar url={data?.member?.avatarUrl ?? avatarUrl ?? null} name={name} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h3 className="truncate text-[15.5px] font-semibold">{name}</h3>
                {data && !data.member ? <Tag tone="bg-secondary text-muted-foreground">Anonymous</Tag> : null}
                {data?.member?.isAdmin ? <Tag tone="bg-primary/12 text-primary">Admin</Tag> : null}
                {data?.member?.isSuspended ? <Tag tone="bg-red-500/12 text-red-600">Suspended</Tag> : null}
                {data?.ban.active ? <Tag tone="bg-rose-500/12 text-rose-600">Banned</Tag> : null}
              </div>
              <p className="mt-0.5 truncate text-[11.5px] text-muted-foreground">
                {data?.member?.handle ? `@${data.member.handle} · ` : ""}
                {personRef.kind === "visitor" ? `visitor ${personRef.id.slice(0, 8)} · ` : ""}
                last seen {ago(data?.totals.lastSeen ?? null)}
              </p>
              {data && !data.member?.isAdmin ? (
                <div className="mt-2">
                  <PersonBanButton personRef={personRef} banned={data.ban.active} since={data.ban.since} isMember={!!data.member} onDone={() => { reload(); onChanged?.(); }} />
                </div>
              ) : null}
            </div>
            <button type="button" onClick={reload} aria-label="Refresh" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground">
              <RefreshCw className="h-4 w-4" />
            </button>
            <button type="button" onClick={onClose} aria-label="Close" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-secondary text-muted-foreground">
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* ── the window and the tabs ── */}
          <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-2 py-2">
            <div role="tablist" aria-label="Person detail" className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
              {TABS.map((t) => (
                <button key={t.id} role="tab" type="button" aria-selected={tab === t.id} onClick={() => setTab(t.id)} className={cn("shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition-colors", tab === t.id ? "bg-primary text-primary-foreground" : "bg-secondary/60 text-muted-foreground")}>
                  {t.label}
                </button>
              ))}
            </div>
            <div className="flex shrink-0 gap-0.5 rounded-full bg-secondary/50 p-0.5">
              {WINDOWS.map((w) => (
                <button key={w.hours} type="button" onClick={() => setHours(w.hours)} className={cn("rounded-full px-2.5 py-1 text-[11.5px] font-semibold", hours === w.hours ? "bg-card shadow-sm" : "text-muted-foreground")}>
                  {w.label}
                </button>
              ))}
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-5">
            {failed ? (
              <Empty>Could not read this person&apos;s details. Tap refresh to try again.</Empty>
            ) : !data ? (
              <p className="flex items-center justify-center gap-2 rounded-2xl bg-secondary/40 px-4 py-6 text-[13px] text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Reading…
              </p>
            ) : (
              <>
                {data.partial ? <Note>This window held more activity than one read returns — the counts below are partial. Pick a shorter window for a complete answer.</Note> : null}
                {tab === "overview" ? <Overview p={data} /> : null}
                {tab === "devices" ? <Devices p={data} /> : null}
                {tab === "visits" ? <Visits p={data} /> : null}
                {tab === "pages" ? <Pages p={data} /> : null}
                {tab === "downloads" ? <Downloads p={data} /> : null}
                {tab === "activity" ? <Timeline items={data.timeline} /> : null}
              </>
            )}
          </div>
        </div>
      </div>
    </Portal>
  );
}

/* ─────────────────────────────── tabs ─────────────────────────────── */

function Overview({ p }: { p: PersonProfile }) {
  const newest = p.devices[0];
  const sessions = p.sessions.length;
  return (
    <>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Fact label="Time in the app" value={p.totals.timeMs ? formatDuration(p.totals.timeMs) : "—"} />
        <Fact label="Visits" value={formatCompactNumber(sessions)} />
        <Fact label="Average visit" value={sessions && p.totals.timeMs ? formatDuration(p.totals.timeMs / sessions) : "—"} />
        <Fact label="Last visit lasted" value={p.sessions[0] ? `${p.sessions[0].exact ? "" : "≥ "}${formatDuration(p.sessions[0].durationMs)}` : "—"} />
      </dl>
      <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Fact label="Page views" value={formatCompactNumber(p.totals.pageViews)} />
        <Fact label="Downloads" value={formatCompactNumber(p.totals.downloads)} />
        <Fact label="Events" value={formatCompactNumber(p.totals.events)} />
        <Fact label="Pages visited" value={formatCompactNumber(p.pages.length)} />
      </dl>
      <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Fact label="Last seen" value={ago(p.totals.lastSeen)} />
        <Fact label="First in window" value={ago(p.totals.firstSeen)} />
        <Fact label="Location" value={place(newest ?? p.location)} />
        <Fact label="Network" value={networkLine(newest?.network ?? null)} />
      </dl>
      <dl className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Fact label="IP address" value={newest?.ip ?? "—"} mono />
        <Fact label="Device" value={[newest?.details?.model, p.client?.device, p.client?.os].filter(Boolean).join(" · ") || "—"} />
        <Fact label="Browser" value={p.client?.browser ?? "—"} />
        <Fact label="Devices · IPs" value={`${new Set(p.devices.map((d) => d.deviceId ?? d.fingerprint)).size} · ${new Set(p.devices.map((d) => d.ip).filter(Boolean)).size}`} />
      </dl>
      {!p.devicesReady ? <Note>Device IDs, IP addresses and network details start recording once migration 0329 is applied.</Note> : null}
    </>
  );
}

function Devices({ p }: { p: PersonProfile }) {
  if (!p.devicesReady) return <Empty>Device IDs, IP addresses and network details start recording once migration 0329 is applied.</Empty>;
  if (!p.devices.length) return <Empty>No device details recorded yet — they arrive with this person&apos;s next visit.</Empty>;
  return (
    <ul className="space-y-2.5">
      {p.devices.map((d, i) => (
        <DeviceCard key={`${d.visitorId}-${d.deviceId}-${d.ip}-${i}`} d={d} />
      ))}
    </ul>
  );
}

function DeviceCard({ d }: { d: PersonDevice }) {
  const x = (d.details ?? {}) as Record<string, unknown>;
  const str = (v: unknown) => (v === null || v === undefined || v === "" ? null : Array.isArray(v) ? v.join(", ") : String(v));
  const rows: [string, string | null, boolean?][] = [
    ["IP address", d.ip, true],
    ["Location", place(d)],
    ["Network", networkLine(d.network)],
    ["Device ID", d.deviceId, true],
    ["Fingerprint", d.fingerprint ? `${d.fingerprint.slice(0, 16)}…` : null, true],
    ["Visitor ID", d.visitorId, true],
    ["Model", str(x.model)],
    ["Platform", [str(x.platform), str(x.platformVersion)].filter(Boolean).join(" ") || null],
    ["Phone / tablet", x.mobile === true ? "Yes" : x.mobile === false ? "No" : null],
    ["Installed app", x.standalone === true ? "Yes (home screen)" : x.standalone === false ? "No (browser)" : null],
    ["Screen", [str(x.screen), x.pixelRatio ? `@${str(x.pixelRatio)}x` : null, x.colorDepth ? `${str(x.colorDepth)}-bit` : null].filter(Boolean).join(" ") || null],
    ["CPU cores · memory", [x.cores ? `${str(x.cores)} cores` : null, x.memoryGb ? `${str(x.memoryGb)} GB` : null].filter(Boolean).join(" · ") || null],
    ["Graphics", str(x.gpu)],
    ["Languages", str(x.languages)],
    ["Time zone", str(x.timeZone)],
    ["Browser", d.userAgent, true],
    ["First seen", when(d.firstSeen)],
    ["Last seen", `${when(d.lastSeen)} · ${ago(d.lastSeen)}`],
    ["Times seen", formatCompactNumber(d.seenCount)],
  ];
  return (
    <li className="rounded-2xl border border-border/60 bg-secondary/20 p-3">
      <p className="mb-2 text-[13px] font-semibold">{[str(x.model), str(x.platform)].filter(Boolean).join(" · ") || "Device"} <span className="font-normal text-muted-foreground">· {ago(d.lastSeen)}</span></p>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2">
        {rows
          .filter(([, v]) => v)
          .map(([k, v, mono]) => (
            <div key={k} className="flex min-w-0 gap-2 text-[12px]">
              <dt className="w-28 shrink-0 text-muted-foreground">{k}</dt>
              <dd className={cn("min-w-0 select-all break-all font-medium", mono && "font-mono text-[11.5px]")}>{v}</dd>
            </div>
          ))}
      </dl>
    </li>
  );
}

function Visits({ p }: { p: PersonProfile }) {
  if (!p.sessions.length) return <Empty>No visits in this window.</Empty>;
  return (
    <>
      {/* each visit: when, how long in total, then every page it opened with the time spent on it (owner, 2026-11-29) */}
      <ol className="space-y-3">
        {p.sessions.map((s) => (
          <li key={s.sessionId} className="overflow-hidden rounded-xl border border-border/50 bg-secondary/20">
            <div className="flex items-baseline justify-between gap-2 px-3 pb-1.5 pt-2.5">
              <span className="text-[13px] font-semibold">{when(s.start)}</span>
              <span className="shrink-0 text-[12.5px] font-semibold tabular-nums">
                {s.exact ? "" : "at least "}
                {formatDuration(s.durationMs)}
              </span>
            </div>
            <p className="px-3 pb-2 text-[11.5px] text-muted-foreground">
              {s.pages.length} page{s.pages.length === 1 ? "" : "s"} · left {ago(s.end)}
            </p>
            {s.pages.length ? (
              <ul className="divide-y divide-border/40 border-t border-border/40 bg-background/60">
                {s.pages.map((pg, i) => (
                  <li key={`${pg.at}-${i}`} className="flex items-center gap-3 px-3 py-2">
                    <span className="w-5 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-mono text-[12.5px] font-medium">{pg.path}</span>
                      <span className="block text-[11px] text-muted-foreground">
                        opened {new Date(pg.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                        {pg.actions ? ` · ${pg.actions} action${pg.actions === 1 ? "" : "s"}` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-right text-[12.5px] font-semibold tabular-nums" title={pg.source === "exit" ? "Visible time, reported as the page was left" : pg.source === "next" ? "Time until the next page opened" : pg.source === "lastEvent" ? "Time to the last recorded action — at least this long" : "Not measured"}>
                      {pg.timeMs === null ? "—" : `${pg.source === "next" ? "~" : pg.source === "lastEvent" ? "≥ " : ""}${formatDuration(pg.timeMs)}`}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        ))}
      </ol>
      <p className="mt-3 text-[11px] leading-relaxed text-muted-foreground">
        Time on a page is the time it was on screen, reported as it was left. &ldquo;~&rdquo; = no exit was received, so it is the time until the next page opened; &ldquo;≥&rdquo; = the last page, timed to its last action; &ldquo;—&rdquo; = not measured.
      </p>
    </>
  );
}

function Pages({ p }: { p: PersonProfile }) {
  if (!p.pages.length) return <Empty>No pages recorded in this window.</Empty>;
  const top = Math.max(...p.pages.map((x) => x.timeMs), 1);
  return (
    <ul className="space-y-1.5">
      {p.pages.slice(0, 60).map((pg) => (
        <li key={pg.path} className="rounded-xl border border-border/50 bg-secondary/20 px-3 py-2">
          <div className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 flex-1 truncate font-mono text-[12px] font-medium">{pg.path}</span>
            <span className="shrink-0 text-[12px] font-semibold tabular-nums">{pg.timeMs ? formatDuration(pg.timeMs) : "—"}</span>
          </div>
          <p className="text-[11.5px] text-muted-foreground">
            {pg.views} view{pg.views === 1 ? "" : "s"} · {pg.interactions} interaction event{pg.interactions === 1 ? "" : "s"} · last {ago(pg.lastAt)}
          </p>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-secondary">
            <div className="h-full rounded-full bg-primary/70" style={{ width: `${Math.max(3, Math.round((pg.timeMs / top) * 100))}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Downloads({ p }: { p: PersonProfile }) {
  const dl = p.timeline.filter((e) => e.feature === "downloads");
  const by = (name: string) => {
    const m = new Map<string, number>();
    for (const e of dl) {
      const v = e.properties?.[name];
      if (typeof v === "string" && v) m.set(v, (m.get(v) ?? 0) + 1);
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  const groups: [string, [string, number][]][] = [["Platforms", by("platform")], ["Media type", by("mediaKind")], ["Quality chosen", by("quality")]];
  if (!dl.length) return <Empty>No downloads in the recent activity.</Empty>;
  return (
    <>
      {groups.map(([title, rows]) => (
        <div key={title} className="mb-4">
          <SectionLabel>{title}</SectionLabel>
          {rows.length ? (
            <ul className="space-y-1">
              {rows.map(([k, n]) => (
                <li key={k} className="flex justify-between rounded-lg bg-secondary/25 px-3 py-1.5 text-[13px]">
                  <span>{k}</span>
                  <span className="tabular-nums text-muted-foreground">{n} events</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[12px] text-muted-foreground">Not recorded.</p>
          )}
        </div>
      ))}
    </>
  );
}

function Timeline({ items }: { items: PersonEvent[] }) {
  if (!items.length) return <Empty>Nothing recorded in this window.</Empty>;
  return (
    <ol className="space-y-1.5">
      {items.map((it) => (
        <li key={it.eventId} className="rounded-xl border border-border/50 bg-secondary/20 px-3 py-2">
          <div className="flex items-baseline justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1.5">
              {it.feature ? <span className="shrink-0 rounded-full bg-secondary px-1.5 py-0.5 text-[10px] font-bold">{it.feature}</span> : null}
              <span className="truncate text-[13px] font-medium">{it.label}</span>
            </span>
            <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{ago(it.at)}</span>
          </div>
          {it.path ? <p className="mt-0.5 truncate font-mono text-[11px] text-muted-foreground">{it.path}</p> : null}
          {typeof it.properties?.dwellMs === "number" ? <p className="text-[11px] text-muted-foreground">on the page for {formatDuration(it.properties.dwellMs as number)}</p> : null}
        </li>
      ))}
    </ol>
  );
}

/* ─────────────────────────────── the ban ─────────────────────────────── */

export function PersonBanButton({ personRef, banned, since, isMember, onDone }: { personRef: PersonRef; banned: boolean; since: string | null; isMember: boolean; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const key = personRef.kind === "user" ? { user: personRef.id } : { visitor: personRef.id };

  const send = async (method: "POST" | "DELETE") => {
    setBusy(true);
    setProblem(null);
    try {
      const res = await fetch("/api/admin/person/ban", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(method === "POST" && reason.trim() ? { ...key, reason: reason.trim() } : key) });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) return setProblem(json?.error ?? "That didn't work. Try again.");
      setAsking(false);
      setReason("");
      onDone();
    } catch {
      setProblem("Couldn't reach the server.");
    } finally {
      setBusy(false);
    }
  };

  if (banned) {
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <span className="text-[11.5px] text-rose-600">Banned {ago(since)}</span>
        <button type="button" onClick={() => void send("DELETE")} disabled={busy} className="inline-flex min-h-8 items-center gap-1 rounded-full border border-border/70 px-2.5 text-[12px] font-semibold disabled:opacity-50">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Undo2 className="h-3.5 w-3.5" aria-hidden />} Lift ban
        </button>
        {problem ? <span className="text-[11px] text-rose-600">{problem}</span> : null}
      </span>
    );
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {asking ? (
        <>
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} placeholder="Reason (optional)" aria-label="Reason for the ban" className="h-8 w-44 rounded-full border border-border/70 bg-background px-3 text-[12px]" />
          <button type="button" onClick={() => void send("POST")} disabled={busy} className="inline-flex min-h-8 items-center gap-1 rounded-full bg-rose-600 px-3 text-[12px] font-bold text-white disabled:opacity-50">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <Ban className="h-3.5 w-3.5" aria-hidden />}
            {isMember ? "Ban account & devices" : "Ban devices & IP"}
          </button>
          <button type="button" onClick={() => setAsking(false)} className="min-h-8 px-1 text-[12px] text-muted-foreground">Cancel</button>
        </>
      ) : (
        <button type="button" onClick={() => setAsking(true)} className="inline-flex min-h-8 items-center gap-1 rounded-full border border-rose-500/40 px-2.5 text-[12px] font-semibold text-rose-600">
          <Ban className="h-3.5 w-3.5" aria-hidden /> Ban
        </button>
      )}
      {problem ? <span className="text-[11px] text-rose-600">{problem}</span> : null}
    </span>
  );
}

/* ─────────────────────────────── bits ─────────────────────────────── */

function Avatar({ url, name }: { url: string | null; name: string }) {
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className="h-10 w-10 shrink-0 rounded-full object-cover" />
  ) : (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-secondary text-[14px] font-semibold text-muted-foreground">{(name.replace(/^@/, "").trim().charAt(0) || "?").toUpperCase()}</span>
  );
}

function Tag({ tone, children }: { tone: string; children: React.ReactNode }) {
  return <span className={cn("shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold", tone)}>{children}</span>;
}

function Fact({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="min-w-0 rounded-xl border border-border/50 bg-secondary/25 px-3 py-2">
      <dt className="text-[10.5px] uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className={cn("select-all break-words text-[13px] font-semibold", mono && "font-mono text-[12px]")}>{value}</dd>
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <h4 className="mb-2 text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{children}</h4>;
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-2xl bg-secondary/40 px-4 py-6 text-center text-[13px] text-muted-foreground">{children}</p>;
}

function Note({ children }: { children: React.ReactNode }) {
  return <p className="mb-3 mt-3 rounded-2xl bg-amber-500/10 px-4 py-3 text-xs text-amber-700 dark:text-amber-300">{children}</p>;
}
