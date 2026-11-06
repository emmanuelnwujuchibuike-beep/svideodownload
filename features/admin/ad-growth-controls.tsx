"use client";

import { useEffect, useState } from "react";

import { Label, Row, Section, TextInput } from "./ad-growth-ui";

type Settings = { trial_enabled: boolean; trial_credit_minor: number; referral_enabled: boolean; referral_commission_bp: number; referral_window_days: number; referral_hold_days: number };
type Study = { id?: string; business_name: string; headline: string; body: string; result_label: string | null; image_url: string | null; link_url: string | null; sort_order?: number; published?: boolean };
type State = { settings: Settings | null; caseStudies: Study[]; house: { slot: string; impressions: number; clicks: number }[]; trials: { used: number; flagged: number } };

const BLANK: Study = { business_name: "", headline: "", body: "", result_label: "", image_url: "", link_url: "", published: false };
const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/**
 * Admin → Ads → Self-serve rules: the free trial, the creator commission, case studies and house ad counts (migration 0325).
 * Read when this tab opens and after a save, never on a timer. Slot prices and ad approvals have their own screens.
 */
export function AdGrowthControls() {
  const [s, setS] = useState<State | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [draft, setDraft] = useState<Study>(BLANK);

  const load = () =>
    fetch("/api/admin/ads/growth", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<State>) : Promise.reject(new Error(String(r.status)))))
      .then(setS)
      .catch(() => setFailed(true));
  useEffect(() => {
    void load();
  }, []);

  const send = async (method: string, url: string, body: unknown, ok: string) => {
    setBusy(true);
    setNote(null);
    const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: body === null ? undefined : JSON.stringify(body) }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const e = (await res?.json().catch(() => null)) as { error?: string } | null;
      setNote({ ok: false, text: e?.error ?? "Couldn't save that. Nothing changed." });
      return false;
    }
    setNote({ ok: true, text: ok });
    await load();
    return true;
  };
  const save = (patch: Partial<Settings>, label: string) => send("PATCH", "/api/admin/ads/growth", { settings: patch }, `Saved: ${label}.`);

  if (failed) return <p className="text-sm text-muted-foreground">Couldn&apos;t load these settings.</p>;
  if (!s) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (!s.settings) return <p className="text-sm text-muted-foreground">These settings arrive with migration 0325.</p>;
  const g = s.settings;

  const clean = (x: string | null | undefined) => (x && x.trim() ? x.trim() : null);
  const saveStudy = async () => {
    const ok = await send("POST", "/api/admin/ads/growth", { ...(draft.id ? { id: draft.id } : {}), business_name: draft.business_name, headline: draft.headline, body: draft.body, result_label: clean(draft.result_label), image_url: clean(draft.image_url), link_url: clean(draft.link_url), published: !!draft.published }, "Case study saved.");
    if (ok) setDraft(BLANK);
  };

  return (
    <div className="mt-6 space-y-5">
      {note ? <p role="status" className={note.ok ? "text-sm text-emerald-700 dark:text-emerald-300" : "text-sm text-rose-700 dark:text-rose-300"}>{note.text}</p> : null}

      <Section title="First-campaign trial" hint={`A one-time credit for new advertisers with a verified email. Campaigns using it wait for your approval in Campaigns. Used so far: ${s.trials.used}. Flagged as a duplicate device: ${s.trials.flagged}.`}>
        <Row label="Offer the trial">
          <input type="checkbox" className="h-5 w-5" checked={g.trial_enabled} disabled={busy} onChange={(e) => void save({ trial_enabled: e.target.checked }, "trial")} />
        </Row>
        <Row label="Credit (USD)">
          <NumberBox key={g.trial_credit_minor} value={g.trial_credit_minor / 100} step={0.01} max={1000} disabled={busy} onSave={(v) => void save({ trial_credit_minor: Math.round(v * 100) }, `credit ${usd(Math.round(v * 100))}`)} />
        </Row>
      </Section>

      <Section title="Creator referrals" hint="Creators earn this share of what a business they referred really pays. The free trial credit never counts. Paid into their Exclusive balance after the hold, and reversed on a refund or chargeback.">
        <Row label="Run the programme">
          <input type="checkbox" className="h-5 w-5" checked={g.referral_enabled} disabled={busy} onChange={(e) => void save({ referral_enabled: e.target.checked }, "referrals")} />
        </Row>
        <Row label="Commission (%)">
          <NumberBox key={g.referral_commission_bp} value={g.referral_commission_bp / 100} step={0.5} max={50} disabled={busy} onSave={(v) => void save({ referral_commission_bp: Math.round(v * 100) }, `commission ${v}%`)} />
        </Row>
        <Row label="Earning window (days)">
          <NumberBox key={g.referral_window_days} value={g.referral_window_days} step={1} min={1} max={730} disabled={busy} onSave={(v) => void save({ referral_window_days: Math.round(v) }, `window ${v} days`)} />
        </Row>
        <Row label="Hold before paying (days)">
          <NumberBox key={g.referral_hold_days} value={g.referral_hold_days} step={1} max={180} disabled={busy} onSave={(v) => void save({ referral_hold_days: Math.round(v) }, `hold ${v} days`)} />
        </Row>
      </Section>

      <Section title="Case studies" hint="Shown on the Advertise page once at least one is published. Only publish real results you have the business's permission to share.">
        {s.caseStudies.length ? (
          <ul className="divide-y divide-border/60">
            {s.caseStudies.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <span className="min-w-0 text-sm">
                  <span className="font-medium">{c.business_name}</span> <span className="text-muted-foreground">{c.published ? "· Published" : "· Draft"}</span>
                </span>
                <span className="flex gap-2">
                  <button type="button" disabled={busy} className="min-h-[2.5rem] text-[13px] font-semibold text-indigo-700 dark:text-indigo-300" onClick={() => setDraft({ ...c })}>Edit</button>
                  <button type="button" disabled={busy} className="min-h-[2.5rem] text-[13px] font-semibold text-rose-700 dark:text-rose-300" onClick={() => { if (window.confirm(`Delete the case study for ${c.business_name}?`)) void send("DELETE", `/api/admin/ads/growth?id=${c.id}`, null, "Case study deleted."); }}>Delete</button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">None yet, so the section is hidden from the page.</p>
        )}
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Label text="Business name"><TextInput value={draft.business_name} maxLength={80} onChange={(v) => setDraft({ ...draft, business_name: v })} /></Label>
          <Label text="Headline"><TextInput value={draft.headline} maxLength={120} onChange={(v) => setDraft({ ...draft, headline: v })} /></Label>
          <Label text="Result to highlight (optional)"><TextInput value={draft.result_label ?? ""} maxLength={80} onChange={(v) => setDraft({ ...draft, result_label: v })} /></Label>
          <Label text="Image link, https (optional)"><TextInput value={draft.image_url ?? ""} maxLength={500} onChange={(v) => setDraft({ ...draft, image_url: v })} /></Label>
          <Label text="Business link, https (optional)"><TextInput value={draft.link_url ?? ""} maxLength={500} onChange={(v) => setDraft({ ...draft, link_url: v })} /></Label>
          <Label text="Publish"><input type="checkbox" className="h-5 w-5" checked={!!draft.published} onChange={(e) => setDraft({ ...draft, published: e.target.checked })} /></Label>
          <Label text="The story" wide>
            <textarea className="min-h-[6rem] w-full rounded-xl border border-border bg-background px-3 py-2 text-sm" maxLength={800} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
          </Label>
        </div>
        <div className="mt-3 flex gap-2">
          <button type="button" disabled={busy || !draft.business_name.trim() || !draft.headline.trim() || !draft.body.trim()} className="min-h-[2.75rem] rounded-xl bg-foreground px-4 text-sm font-semibold text-background disabled:opacity-50" onClick={() => void saveStudy()}>{draft.id ? "Save changes" : "Add case study"}</button>
          {draft.id ? <button type="button" className="min-h-[2.75rem] px-3 text-sm font-semibold text-muted-foreground" onClick={() => setDraft(BLANK)}>Cancel</button> : null}
        </div>
      </Section>

      <Section title="House ads, last 30 days" hint="Shown only when no paid ad and no ad network fills a slot. Counted apart from paid campaigns.">
        {s.house.length ? (
          <ul className="divide-y divide-border/60 text-sm">
            {s.house.map((h) => (
              <li key={h.slot} className="flex items-center justify-between gap-3 py-2">
                <span className="font-mono text-[13px]">{h.slot}</span>
                <span className="tabular-nums text-muted-foreground">{h.impressions.toLocaleString("en-US")} impressions · {h.clicks.toLocaleString("en-US")} clicks</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">None shown yet.</p>
        )}
      </Section>
    </div>
  );
}

function NumberBox({ value, step, min = 0, max, disabled, onSave }: { value: number; step: number; min?: number; max: number; disabled: boolean; onSave: (v: number) => void }) {
  const [v, setV] = useState(String(value));
  const n = Number(v);
  const ok = v.trim() !== "" && Number.isFinite(n) && n >= min && n <= max && n !== value;
  return (
    <span className="flex items-center gap-2">
      <input type="number" inputMode="decimal" step={step} min={min} max={max} value={v} disabled={disabled} onChange={(e) => setV(e.target.value)} className="min-h-[2.5rem] w-28 rounded-xl border border-border bg-background px-3 text-sm tabular-nums" />
      <button type="button" disabled={disabled || !ok} onClick={() => onSave(n)} className="min-h-[2.5rem] rounded-xl bg-foreground px-3 text-[13px] font-semibold text-background disabled:opacity-40">Save</button>
    </span>
  );
}
