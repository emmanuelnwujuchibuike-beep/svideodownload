"use client";

import { Globe2, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { COUNTRY_CODES, countryName } from "@/lib/geo/countries";
import { LIMIT_MAX, NEW_ACCOUNT_DAYS_MAX, SOURCES_MAX, type AudienceLimits, type RegionLimits } from "@/lib/downloads/audience-limits";

import { NumberBox, SaveBar, SettingsCard, SettingsTable, type NumberCell, type SettingsTableRow } from "./ui/settings-kit";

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

type Cell = NumberCell;
type Row = SettingsTableRow;

const COLUMNS: Record<Kind, [string, string]> = { downloads: ["Per day", "Per week"], batches: ["Multi-Links per day", "Links each"] };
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
          : "Free Multi-Link downloads per day, and how many links each Multi-Link may hold."}{" "}
        Set the default for all countries, then add a country only where it should differ.
      </p>

      <SettingsCard icon={<Globe2 />} title="All countries" subtitle="The default — every country you have not added below.">
        <SettingsTable columns={COLUMNS[kind]} rows={defaults} />
        {isDl ? (
          <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3 text-sm">
            <span className="text-muted-foreground">A new account is younger than (days)</span>
            <NumberBox cell={{ value: d.newAccountDays, set: (v) => set({ newAccountDays: v ?? 7 }), fallback: "7", max: NEW_ACCOUNT_DAYS_MAX, min: 1, optional: false }} label="New account age in days" />
          </div>
        ) : null}
      </SettingsCard>

      {d.regions.map((r) => (
        <SettingsCard
          icon={<Globe2 />}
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
          <SettingsTable columns={COLUMNS[kind]} rows={countryRows(r)} />
        </SettingsCard>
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

      <SaveBar busy={busy} onSave={() => void save()} label={`Save ${isDl ? "download" : "Multi-Link"} limits`} note={note} />
    </div>
  );
}
