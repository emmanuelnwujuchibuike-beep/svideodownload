"use client";

import { Globe2, Loader2, Plus, Trash2, UserCheck, UserPlus, UserRound } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { COUNTRY_CODES, countryName } from "@/lib/geo/countries";
import { LIMIT_MAX, NEW_ACCOUNT_DAYS_MAX, SOURCES_MAX, type AudienceLimits, type RegionLimits } from "@/lib/downloads/audience-limits";
import { cn } from "@/lib/utils";

/*
  Admin → Download limits and Admin → Batch limits (owner 2026-12-01: "make way admin can set batch and download limit
  for signed in or anonymous users separately, and regional users separately" — each its own tab).
  Both edit one record (/api/admin/audience-limits); each tab shows and saves only its own fields. Free visitors only —
  Pro and Business keep their plan limits. A country is matched by the DEVICE's location first, then the IP, so a VPN
  does not move anyone into another country's limits (lib/geo/limit-region.ts).
*/

interface View extends AudienceLimits {
  signedInDownloads: number;
  signedInBatches: number;
  signedInSources: number;
}

type Kind = "downloads" | "batches";

const num = (v: string): number | null => (v.trim() === "" ? null : Number.isInteger(Number(v)) && Number(v) >= 0 ? Number(v) : NaN);

function useLimits() {
  const [view, setView] = useState<View | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    const res = await fetch("/api/admin/audience-limits", { cache: "no-store" }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as View | null;
    if (!res?.ok || !j) return setFailed(true);
    setView(j);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  return { view, setView, failed };
}

const blankRegion = (country: string): RegionLimits => ({ country, anonymousDownloads: null, signedInDownloads: null, anonymousBatches: null, signedInBatches: null, anonymousSources: null, signedInSources: null, anonymousWeeklyDownloads: null, signedInWeeklyDownloads: null });

export function AudienceLimitsEditor({ kind }: { kind: Kind }) {
  const { view, setView, failed } = useLimits();
  const [draft, setDraft] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [adding, setAdding] = useState("");
  useEffect(() => {
    if (view) setDraft(view);
  }, [view]);

  if (failed) return <p className="text-sm text-muted-foreground">Couldn&apos;t load the limits. Try again in a moment.</p>;
  if (!draft) return <p className="text-sm text-muted-foreground">Loading…</p>;

  const set = (patch: Partial<View>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const setRegion = (country: string, patch: Partial<RegionLimits>) => set({ regions: draft.regions.map((r) => (r.country === country ? { ...r, ...patch } : r)) });
  const used = new Set(draft.regions.map((r) => r.country));

  const save = async () => {
    setBusy(true);
    setNote(null);
    const { signedInDownloads, signedInBatches, signedInSources, ...audience } = draft;
    const body = kind === "downloads" ? { audience, signedInDownloads } : { audience, signedInBatches, signedInSources };
    const res = await fetch("/api/admin/audience-limits", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { ok?: boolean; error?: string; view?: View } | null;
    setBusy(false);
    if (!res?.ok || !j?.ok || !j.view) return setNote({ ok: false, text: j?.error ?? "Couldn't save. Nothing changed." });
    setView(j.view);
    setNote({ ok: true, text: "Saved. In force within a minute." });
  };

  const isDl = kind === "downloads";
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {isDl
          ? "How many downloads a free visitor gets each day and each week (a link or a batch counts as one; a week starts Monday, UTC). Empty weekly box = no weekly limit. Pro and Business keep their own plan limits below."
          : "How many batch downloads a free visitor gets each day, and how many links each batch may hold. Pro and Business keep the batch settings below."}{" "}
        A visitor&apos;s country comes from their device&apos;s own location first, then their connection, so a VPN does not change it.
      </p>

      <div className="grid gap-3 sm:grid-cols-2">
        <Audience icon={<UserRound className="h-4 w-4" />} title="Anonymous visitors" hint={isDl ? "Not signed in. After this many, they must sign in." : "Not signed in. Empty = same as signed-in."}>
          {isDl ? (
            <>
              <NumberRow label="Downloads per day" value={draft.anonymousDownloads} max={LIMIT_MAX} onChange={(v) => set({ anonymousDownloads: v ?? 0 })} />
              <NumberRow label="Downloads per week" value={draft.anonymousWeeklyDownloads} max={LIMIT_MAX} optional placeholder="No limit" onChange={(v) => set({ anonymousWeeklyDownloads: v })} />
            </>
          ) : (
            <>
              <NumberRow label="Batches per day" value={draft.anonymousBatches} max={LIMIT_MAX} optional placeholder={String(draft.signedInBatches)} onChange={(v) => set({ anonymousBatches: v })} />
              <NumberRow label="Links per batch" value={draft.anonymousSources} max={SOURCES_MAX} optional placeholder={String(draft.signedInSources)} onChange={(v) => set({ anonymousSources: v })} />
            </>
          )}
        </Audience>
        <Audience icon={<UserCheck className="h-4 w-4" />} title="Signed-in free members" hint="Signed in, not on Pro or Business.">
          {isDl ? (
            <>
              <NumberRow label="Downloads per day" value={draft.signedInDownloads} max={LIMIT_MAX} onChange={(v) => set({ signedInDownloads: v ?? 0 })} />
              <NumberRow label="Downloads per week" value={draft.signedInWeeklyDownloads} max={LIMIT_MAX} optional placeholder="No limit" onChange={(v) => set({ signedInWeeklyDownloads: v })} />
            </>
          ) : (
            <>
              <NumberRow label="Batches per day" value={draft.signedInBatches} max={LIMIT_MAX} onChange={(v) => set({ signedInBatches: v ?? 0 })} />
              <NumberRow label="Links per batch" value={draft.signedInSources} max={SOURCES_MAX} min={1} onChange={(v) => set({ signedInSources: v ?? 1 })} />
            </>
          )}
        </Audience>
      </div>

      {isDl ? (
        <Audience
          icon={<UserPlus className="h-4 w-4" />}
          title="New accounts"
          hint="Signed-in free members whose account is younger than this. Taken from the account itself, so clearing the browser never resets it. Empty = the signed-in numbers."
        >
          <NumberRow label="Account younger than (days)" value={draft.newAccountDays} max={NEW_ACCOUNT_DAYS_MAX} min={1} onChange={(v) => set({ newAccountDays: v ?? 7 })} />
          <NumberRow label="Downloads per day" value={draft.newAccountDownloads} max={LIMIT_MAX} optional placeholder={String(draft.signedInDownloads)} onChange={(v) => set({ newAccountDownloads: v })} />
          <NumberRow label="Downloads per week" value={draft.newAccountWeeklyDownloads} max={LIMIT_MAX} optional placeholder={draft.signedInWeeklyDownloads === null ? "No limit" : String(draft.signedInWeeklyDownloads)} onChange={(v) => set({ newAccountWeeklyDownloads: v })} />
        </Audience>
      ) : null}

      <section className="rounded-2xl border border-border bg-card p-4">
        <h3 className="flex items-center gap-2 text-sm font-semibold">
          <Globe2 className="h-4 w-4 text-primary" aria-hidden /> By country
        </h3>
        <p className="mt-1 text-[12.5px] text-muted-foreground">A country listed here uses its own numbers. Leave a box empty to use the numbers above.</p>
        <div className="mt-3 space-y-2">
          {draft.regions.length === 0 ? <p className="text-[12.5px] text-muted-foreground">No countries yet.</p> : null}
          {draft.regions.map((r) => (
            <div key={r.country} className="rounded-xl border border-border/70 bg-secondary/20 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold">
                  {countryName(r.country)} <span className="font-normal text-muted-foreground">· {r.country}</span>
                </p>
                <button type="button" aria-label={`Remove ${countryName(r.country)}`} onClick={() => set({ regions: draft.regions.filter((x) => x.country !== r.country) })} className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary">
                  <Trash2 className="h-4 w-4" aria-hidden />
                </button>
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {isDl ? (
                  <>
                    <NumberRow label="Anonymous downloads / day" value={r.anonymousDownloads} max={LIMIT_MAX} optional placeholder={String(draft.anonymousDownloads)} onChange={(v) => setRegion(r.country, { anonymousDownloads: v })} />
                    <NumberRow label="Signed-in downloads / day" value={r.signedInDownloads} max={LIMIT_MAX} optional placeholder={String(draft.signedInDownloads)} onChange={(v) => setRegion(r.country, { signedInDownloads: v })} />
                    <NumberRow label="Anonymous downloads / week" value={r.anonymousWeeklyDownloads} max={LIMIT_MAX} optional placeholder={draft.anonymousWeeklyDownloads === null ? "No limit" : String(draft.anonymousWeeklyDownloads)} onChange={(v) => setRegion(r.country, { anonymousWeeklyDownloads: v })} />
                    <NumberRow label="Signed-in downloads / week" value={r.signedInWeeklyDownloads} max={LIMIT_MAX} optional placeholder={draft.signedInWeeklyDownloads === null ? "No limit" : String(draft.signedInWeeklyDownloads)} onChange={(v) => setRegion(r.country, { signedInWeeklyDownloads: v })} />
                  </>
                ) : (
                  <>
                    <NumberRow label="Anonymous batches / day" value={r.anonymousBatches} max={LIMIT_MAX} optional placeholder={String(draft.anonymousBatches ?? draft.signedInBatches)} onChange={(v) => setRegion(r.country, { anonymousBatches: v })} />
                    <NumberRow label="Signed-in batches / day" value={r.signedInBatches} max={LIMIT_MAX} optional placeholder={String(draft.signedInBatches)} onChange={(v) => setRegion(r.country, { signedInBatches: v })} />
                    <NumberRow label="Anonymous links / batch" value={r.anonymousSources} max={SOURCES_MAX} optional placeholder={String(draft.anonymousSources ?? draft.signedInSources)} onChange={(v) => setRegion(r.country, { anonymousSources: v })} />
                    <NumberRow label="Signed-in links / batch" value={r.signedInSources} max={SOURCES_MAX} optional placeholder={String(draft.signedInSources)} onChange={(v) => setRegion(r.country, { signedInSources: v })} />
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-3 flex gap-2">
          <select value={adding} onChange={(e) => setAdding(e.target.value)} aria-label="Country to add" className="h-10 min-w-0 flex-1 rounded-xl bg-background px-3 text-sm ring-1 ring-inset ring-border">
            <option value="">Choose a country…</option>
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
              set({ regions: [...draft.regions, blankRegion(adding)] });
              setAdding("");
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-border px-3 text-sm font-semibold disabled:opacity-40"
          >
            <Plus className="h-4 w-4" aria-hidden /> Add
          </button>
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" disabled={busy} onClick={() => void save()} className="inline-flex min-h-[2.5rem] items-center gap-2 rounded-xl bg-foreground px-4 text-sm font-semibold text-background disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Save {isDl ? "download" : "batch"} limits
        </button>
        {note ? <span role="status" className={cn("text-sm", note.ok ? "text-emerald-700 dark:text-emerald-300" : "text-rose-700 dark:text-rose-300")}>{note.text}</span> : null}
      </div>
    </div>
  );
}

function Audience({ icon, title, hint, children }: { icon: ReactNode; title: string; hint: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <h3 className="flex items-center gap-2 text-sm font-semibold">
        <span className="text-primary" aria-hidden>
          {icon}
        </span>
        {title}
      </h3>
      <p className="mt-1 text-[12.5px] text-muted-foreground">{hint}</p>
      <div className="mt-3 space-y-2">{children}</div>
    </section>
  );
}

function NumberRow({ label, value, max, min = 0, optional = false, placeholder, onChange }: { label: string; value: number | null; max: number; min?: number; optional?: boolean; placeholder?: string; onChange: (v: number | null) => void }) {
  const [text, setText] = useState(value === null ? "" : String(value));
  useEffect(() => {
    setText(value === null ? "" : String(value));
  }, [value]);
  const parsed = num(text);
  const invalid = (parsed === null && !optional) || (parsed !== null && (Number.isNaN(parsed) || parsed < min || parsed > max));
  return (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        value={text}
        placeholder={optional ? placeholder : undefined}
        aria-invalid={invalid}
        onChange={(e) => {
          setText(e.target.value);
          const v = num(e.target.value);
          if (v === null ? optional : !Number.isNaN(v) && v >= min && v <= max) onChange(v);
        }}
        className={cn("h-10 w-28 rounded-xl bg-background px-3 text-right text-sm tabular-nums outline-none ring-1 ring-inset focus:ring-2 focus:ring-primary", invalid ? "ring-rose-500" : "ring-border")}
      />
    </label>
  );
}
