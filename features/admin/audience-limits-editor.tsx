"use client";

import { Globe2, Loader2, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { COUNTRY_CODES, countryName } from "@/lib/geo/countries";
import { LIMIT_MAX, NEW_ACCOUNT_DAYS_MAX, SOURCES_MAX, type AudienceLimits, type RegionLimits } from "@/lib/downloads/audience-limits";
import { cn } from "@/lib/utils";

/*
  Admin → Download limits and Admin → Batch limits (owner 2026-12-01).

  ONE layout, read the same way everywhere ("I want to set a particular country, and all others use a particular limit"):
    · ALL COUNTRIES — the default table: a row per audience (anonymous, signed-in, new accounts), a column per limit.
    · A COUNTRY you add — the very same table, where an EMPTY box means "use the default" (the default shows in it, grey).
  Free visitors only; Pro and Business are below the table. The country is the device's own location first, then the
  connection, so a VPN does not move anyone (lib/geo/limit-region.ts). Both tabs edit one record and save only their half.
*/

interface View extends AudienceLimits {
  signedInDownloads: number;
  signedInBatches: number;
  signedInSources: number;
}
type Kind = "downloads" | "batches";

/** A cell: the value (null = empty), its default shown when empty, and its bounds. */
interface Cell {
  value: number | null;
  set: (v: number | null) => void;
  /** shown grey when empty; "No limit" for an empty weekly default */
  fallback: string;
  max: number;
  min?: number;
  /** false = the box may not be left empty (the defaults' required numbers) */
  optional: boolean;
}
interface Row {
  label: string;
  hint?: string;
  cells: [Cell, Cell];
}

const COLUMNS: Record<Kind, [string, string]> = { downloads: ["Per day", "Per week"], batches: ["Batches per day", "Links per batch"] };
const show = (v: number | null, none = "No limit") => (v === null ? none : String(v));

const blankRegion = (country: string): RegionLimits => ({
  country,
  anonymousDownloads: null,
  signedInDownloads: null,
  anonymousBatches: null,
  signedInBatches: null,
  anonymousSources: null,
  signedInSources: null,
  anonymousWeeklyDownloads: null,
  signedInWeeklyDownloads: null,
  newAccountDownloads: null,
  newAccountWeeklyDownloads: null,
});

/** `initial`: a preview / test copy — no request is made. */
export function AudienceLimitsEditor({ kind, initial }: { kind: Kind; initial?: View }) {
  const [draft, setDraft] = useState<View | null>(initial ?? null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [adding, setAdding] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/audience-limits", { cache: "no-store" }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as View | null;
    if (!res?.ok || !j) return setFailed(true);
    setDraft(j);
  }, []);
  useEffect(() => {
    if (!initial) void load();
  }, [load, initial]);

  if (failed) return <p className="text-sm text-muted-foreground">Couldn&apos;t load the limits. Try again in a moment.</p>;
  if (!draft) return <p className="text-sm text-muted-foreground">Loading…</p>;

  const set = (patch: Partial<View>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const setRegion = (country: string, patch: Partial<RegionLimits>) => set({ regions: draft.regions.map((r) => (r.country === country ? { ...r, ...patch } : r)) });
  const isDl = kind === "downloads";
  const d = draft;

  // ── the default table ──
  const anonBatches = d.anonymousBatches ?? d.signedInBatches;
  const anonSources = d.anonymousSources ?? d.signedInSources;
  const newDay = d.newAccountDownloads ?? d.signedInDownloads;
  const newWeek = d.newAccountWeeklyDownloads ?? d.signedInWeeklyDownloads;
  const defaults: Row[] = isDl
    ? [
        {
          label: "Anonymous visitors",
          hint: "Not signed in. After this, they must sign in.",
          cells: [
            { value: d.anonymousDownloads, set: (v) => set({ anonymousDownloads: v ?? 0 }), fallback: "0", max: LIMIT_MAX, optional: false },
            { value: d.anonymousWeeklyDownloads, set: (v) => set({ anonymousWeeklyDownloads: v }), fallback: "No limit", max: LIMIT_MAX, optional: true },
          ],
        },
        {
          label: "Signed-in members",
          hint: "Free accounts.",
          cells: [
            { value: d.signedInDownloads, set: (v) => set({ signedInDownloads: v ?? 0 }), fallback: "0", max: LIMIT_MAX, optional: false },
            { value: d.signedInWeeklyDownloads, set: (v) => set({ signedInWeeklyDownloads: v }), fallback: "No limit", max: LIMIT_MAX, optional: true },
          ],
        },
        {
          label: "New accounts",
          hint: `Younger than ${d.newAccountDays} ${d.newAccountDays === 1 ? "day" : "days"}. Empty = same as signed-in.`,
          cells: [
            { value: d.newAccountDownloads, set: (v) => set({ newAccountDownloads: v }), fallback: String(d.signedInDownloads), max: LIMIT_MAX, optional: true },
            { value: d.newAccountWeeklyDownloads, set: (v) => set({ newAccountWeeklyDownloads: v }), fallback: show(d.signedInWeeklyDownloads), max: LIMIT_MAX, optional: true },
          ],
        },
      ]
    : [
        {
          label: "Anonymous visitors",
          hint: "Not signed in. Empty = same as signed-in.",
          cells: [
            { value: d.anonymousBatches, set: (v) => set({ anonymousBatches: v }), fallback: String(d.signedInBatches), max: LIMIT_MAX, optional: true },
            { value: d.anonymousSources, set: (v) => set({ anonymousSources: v }), fallback: String(d.signedInSources), max: SOURCES_MAX, optional: true },
          ],
        },
        {
          label: "Signed-in members",
          hint: "Free accounts.",
          cells: [
            { value: d.signedInBatches, set: (v) => set({ signedInBatches: v ?? 0 }), fallback: "0", max: LIMIT_MAX, optional: false },
            { value: d.signedInSources, set: (v) => set({ signedInSources: v ?? 1 }), fallback: "1", max: SOURCES_MAX, min: 1, optional: false },
          ],
        },
      ];

  // ── a country's table: every box optional, its default shown grey ──
  const countryRows = (r: RegionLimits): Row[] =>
    isDl
      ? [
          {
            label: "Anonymous visitors",
            cells: [
              { value: r.anonymousDownloads, set: (v) => setRegion(r.country, { anonymousDownloads: v }), fallback: String(d.anonymousDownloads), max: LIMIT_MAX, optional: true },
              { value: r.anonymousWeeklyDownloads, set: (v) => setRegion(r.country, { anonymousWeeklyDownloads: v }), fallback: show(d.anonymousWeeklyDownloads), max: LIMIT_MAX, optional: true },
            ],
          },
          {
            label: "Signed-in members",
            cells: [
              { value: r.signedInDownloads, set: (v) => setRegion(r.country, { signedInDownloads: v }), fallback: String(d.signedInDownloads), max: LIMIT_MAX, optional: true },
              { value: r.signedInWeeklyDownloads, set: (v) => setRegion(r.country, { signedInWeeklyDownloads: v }), fallback: show(d.signedInWeeklyDownloads), max: LIMIT_MAX, optional: true },
            ],
          },
          {
            label: "New accounts",
            cells: [
              { value: r.newAccountDownloads, set: (v) => setRegion(r.country, { newAccountDownloads: v }), fallback: String(newDay), max: LIMIT_MAX, optional: true },
              { value: r.newAccountWeeklyDownloads, set: (v) => setRegion(r.country, { newAccountWeeklyDownloads: v }), fallback: show(newWeek), max: LIMIT_MAX, optional: true },
            ],
          },
        ]
      : [
          {
            label: "Anonymous visitors",
            cells: [
              { value: r.anonymousBatches, set: (v) => setRegion(r.country, { anonymousBatches: v }), fallback: String(anonBatches), max: LIMIT_MAX, optional: true },
              { value: r.anonymousSources, set: (v) => setRegion(r.country, { anonymousSources: v }), fallback: String(anonSources), max: SOURCES_MAX, optional: true },
            ],
          },
          {
            label: "Signed-in members",
            cells: [
              { value: r.signedInBatches, set: (v) => setRegion(r.country, { signedInBatches: v }), fallback: String(d.signedInBatches), max: LIMIT_MAX, optional: true },
              { value: r.signedInSources, set: (v) => setRegion(r.country, { signedInSources: v }), fallback: String(d.signedInSources), max: SOURCES_MAX, optional: true },
            ],
          },
        ];

  const used = new Set(d.regions.map((r) => r.country));
  const save = async () => {
    setBusy(true);
    setNote(null);
    const { signedInDownloads, signedInBatches, signedInSources, ...audience } = d;
    const body = isDl ? { audience, signedInDownloads } : { audience, signedInBatches, signedInSources };
    const res = await fetch("/api/admin/audience-limits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { ok?: boolean; error?: string; view?: View } | null;
    setBusy(false);
    if (!res?.ok || !j?.ok || !j.view) return setNote({ ok: false, text: j?.error ?? "Couldn't save. Nothing changed." });
    setDraft(j.view);
    setNote({ ok: true, text: "Saved. In force within a minute." });
  };

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        {isDl
          ? "Free downloads per day and per week. A link or a batch counts as one; a week starts Monday (UTC)."
          : "Free batch downloads per day, and how many links each batch may hold."}{" "}
        Set the default for all countries, then add a country only where it should differ.
      </p>

      <Card title="All countries" subtitle="The default — every country you have not added below.">
        <LimitTable columns={COLUMNS[kind]} rows={defaults} />
        {isDl ? (
          <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3 text-sm">
            <span className="text-muted-foreground">A new account is younger than (days)</span>
            <NumberBox cell={{ value: d.newAccountDays, set: (v) => set({ newAccountDays: v ?? 7 }), fallback: "7", max: NEW_ACCOUNT_DAYS_MAX, min: 1, optional: false }} label="New account age in days" />
          </div>
        ) : null}
      </Card>

      {d.regions.map((r) => (
        <Card
          key={r.country}
          title={countryName(r.country)}
          subtitle="Empty boxes use the All countries default (shown in grey)."
          action={
            <button
              type="button"
              aria-label={`Remove ${countryName(r.country)}`}
              onClick={() => set({ regions: d.regions.filter((x) => x.country !== r.country) })}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-semibold text-muted-foreground hover:bg-secondary"
            >
              <Trash2 className="h-4 w-4" aria-hidden /> Remove
            </button>
          }
        >
          <LimitTable columns={COLUMNS[kind]} rows={countryRows(r)} />
        </Card>
      ))}

      <div className="flex gap-2">
        <label className="sr-only" htmlFor={`add-country-${kind}`}>
          Country to add
        </label>
        <select id={`add-country-${kind}`} value={adding} onChange={(e) => setAdding(e.target.value)} className="h-11 min-w-0 flex-1 rounded-xl bg-background px-3 text-sm ring-1 ring-inset ring-border">
          <option value="">Add a country with its own limits…</option>
          {COUNTRY_CODES.filter((c) => !used.has(c))
            .map((c) => [c, countryName(c)] as const)
            .sort((a, b) => a[1].localeCompare(b[1]))
            .map(([c, name]) => (
              <option key={c} value={c}>
                {name}
              </option>
            ))}
        </select>
        <button
          type="button"
          disabled={!adding}
          onClick={() => {
            set({ regions: [...d.regions, blankRegion(adding)] });
            setAdding("");
          }}
          className="inline-flex h-11 items-center gap-1.5 rounded-xl border border-border px-4 text-sm font-semibold disabled:opacity-40"
        >
          <Plus className="h-4 w-4" aria-hidden /> Add
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
        <button type="button" disabled={busy} onClick={() => void save()} className="inline-flex min-h-[2.75rem] items-center gap-2 rounded-xl bg-foreground px-5 text-sm font-semibold text-background disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Save {isDl ? "download" : "batch"} limits
        </button>
        {note ? (
          <span role="status" className={cn("text-sm", note.ok ? "text-emerald-700 dark:text-emerald-300" : "text-rose-700 dark:text-rose-300")}>
            {note.text}
          </span>
        ) : null}
      </div>
    </div>
  );
}

function Card({ title, subtitle, action, children }: { title: string; subtitle: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-[15px] font-semibold">
            <Globe2 className="h-4 w-4 shrink-0 text-primary" aria-hidden /> {title}
          </h3>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">{subtitle}</p>
        </div>
        {action}
      </div>
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** The table: a header row of the two limits, then one row per audience. Same grid in every card. */
function LimitTable({ columns, rows }: { columns: [string, string]; rows: Row[] }) {
  return (
    <div role="table" className="text-sm">
      <div role="row" className="grid grid-cols-[minmax(0,1fr)_6.5rem_6.5rem] gap-2 pb-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-muted-foreground sm:grid-cols-[minmax(0,1fr)_8rem_8rem]">
        <span role="columnheader">Who</span>
        <span role="columnheader" className="text-right">
          {columns[0]}
        </span>
        <span role="columnheader" className="text-right">
          {columns[1]}
        </span>
      </div>
      {rows.map((row) => (
        <div role="row" key={row.label} className="grid grid-cols-[minmax(0,1fr)_6.5rem_6.5rem] items-center gap-2 border-t border-border/70 py-2 sm:grid-cols-[minmax(0,1fr)_8rem_8rem]">
          <span role="rowheader" className="min-w-0">
            <span className="block font-medium">{row.label}</span>
            {row.hint ? <span className="block text-[11.5px] leading-snug text-muted-foreground">{row.hint}</span> : null}
          </span>
          <NumberBox cell={row.cells[0]} label={`${row.label}: ${columns[0]}`} />
          <NumberBox cell={row.cells[1]} label={`${row.label}: ${columns[1]}`} />
        </div>
      ))}
    </div>
  );
}

function NumberBox({ cell, label }: { cell: Cell; label: string }) {
  const { value, set, fallback, max, min = 0, optional } = cell;
  const [text, setText] = useState(value === null ? "" : String(value));
  useEffect(() => {
    setText(value === null ? "" : String(value));
  }, [value]);
  const parsed = text.trim() === "" ? null : Number(text);
  const invalid = parsed === null ? !optional : !Number.isInteger(parsed) || parsed < min || parsed > max;
  return (
    <input
      role="cell"
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      step={1}
      value={text}
      placeholder={fallback}
      aria-label={label}
      aria-invalid={invalid}
      onChange={(e) => {
        setText(e.target.value);
        const v = e.target.value.trim() === "" ? null : Number(e.target.value);
        if (v === null ? optional : Number.isInteger(v) && v >= min && v <= max) set(v);
      }}
      className={cn(
        "h-10 w-full rounded-xl bg-background px-3 text-right text-sm tabular-nums outline-none ring-1 ring-inset placeholder:text-muted-foreground/60 focus:ring-2 focus:ring-primary",
        invalid ? "ring-rose-500" : "ring-border",
      )}
    />
  );
}
