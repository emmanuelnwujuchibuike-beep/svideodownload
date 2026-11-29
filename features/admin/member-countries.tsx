"use client";

import { ChevronDown, Globe2, Loader2, TrendingUp } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import { countryShares, UNKNOWN_COUNTRY, type CountryShare, type CountryWeek } from "@/lib/admin/member-countries";
import { cn } from "@/lib/utils";

import { adminJson } from "./live/use-admin-live";

/**
 * Where signed-in members are from (owner, 2026-11-28: "where signed in users are from by country, showing percentage
 * of the highest to lowest, and show the period of which country has the highest — in 7 days users may come from
 * Nigeria and the next 7 days users may come more from Ghana").
 *
 *   · THIS WINDOW — the roster the panel already holds (1h / 24h / 7d / 30d), split by each member's last recorded
 *     country, highest to lowest, with the share of members. No extra request.
 *   · WEEK BY WEEK — the leading country for each of the last 8 seven-day periods, its share and the runner-up, and
 *     where the lead changed hands. One aggregate read when the panel opens (migration 0330), never on the poll.
 */
const WEEKS = 8;
const SHOWN = 8;

const regionNames = (() => {
  try {
    return new Intl.DisplayNames(["en"], { type: "region" });
  } catch {
    return null;
  }
})();

function countryName(code: string): string {
  if (code === UNKNOWN_COUNTRY) return "Unknown";
  try {
    return regionNames?.of(code) ?? code;
  } catch {
    return code;
  }
}

function flag(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return "🌐";
  return String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

const dayMonth = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function periodLabel(w: CountryWeek): string {
  const when = w.weeksAgo === 0 ? "Last 7 days" : w.weeksAgo === 1 ? "The 7 days before" : `${w.weeksAgo} weeks back`;
  // the end date is the last full day inside the period
  return `${when} · ${dayMonth(w.from)} – ${dayMonth(new Date(new Date(w.to).getTime() - 1).toISOString())}`;
}

export function MemberCountries({ users, windowLabel }: { users: ReadonlyArray<{ country: string | null }>; windowLabel: string }) {
  const shares = useMemo(() => countryShares(users), [users]);
  const [all, setAll] = useState(false);
  const [weeks, setWeeks] = useState<CountryWeek[] | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    adminJson<{ weeks: CountryWeek[] | null }>(`/api/admin/people?countries=${WEEKS}`)
      .then((r) => live && setWeeks(r.weeks))
      .catch(() => live && setWeeks(null));
    return () => {
      live = false;
    };
  }, []);

  const leaders = useMemo(() => {
    if (!weeks) return null;
    const tally = new Map<string, number>();
    for (const w of weeks) {
      const top = w.countries[0];
      if (top) tally.set(top.country, (tally.get(top.country) ?? 0) + 1);
    }
    return [...tally.entries()].sort((a, b) => b[1] - a[1]);
  }, [weeks]);

  const visible = all ? shares : shares.slice(0, SHOWN);
  // which dropdown is open — one at a time, its details full width under the two buttons
  const [openPane, setOpenPane] = useState<"where" | "weeks" | null>(null);
  const toggle = (k: "where" | "weeks") => setOpenPane((v) => (v === k ? null : k));
  const lead = shares[0];
  const thisWeek = weeks?.[0]?.countries[0];

  return (
    <div className="mb-4">
      {/*
        Two dropdown buttons, left and right (owner, 2026-11-29: "put this section in the admin dashboard in a drop down
        button that shows the details" — "and this section should also be in a drop down button, left and the other
        section right"). Each shows its headline closed; the open one's details sit full width below the pair, where a
        list of countries has room (half a phone is too narrow for it).
      */}
      <div className="grid grid-cols-2 gap-2">
        <PaneButton
          open={openPane === "where"}
          onClick={() => toggle("where")}
          icon={<Globe2 className="h-4 w-4 shrink-0 text-primary" />}
          title="Where members are from"
          line={lead ? `${flag(lead.country)} ${countryName(lead.country)} ${lead.pct}%` : "No members in this window"}
        />
        <PaneButton
          open={openPane === "weeks"}
          onClick={() => toggle("weeks")}
          icon={<TrendingUp className="h-4 w-4 shrink-0 text-primary" />}
          title="Top country, week by week"
          line={thisWeek ? `This week: ${flag(thisWeek.country)} ${countryName(thisWeek.country)} ${thisWeek.pct}%` : weeks === undefined ? "Reading…" : "—"}
        />
      </div>

      {openPane === "where" ? (
        <div className="mt-2 rounded-2xl border border-border/60 p-4">
          <p className="mb-3 text-[11.5px] text-muted-foreground">
            {windowLabel} · each member counted once, by the country of their latest activity
          </p>
          {shares.length === 0 ? (
            <p className="rounded-xl bg-secondary/40 px-3 py-4 text-center text-xs text-muted-foreground">No members in this window.</p>
          ) : (
            <ol className="space-y-2">
              {visible.map((s, i) => (
                <CountryRow key={s.country} share={s} lead={i === 0} />
              ))}
            </ol>
          )}
          {shares.length > SHOWN ? (
            <button type="button" onClick={() => setAll((v) => !v)} className="mt-2 text-[12px] font-semibold text-primary">
              {all ? "Show fewer" : `Show all ${shares.length} countries`}
            </button>
          ) : null}
        </div>
      ) : null}

      {openPane === "weeks" ? (
        <div className="mt-2 rounded-2xl border border-border/60 p-4">
          <p className="mb-3 text-[11.5px] text-muted-foreground">
            The last {WEEKS} seven-day periods · share of signed-in members active that week
          </p>
          {weeks === undefined ? (
            <p className="flex items-center justify-center gap-2 rounded-xl bg-secondary/40 px-3 py-4 text-xs text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Reading the weeks…
            </p>
          ) : weeks === null ? (
            <p className="rounded-xl bg-secondary/40 px-3 py-4 text-center text-xs text-muted-foreground">
              The weekly history can&apos;t be read yet (database function from migration 0330).
            </p>
          ) : (
            <>
              {leaders && leaders.length > 0 ? (
                <p className="mb-3 rounded-xl bg-primary/[0.06] px-3 py-2 text-[12px] leading-relaxed">
                  {leaders
                    .map(([c, n]) => `${flag(c)} ${countryName(c)} led ${n} ${n === 1 ? "week" : "weeks"}`)
                    .join(" · ")}
                </p>
              ) : null}
              <ol className="space-y-2">
                {weeks.map((w, i) => {
                  const top = w.countries[0];
                  const next = w.countries[1];
                  const older = weeks[i + 1]?.countries[0];
                  const changed = !!top && !!older && older.country !== top.country;
                  return (
                    <li key={w.weeksAgo} className="rounded-xl bg-secondary/30 px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-medium text-muted-foreground">{periodLabel(w)}</span>
                        {changed ? (
                          <span className="shrink-0 rounded-full bg-amber-500/12 px-2 py-0.5 text-[10.5px] font-bold text-amber-700 dark:text-amber-300">
                            New leader
                          </span>
                        ) : null}
                      </div>
                      {top ? (
                        <p className="mt-1 text-[13.5px]">
                          <span className="font-semibold">
                            {flag(top.country)} {countryName(top.country)} {top.pct}%
                          </span>
                          <span className="text-muted-foreground">
                            {" "}
                            · {top.members} of {w.total}
                            {next ? ` · then ${flag(next.country)} ${countryName(next.country)} ${next.pct}%` : ""}
                          </span>
                        </p>
                      ) : (
                        <p className="mt-1 text-[12.5px] text-muted-foreground">No signed-in activity with a country that week.</p>
                      )}
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** One of the two dropdown buttons: its title, a one-line headline, and the chevron that turns when open. */
function PaneButton({ open, onClick, icon, title, line }: { open: boolean; onClick: () => void; icon: React.ReactNode; title: string; line: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={open}
      className={cn(
        "flex min-w-0 items-start gap-2 rounded-2xl border p-3 text-left transition-colors",
        open ? "border-primary/40 bg-primary/[0.05]" : "border-border/60 hover:bg-secondary/40",
      )}
    >
      <span className="mt-0.5">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] font-semibold leading-snug">{title}</span>
        <span className="mt-0.5 block truncate text-[11.5px] text-muted-foreground">{line}</span>
      </span>
      <ChevronDown aria-hidden className={cn("mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
    </button>
  );
}

function CountryRow({ share, lead }: { share: CountryShare; lead: boolean }) {
  return (
    <li>
      <div className="flex items-baseline justify-between gap-2 text-[13px]">
        <span className={cn("truncate", lead && "font-semibold")}>
          {flag(share.country)} {countryName(share.country)}
        </span>
        <span className="shrink-0 tabular-nums">
          <span className="font-semibold">{share.pct}%</span>
          <span className="text-muted-foreground"> · {share.members}</span>
        </span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-secondary/60">
        <div className={cn("h-full rounded-full", lead ? "bg-primary" : "bg-primary/40")} style={{ width: `${Math.max(2, share.pct)}%` }} />
      </div>
    </li>
  );
}
