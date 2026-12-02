"use client";

import { ChevronRight, Loader2, Search, Users } from "lucide-react";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";

import type { MemberHit, SignedInRoster, SignedInUser } from "@/lib/admin/people";
import { adminJson, useAdminLive } from "./live/use-admin-live";
import { MemberCountries } from "./member-countries";
import { useFeatureStream } from "./live/use-feature-stream";
import { cn, formatCompactNumber } from "@/lib/utils";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  SIGNED-IN MEMBERS, AND WHAT EACH ONE IS DOING
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-09-27: "Make a place in admin dashboard where I can see all
 * signed in users and detailed activities. But all shouldn't poll at once,
 * only each section should poll when I click on it and when I enter another
 * section the previous should stop polling."
 *
 * ── It polls only while it is the section on screen ─────────────────────────
 *
 * That is free here rather than something this file implements: `useAdminLive`
 * reads `useAdminPanelVisible()` and unsubscribes the moment its panel is
 * hidden, and `AdminSubsections` provides that context per sub-tab. So opening
 * another section stops this one, and nothing else starts.
 *
 * The member detail is deliberately NOT on the scheduler. It is fetched once
 * when a row is opened and again only if the operator asks — a drill-down
 * nobody is watching change does not need a request a minute.
 *
 * ── 🔴 THE LABEL IS THE HONEST ONE ──────────────────────────────────────────
 *
 * There is no session table in this database (probed: `user_sessions`,
 * `sessions`, `presence`, `user_presence` all 404), and Supabase's own
 * `auth.sessions` is not exposed. "Signed in" therefore means *seen active
 * while carrying a session*, and the header says so in as many words. A screen
 * that said "online now" would be read as presence and would be wrong for
 * everyone who closed a tab.
 */

// the person sheet loads only when a row is opened (2026-11-27)
const PersonDetail = dynamic(() => import("./person-detail").then((m) => m.PersonDetail), { ssr: false });

const WINDOWS = [
  { hours: 1, label: "1h" },
  { hours: 24, label: "24h" },
  { hours: 24 * 7, label: "7d" },
  { hours: 24 * 30, label: "30d" },
] as const;

function ago(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 60_000) return "just now";
  const m = Math.floor(ms / 60_000);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

/** Within five minutes of their last event — as close to "here now" as this data can honestly get. */
function isLive(iso: string): boolean {
  return Date.now() - new Date(iso).getTime() < 5 * 60_000;
}

const FEATURE_TONE: Record<string, string> = {
  traffic: "bg-slate-500/12 text-slate-600 dark:text-slate-300",
  downloads: "bg-sky-500/12 text-sky-600 dark:text-sky-300",
  ai: "bg-violet-500/12 text-violet-600 dark:text-violet-300",
  ads: "bg-amber-500/12 text-amber-600 dark:text-amber-300",
  pwa: "bg-emerald-500/12 text-emerald-600 dark:text-emerald-300",
  perf: "bg-rose-500/12 text-rose-600 dark:text-rose-300",
};

export function SignedInUsers() {
  const [hours, setHours] = useState<number>(24);
  // the one person whose detail is open — from the roster or from a search
  const [open, setOpen] = useState<{ userId: string; displayName: string | null; handle: string | null; avatarUrl: string | null } | null>(null);
  /*
    🔴 FIND ANY MEMBER (owner, 2026-12-02: "make admin able to search users by name or email in the signed-in users section, so I
    can find a user among many"). Typing filters the roster at once (name, @handle, email); after a pause it also searches EVERY
    account — someone not active in this window is found too. One request per pause, never per keystroke, never polled.
  */
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<MemberHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setHits(null);
      return;
    }
    let alive = true;
    const t = window.setTimeout(() => {
      setSearching(true);
      void adminJson<{ users: MemberHit[] }>(`/api/admin/people?search=${encodeURIComponent(q)}`)
        .then((d) => alive && setHits(d.users))
        .catch(() => alive && setHits([]))
        .finally(() => alive && setSearching(false));
    }, 350);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [query]);

  const { data, error } = useAdminLive<SignedInRoster>({
    key: `admin:people:${hours}`,
    // "stats", not "live": this is a roster of who has been about, and a
    // 60-second refresh is the band the cost rules put dashboard statistics in.
    tier: "stats",
    fetcher: useCallback(() => adminJson<SignedInRoster>(`/api/admin/people?hours=${hours}`), [hours]),
    // Nothing new to show ⇒ the scheduler is allowed to stretch the interval.
    quiet: useCallback((v: SignedInRoster) => v.users.length === 0, []),
  });

  /*
    ── THE PER-SECTION REALTIME STREAM (owner, 2026-09-27) ───────────────────
    "Admin → Users should subscribe only to relevant user events … when the
    admin leaves that section, immediately unsubscribe."

    Used as a FRESHNESS SIGNAL, not as a second list. The roster is an
    aggregate — sessions counted, features tallied, profiles joined — and
    folding raw inserts into it client-side would produce a second, subtly
    different answer to the same question. So the stream only says "something
    happened since you looked", and the 60s refresh remains the one source of
    the numbers.

    It unsubscribes with the panel, because `useFeatureStream` reads the same
    visibility context `useAdminLive` does.
  */
  const { events: liveEvents, connected } = useFeatureStream("traffic", { limit: 40 });
  const [seenAt, setSeenAt] = useState<number>(() => Date.now());
  useEffect(() => {
    // Each refresh of the roster is the moment it was last accurate.
    if (data) setSeenAt(Date.now());
  }, [data]);
  const sinceRefresh = liveEvents.filter((e) => new Date(e.at).getTime() > seenAt).length;

  const allUsers = data?.users ?? [];
  const liveNow = allUsers.filter((u) => isLive(u.lastSeen)).length;
  const needle = query.trim().replace(/^@/, "").toLowerCase();
  const matches = (u: { displayName: string | null; handle: string | null; email: string | null }) =>
    !needle || [u.displayName, u.handle, u.email].some((x) => x?.toLowerCase().includes(needle));
  const users = needle ? allUsers.filter(matches) : allUsers;
  // accounts the search found that are not already in the list above
  const others = (hits ?? []).filter((h) => !users.some((u) => u.userId === h.userId));

  return (
    <section className="mt-6 overflow-hidden rounded-2xl border border-border bg-card p-4">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 font-semibold text-[15px]">
          <Users className="h-4 w-4 text-primary" /> Signed-in members
        </h2>
        <div className="flex items-center gap-2">
        {connected ? (
          <span className="flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11.5px] font-semibold text-emerald-600 dark:text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            {sinceRefresh > 0 ? `${sinceRefresh} new` : "Live"}
          </span>
        ) : null}
        <div className="flex gap-1 rounded-full bg-secondary/50 p-1">
          {WINDOWS.map((w) => (
            <button
              key={w.hours}
              type="button"
              onClick={() => setHours(w.hours)}
              className={cn(
                "rounded-full px-3 py-1 text-[12.5px] font-semibold transition-colors",
                hours === w.hours ? "bg-card shadow-sm" : "text-muted-foreground",
              )}
            >
              {w.label}
            </button>
          ))}
        </div>
        </div>
      </div>

      {/*
        🔴 The definition, on the screen rather than in a comment. This counts
        members seen ACTIVE while signed in. It is not presence: there is no
        session table to read, and a number labelled "online" would be believed.
      */}
      <p className="mb-5 text-xs leading-relaxed text-muted-foreground">
        Members whose browser recorded activity while signed in. This is not a presence list — someone who has closed
        the app still appears until their last activity leaves the window, and a member who signed in and did nothing
        never appears at all.
      </p>

      <div className="relative mb-4">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value.slice(0, 80))}
          placeholder="Search members by name, @handle or email"
          aria-label="Search members by name, handle or email"
          className="h-11 w-full rounded-xl bg-background pl-9 pr-10 text-sm outline-none ring-1 ring-inset ring-border focus:ring-2 focus:ring-primary"
        />
        {searching ? <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden /> : null}
      </div>

      {needle.length >= 2 ? (
        <div className="mb-4">
          <p className="mb-2 text-xs font-semibold text-muted-foreground">
            {hits === null ? "Searching every account…" : others.length ? `Other accounts matching "${query.trim()}"` : users.length ? "Everyone matching is in the list below." : `No account matches "${query.trim()}".`}
          </p>
          {others.length ? (
            <ul className="-mx-6 divide-y divide-border/60 border-y border-border/60">
              {others.map((h) => (
                <li key={h.userId}>
                  <button type="button" onClick={() => setOpen(h)} className="flex w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-secondary/40">
                    <Avatar user={h} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[14px] font-semibold">{h.displayName || (h.handle ? `@${h.handle}` : "Member")}</span>
                        {h.isAdmin ? <Tag tone="bg-primary/12 text-primary">Admin</Tag> : null}
                        {h.isSuspended ? <Tag tone="bg-red-500/12 text-red-600">Suspended</Tag> : null}
                        {h.isHidden ? <Tag tone="bg-amber-500/12 text-amber-600">Hidden</Tag> : null}
                      </div>
                      {h.email ? <p className="truncate text-[12px] font-medium text-foreground/80">{h.email}</p> : null}
                      <p className="truncate text-[12px] text-muted-foreground">
                        {h.handle ? `@${h.handle} · ` : ""}not active in this window{h.joinedAt ? ` · joined ${new Date(h.joinedAt).toLocaleDateString()}` : ""}
                      </p>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {data?.partial ? (
        <p className="mb-4 rounded-2xl bg-amber-500/10 px-4 py-3 text-xs text-amber-700 dark:text-amber-300">
          This window held more activity than one read returns, so the list below is partial. Narrow the window for a
          complete answer.
        </p>
      ) : null}

      {error && !data ? (
        <p className="rounded-2xl bg-secondary/40 px-4 py-6 text-center text-sm text-muted-foreground">
          Could not read the roster just now. It will retry.
        </p>
      ) : null}

      {!data && !error ? (
        <p className="flex items-center justify-center gap-2 rounded-2xl bg-secondary/40 px-4 py-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Reading activity…
        </p>
      ) : null}

      {data ? (
        <>
          <div className="mb-4 grid grid-cols-3 gap-3">
            <Mini label="Active in window" value={formatCompactNumber(allUsers.length)} />
            <Mini label="Active in last 5 min" value={formatCompactNumber(liveNow)} />
            <Mini label="Member accounts" value={formatCompactNumber(data.totalMembers)} />
          </div>

          {/* where they are from — this window, and which country led each week (owner, 2026-11-28) */}
          <MemberCountries users={allUsers} windowLabel={`Last ${WINDOWS.find((w) => w.hours === hours)?.label ?? `${hours}h`}`} />

          {users.length === 0 ? (
            <p className="rounded-2xl bg-secondary/40 px-4 py-6 text-center text-sm text-muted-foreground">
              {needle ? "Nobody active in this window matches the search." : "No signed-in activity in this window."}
            </p>
          ) : (
            // full width to the card's edges (owner, 2026-11-29: "the section below that is without a drop down button
            // should be full width to the edges") — out past the panel's 24 px padding, a rule above and below
            <ul className="-mx-6 divide-y divide-border/60 border-y border-border/60">
              {users.map((u) => (
                <li key={u.userId}>
                  <button
                    type="button"
                    onClick={() => setOpen(u)}
                    className="flex w-full items-center gap-3 px-3 py-3 text-left transition-colors hover:bg-secondary/40"
                  >
                    <Avatar user={u} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate text-[14px] font-semibold">
                          {u.displayName || (u.handle ? `@${u.handle}` : "Member")}
                        </span>
                        {isLive(u.lastSeen) ? (
                          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" aria-label="active now" />
                        ) : null}
                        {u.isAdmin ? <Tag tone="bg-primary/12 text-primary">Admin</Tag> : null}
                        {u.isSuspended ? <Tag tone="bg-red-500/12 text-red-600">Suspended</Tag> : null}
                        {u.isHidden ? <Tag tone="bg-amber-500/12 text-amber-600">Hidden</Tag> : null}
                      </div>
                      {/* the member's email, so the admin knows who it is (owner, 2026-11-28) */}
                      {u.email ? <p className="truncate text-[12px] font-medium text-foreground/80">{u.email}</p> : null}
                      <p className="truncate text-[12px] text-muted-foreground">
                        {ago(u.lastSeen)} · {u.events} events · {u.sessions} session{u.sessions === 1 ? "" : "s"}
                        {u.downloads > 0 ? ` · ${u.downloads} download${u.downloads === 1 ? "" : "s"}` : ""}
                        {u.lastPath ? ` · ${u.lastPath}` : ""}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {u.features.slice(0, 4).map((f) => (
                          <span
                            key={f.feature}
                            className={cn(
                              "rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold",
                              FEATURE_TONE[f.feature] ?? "bg-secondary text-muted-foreground",
                            )}
                          >
                            {f.feature} {f.count}
                          </span>
                        ))}
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : null}

      {/*
        One person, in full — devices, IP addresses, network, visits and how long, pages and what was done on each,
        and the ban (owner, 2026-11-27). The same sheet Live activity -> Visitors opens for anonymous visitors.
      */}
      {open ? (
        <PersonDetail
          personRef={{ kind: "user", id: open.userId }}
          title={open.displayName || (open.handle ? `@${open.handle}` : "Member")}
          avatarUrl={open.avatarUrl}
          onClose={() => setOpen(null)}
        />
      ) : null}
    </section>
  );
}

function Avatar({ user }: { user: Pick<SignedInUser, "displayName" | "handle" | "avatarUrl"> }) {
  const initial = (user.displayName || user.handle || "?").trim().charAt(0).toUpperCase();
  return user.avatarUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={user.avatarUrl} alt="" className="h-9 w-9 shrink-0 rounded-full object-cover" />
  ) : (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-secondary text-[13px] font-semibold text-muted-foreground">
      {initial}
    </span>
  );
}

function Tag({ tone, children }: { tone: string; children: React.ReactNode }) {
  return <span className={cn("shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold", tone)}>{children}</span>;
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-border/60 bg-secondary/25 p-3">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="text-lg font-bold tracking-tight">{value}</p>
    </div>
  );
}

