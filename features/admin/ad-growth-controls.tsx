"use client";

import { useEffect, useState, type ReactNode } from "react";

import { Label, Row, Section, TextInput } from "./ad-growth-ui";

/**
 * Admin → Ads: the small-business settings (migration 0325), ONE TAB PER JOB (owner, 2026-11-06: "stop adding different
 * functions in one section"). Free trial, Creator referrals, Case studies and House ads are separate tabs, and the Part 7
 * "Self-serve rules" tab is left as it was. Each tab reads /api/admin/ads/growth when it opens and after a save, never on a
 * timer.
 */

type Settings = { trial_enabled: boolean; trial_credit_minor: number; referral_enabled: boolean; referral_commission_bp: number; referral_window_days: number; referral_hold_days: number };
type Study = { id?: string; business_name: string; headline: string; body: string; result_label: string | null; image_url: string | null; link_url: string | null; sort_order?: number; published?: boolean };
type State = { settings: Settings | null; caseStudies: Study[]; house: { slot: string; impressions: number; clicks: number }[]; trials: { used: number; flagged: number } };

const usd = (cents: number) => `$${(cents / 100).toFixed(2)}`;

/** The shared read and write, so each tab is only its own form. */
function useGrowth() {
  const [s, setS] = useState<State | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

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
  return { s, failed, busy, note, send, save };
}

/** The frame every tab shares: what this tab is for, then its form, or why it can't show yet. */
function Tab({ intro, g, children }: { intro: string; g: ReturnType<typeof useGrowth>; children: (s: State, settings: Settings) => ReactNode }) {
  let body: ReactNode;
  if (g.failed) body = <p className="text-sm text-muted-foreground">Couldn&apos;t load this. Try again in a moment.</p>;
  else if (!g.s) body = <p className="text-sm text-muted-foreground">Loading…</p>;
  else if (!g.s.settings) body = <p className="text-sm text-muted-foreground">This arrives with migration 0325. Run it in the Supabase SQL editor first.</p>;
  else body = children(g.s, g.s.settings);
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{intro}</p>
      {g.note ? <p role="status" className={g.note.ok ? "text-sm text-emerald-700 dark:text-emerald-300" : "text-sm text-rose-700 dark:text-rose-300"}>{g.note.text}</p> : null}
      {body}
    </div>
  );
}

/* ─────────────────────────────── Free trial ─────────────────────────────── */

export function AdTrialSettings() {
  const g = useGrowth();
  return (
    <Tab g={g} intro="A one-time free credit for a business's first campaign. Only accounts with a verified email get it, once per account, email and phone. A campaign using it waits for your approval in the Campaigns tab.">
      {(s, set) => (
        <Section title="First-campaign credit" hint={`Used so far: ${s.trials.used}. Flagged because another trial account used the same device: ${s.trials.flagged}.`}>
          <Row label="Offer the free credit">
            <input type="checkbox" className="h-5 w-5" checked={set.trial_enabled} disabled={g.busy} onChange={(e) => void g.save({ trial_enabled: e.target.checked }, e.target.checked ? "trial on" : "trial off")} />
          </Row>
          <Row label="Credit amount (USD)">
            <NumberBox key={set.trial_credit_minor} value={set.trial_credit_minor / 100} step={0.01} max={1000} disabled={g.busy} onSave={(v) => void g.save({ trial_credit_minor: Math.round(v * 100) }, `credit ${usd(Math.round(v * 100))}`)} />
          </Row>
        </Section>
      )}
    </Tab>
  );
}

/* ──────────────────────────── Creator referrals ──────────────────────────── */

export function AdReferralSettings() {
  const g = useGrowth();
  return (
    <Tab g={g} intro="Creators share a link from Your ads (the advertiser page). When a business that has never advertised signs up through it, the creator earns a share of what that business really pays for ads. The free trial credit never counts. It goes to their Exclusive balance after the hold, and is taken back on a refund.">
      {(_s, set) => (
        <Section title="Referral commission" hint="Changes apply to payments made from now on.">
          <Row label="Run the programme">
            <input type="checkbox" className="h-5 w-5" checked={set.referral_enabled} disabled={g.busy} onChange={(e) => void g.save({ referral_enabled: e.target.checked }, e.target.checked ? "referrals on" : "referrals off")} />
          </Row>
          <Row label="Commission (%)">
            <NumberBox key={set.referral_commission_bp} value={set.referral_commission_bp / 100} step={0.5} max={50} disabled={g.busy} onSave={(v) => void g.save({ referral_commission_bp: Math.round(v * 100) }, `commission ${v}%`)} />
          </Row>
          <Row label="Earning window (days)">
            <NumberBox key={set.referral_window_days} value={set.referral_window_days} step={1} min={1} max={730} disabled={g.busy} onSave={(v) => void g.save({ referral_window_days: Math.round(v) }, `window ${v} days`)} />
          </Row>
          <Row label="Hold before paying (days)">
            <NumberBox key={set.referral_hold_days} value={set.referral_hold_days} step={1} max={180} disabled={g.busy} onSave={(v) => void g.save({ referral_hold_days: Math.round(v) }, `hold ${v} days`)} />
          </Row>
        </Section>
      )}
    </Tab>
  );
}

/* ───────────────────────────────── Case studies ───────────────────────────────── */

const BLANK: Study = { business_name: "", headline: "", body: "", result_label: "", image_url: "", link_url: "", published: false };

export function AdCaseStudies() {
  const g = useGrowth();
  const [draft, setDraft] = useState<Study>(BLANK);
  const clean = (x: string | null | undefined) => (x && x.trim() ? x.trim() : null);
  const saveStudy = async () => {
    const ok = await g.send(
      "POST",
      "/api/admin/ads/growth",
      { ...(draft.id ? { id: draft.id } : {}), business_name: draft.business_name, headline: draft.headline, body: draft.body, result_label: clean(draft.result_label), image_url: clean(draft.image_url), link_url: clean(draft.link_url), published: !!draft.published },
      "Case study saved.",
    );
    if (ok) setDraft(BLANK);
  };
  return (
    <Tab g={g} intro="Stories of businesses that advertised on Frenzsave, shown on the public Advertise page. The section stays hidden there until at least one is published. Only publish real results the business agreed to share.">
      {(s) => (
        <>
          <Section title="Your case studies" hint={s.caseStudies.length ? "Edit or delete one below." : "None yet, so the section is hidden from the Advertise page."}>
            {s.caseStudies.length ? (
              <ul className="divide-y divide-border/60">
                {s.caseStudies.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <span className="min-w-0 text-sm">
                      <span className="font-medium">{c.business_name}</span> <span className="text-muted-foreground">{c.published ? "· Published" : "· Draft"}</span>
                    </span>
                    <span className="flex gap-2">
                      <button type="button" disabled={g.busy} className="min-h-[2.5rem] text-[13px] font-semibold text-indigo-700 dark:text-indigo-300" onClick={() => setDraft({ ...c })}>Edit</button>
                      <button type="button" disabled={g.busy} className="min-h-[2.5rem] text-[13px] font-semibold text-rose-700 dark:text-rose-300" onClick={() => { if (window.confirm(`Delete the case study for ${c.business_name}?`)) void g.send("DELETE", `/api/admin/ads/growth?id=${c.id}`, null, "Case study deleted."); }}>Delete</button>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </Section>
          <Section title={draft.id ? "Edit case study" : "Add a case study"} hint="Business name, headline and story are required.">
            <div className="grid gap-3 sm:grid-cols-2">
              <Label text="Business name"><TextInput value={draft.business_name} maxLength={80} onChange={(v) => setDraft({ ...draft, business_name: v })} /></Label>
              <Label text="Headline"><TextInput value={draft.headline} maxLength={120} onChange={(v) => setDraft({ ...draft, headline: v })} /></Label>
              <Label text="Result to highlight (optional)"><TextInput value={draft.result_label ?? ""} maxLength={80} onChange={(v) => setDraft({ ...draft, result_label: v })} /></Label>
              <Label text="Image link, https (optional)"><TextInput value={draft.image_url ?? ""} maxLength={500} onChange={(v) => setDraft({ ...draft, image_url: v })} /></Label>
              <Label text="Business link, https (optional)"><TextInput value={draft.link_url ?? ""} maxLength={500} onChange={(v) => setDraft({ ...draft, link_url: v })} /></Label>
              <Label text="Publish on the Advertise page"><input type="checkbox" className="h-5 w-5" checked={!!draft.published} onChange={(e) => setDraft({ ...draft, published: e.target.checked })} /></Label>
              <Label text="The story" wide>
                <textarea className="min-h-[6rem] w-full rounded-xl border border-border bg-background px-3 py-2 text-sm" maxLength={800} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
              </Label>
            </div>
            <div className="mt-3 flex gap-2">
              <button type="button" disabled={g.busy || !draft.business_name.trim() || !draft.headline.trim() || !draft.body.trim()} className="min-h-[2.75rem] rounded-xl bg-foreground px-4 text-sm font-semibold text-background disabled:opacity-50" onClick={() => void saveStudy()}>{draft.id ? "Save changes" : "Add case study"}</button>
              {draft.id ? <button type="button" className="min-h-[2.75rem] px-3 text-sm font-semibold text-muted-foreground" onClick={() => setDraft(BLANK)}>Cancel</button> : null}
            </div>
          </Section>
        </>
      )}
    </Tab>
  );
}

/* ───────────────────────────────── House ads ───────────────────────────────── */

export function AdHouseStats() {
  const g = useGrowth();
  return (
    <Tab g={g} intro={`Frenzsave's own "Advertise your business here" ad. It only shows in a Feed, Reels or History slot when no paid ad and no ad network filled it, so it never takes network income. Counted apart from paid campaigns.`}>
      {(s) => (
        <Section title="Last 30 days" hint="Impressions count when at least half the ad is on screen for one second.">
          {s.house.length ? (
            <ul className="divide-y divide-border/60 text-sm">
              {s.house.map((h) => (
                <li key={h.slot} className="flex items-center justify-between gap-3 py-2">
                  <span>{SLOT_NAMES[h.slot] ?? h.slot}</span>
                  <span className="tabular-nums text-muted-foreground">{h.impressions.toLocaleString("en-US")} impressions · {h.clicks.toLocaleString("en-US")} clicks</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">None shown yet.</p>
          )}
        </Section>
      )}
    </Tab>
  );
}

const SLOT_NAMES: Record<string, string> = { feed_inline: "Feed", reels_interstitial: "Reels", history_grid: "History grid" };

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
