"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { useSensitiveAction } from "@/features/admin/use-sensitive-action";
import { BASIS_LABEL, EXCLUSIVE_AFFILIATE_BASES, normalizeExclusiveAffiliateConfig, rateLabel, type ExclusiveAffiliateBasis } from "@/lib/exclusive-affiliate/config";
import type { AdminAffiliateRow, AdminCommission, AdminSummary } from "@/lib/exclusive-affiliate/admin";
import type { LandingSettings } from "@/lib/landing/settings";
import { cn } from "@/lib/utils";

/**
 * Admin → Monetization → Exclusive affiliates (owner spec B, D, I; decisions D1–D7, 2026-11-01).
 *
 *   Analytics      applicants, approved / suspended, referred subscribers, conversions, referred gross, commissions,
 *                  outstanding liability (pending + available), ranking — xaff_admin_summary, counted in the database
 *   Applications   filter by status / @handle; approve (issues the permanent code), reject (reason), suspend (reason),
 *                  reactivate; admin notes — server-side and audited (xaff_admin_decide); the member is emailed
 *   One affiliate  their figures and last 50 commissions with review flags; their own rate / basis (money: fresh
 *                  password); cancel / reverse / clear review on a commission (money: fresh password)
 *   Settings       frenzRewards.exclusiveAffiliate through the existing audited money-settings save (/api/admin/landing)
 *
 * Separate from Rewards → Affiliates (the AI programme). Nothing here reads or changes AI affiliates.
 */

const input = "rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm";
const btn = "rounded-lg px-3 py-1.5 text-sm font-semibold disabled:opacity-50";
const money = (c: number) => `$${(c / 100).toFixed(2)}`;
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—");

export function ExclusiveAffiliatesAdmin({ settings }: { settings: LandingSettings }) {
  const { sensitiveFetch, reauthPrompt } = useSensitiveAction();
  const [status, setStatus] = useState<string>("pending");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<AdminAffiliateRow[] | null>(null);
  const [summary, setSummary] = useState<AdminSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const load = useCallback(async (s: string, query: string) => {
    setError(null);
    const p = new URLSearchParams({ ...(s ? { status: s } : {}), ...(query.trim() ? { q: query.trim() } : {}) });
    const res = await fetch(`/api/admin/exclusive-affiliates?${p.toString()}`, { cache: "no-store" }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { rows?: AdminAffiliateRow[]; summary?: AdminSummary | null; error?: string } | null;
    if (!res?.ok || !j?.rows) return setError(j?.error ?? "Couldn't load affiliates.");
    setRows(j.rows);
    setSummary(j.summary ?? null);
  }, []);
  useEffect(() => {
    void load("pending", "");
  }, [load]);

  return (
    <div className="space-y-6">
      {reauthPrompt}
      <Analytics summary={summary} />
      <section className="rounded-2xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-end gap-2">
          <h3 className="mr-auto text-[15px] font-semibold">Applications &amp; affiliates</h3>
          <label className="text-xs text-muted-foreground">
            Status
            <select value={status} onChange={(e) => { setStatus(e.target.value); void load(e.target.value, q); }} className={cn(input, "mt-1 block")}>
              <option value="pending">Pending{summary ? ` (${summary.pending})` : ""}</option>
              <option value="approved">Approved</option>
              <option value="suspended">Suspended</option>
              <option value="rejected">Rejected</option>
              <option value="">All</option>
            </select>
          </label>
          <form onSubmit={(e) => { e.preventDefault(); void load(status, q); }} className="flex items-end gap-2">
            <label className="text-xs text-muted-foreground">
              @handle
              <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={21} className={cn(input, "mt-1 block w-36")} />
            </label>
            <button type="submit" className={cn(btn, "bg-muted")}>Search</button>
          </form>
        </div>
        {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
        {rows === null && !error ? <p className="mt-3 text-sm text-muted-foreground">Loading…</p> : null}
        {rows && !rows.length ? <p className="mt-3 text-sm text-muted-foreground">Nothing here.</p> : null}
        <ul className="mt-3 divide-y divide-border">
          {(rows ?? []).map((r) => (
            <li key={r.userId} className="py-3">
              <ApplicationRow row={r} expanded={open === r.userId} onToggle={() => setOpen((o) => (o === r.userId ? null : r.userId))} onChanged={() => void load(status, q)} sensitiveFetch={sensitiveFetch} />
            </li>
          ))}
        </ul>
      </section>
      <ProgrammeSettings settings={settings} sensitiveFetch={sensitiveFetch} />
    </div>
  );
}

function Analytics({ summary: s }: { summary: AdminSummary | null }) {
  if (!s) return <p className="text-sm text-muted-foreground">Programme figures appear once migrations 0317 and 0318 have run.</p>;
  const tiles: [string, string][] = [
    ["Applicants", `${s.applicants} (${s.pending} pending)`],
    ["Approved / suspended", `${s.approved} / ${s.suspended}`],
    ["Referred subscribers", String(s.referredSubscribers)],
    ["Conversions", String(s.conversions)],
    ["Referred gross (price + fee)", money(s.referredGrossCents)],
    ["Commissions (not reversed)", money(s.commissionsCents)],
    ["Outstanding liability", money(s.pendingCents + s.availableCents)],
    ["Paid into balances", money(s.paidCents)],
    ["Reversed", `${money(s.reversedCents)} (debt ${money(s.debtCents)})`],
    ["Link visits, 30 days", String(s.clicks30d)],
    ["Open review flags", String(s.openFlags)],
    ["Deferred steps", String(s.retryOpen)],
  ];
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <h3 className="text-[15px] font-semibold">Exclusive affiliate programme</h3>
      <p className="mt-1 text-xs text-muted-foreground">A platform marketing expense: creators keep their full price, subscribers pay the same price and fee, withdrawal fees are unchanged. Commissions are paid into the affiliate&apos;s Exclusive (SUB) balance after the hold.</p>
      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {tiles.map(([k, v]) => (
          <div key={k} className="rounded-xl bg-muted/50 p-2.5">
            <dt className="text-[11px] text-muted-foreground">{k}</dt>
            <dd className="m-0 text-sm font-semibold tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {s.ranking.length ? (
        <div className="mt-3">
          <p className="text-xs font-semibold text-muted-foreground">Top affiliates</p>
          <ol className="mt-1 space-y-0.5 text-sm">
            {s.ranking.map((r, i) => (
              <li key={r.userId} className="flex justify-between gap-2">
                <span>{i + 1}. {r.handle ? `@${r.handle}` : r.userId.slice(0, 8)}</span>
                <span className="tabular-nums text-muted-foreground">{r.conversions} · {money(r.commissionsCents)} · gross {money(r.grossCents)}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
    </section>
  );
}

type SFetch = ReturnType<typeof useSensitiveAction>["sensitiveFetch"];

function ApplicationRow({ row: r, expanded, onToggle, onChanged, sensitiveFetch }: { row: AdminAffiliateRow; expanded: boolean; onToggle: () => void; onChanged: () => void; sensitiveFetch: SFetch }) {
  const [reason, setReason] = useState("");
  const [note, setNote] = useState(r.adminNote ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const decide = async (action: "approve" | "reject" | "suspend" | "reactivate") => {
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/admin/exclusive-affiliates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: r.userId, action, reason: reason.trim() || null, note: note.trim() === (r.adminNote ?? "") ? null : note.trim() }) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { error?: string; code?: string | null } | null;
    setBusy(false);
    if (!res?.ok) return setMsg({ ok: false, text: j?.error ?? "Failed." });
    setMsg({ ok: true, text: action === "approve" ? `Approved — code ${j?.code ?? ""}` : "Saved." });
    onChanged();
  };
  const badge = { pending: "bg-amber-500/15 text-amber-700 dark:text-amber-300", approved: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300", suspended: "bg-rose-500/15 text-rose-700 dark:text-rose-300", rejected: "bg-muted text-muted-foreground" }[r.status];
  return (
    <div>
      <button type="button" onClick={onToggle} aria-expanded={expanded} className="flex w-full items-center gap-3 text-left">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold">{r.name || "—"} {r.handle ? <span className="font-normal text-muted-foreground">@{r.handle}</span> : null}</span>
          <span className="block truncate text-xs text-muted-foreground">Applied {day(r.appliedAt)}{r.applications > 1 ? ` · application #${r.applications}` : ""}{r.code ? ` · code ${r.code}` : ""}</span>
        </span>
        <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", badge)}>{r.status}</span>
      </button>
      {expanded ? (
        <div className="mt-3 space-y-3 rounded-xl bg-muted/30 p-3">
          <dl className="grid gap-1 text-sm">
            <div><dt className="inline text-muted-foreground">Where they&apos;ll share: </dt><dd className="inline">{r.channels ?? "—"}</dd></div>
            <div><dt className="inline text-muted-foreground">Audience: </dt><dd className="inline">{r.audience ?? "—"}</dd></div>
            <div><dt className="inline text-muted-foreground">Why: </dt><dd className="inline whitespace-pre-wrap">{r.pitch ?? "—"}</dd></div>
            {r.rejectionReason ? <div><dt className="inline text-muted-foreground">Rejected: </dt><dd className="inline">{r.rejectionReason}</dd></div> : null}
            {r.suspensionReason ? <div><dt className="inline text-muted-foreground">Suspended: </dt><dd className="inline">{r.suspensionReason}</dd></div> : null}
          </dl>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-xs text-muted-foreground">Reason (the member sees it — required to reject or suspend)<input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} className={cn(input, "mt-1 block w-full")} /></label>
            <label className="text-xs text-muted-foreground">Admin note (private)<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} className={cn(input, "mt-1 block w-full")} /></label>
          </div>
          <div className="flex flex-wrap gap-2">
            {r.status === "pending" || r.status === "rejected" ? <button type="button" disabled={busy} onClick={() => void decide("approve")} className={cn(btn, "bg-emerald-600 text-white")}>Approve</button> : null}
            {r.status === "pending" ? <button type="button" disabled={busy || !reason.trim()} onClick={() => void decide("reject")} className={cn(btn, "bg-muted")}>Reject</button> : null}
            {r.status === "approved" ? <button type="button" disabled={busy || !reason.trim()} onClick={() => void decide("suspend")} className={cn(btn, "bg-rose-600 text-white")}>Suspend</button> : null}
            {r.status === "suspended" ? <button type="button" disabled={busy} onClick={() => void decide("reactivate")} className={cn(btn, "bg-emerald-600 text-white")}>Reactivate</button> : null}
          </div>
          {msg ? <p className={cn("text-sm", msg.ok ? "text-emerald-600" : "text-rose-600")}>{msg.text}</p> : null}
          {r.status !== "pending" && r.status !== "rejected" ? <AffiliateDetail userId={r.userId} row={r} sensitiveFetch={sensitiveFetch} /> : null}
        </div>
      ) : null}
    </div>
  );
}

function AffiliateDetail({ userId, row, sensitiveFetch }: { userId: string; row: AdminAffiliateRow; sensitiveFetch: SFetch }) {
  const [data, setData] = useState<{ summary: Record<string, unknown>; commissions: AdminCommission[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rate, setRate] = useState(row.rateBp == null ? "" : String(row.rateBp / 100));
  const [basis, setBasis] = useState<ExclusiveAffiliateBasis | "">(row.basis ?? "");
  const [fixed, setFixed] = useState(row.fixedCents == null ? "" : String(row.fixedCents / 100));
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/exclusive-affiliates/${userId}`, { cache: "no-store" }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { summary?: Record<string, unknown>; commissions?: AdminCommission[]; error?: string } | null;
    if (!res?.ok || !j?.commissions) return setError(j?.error ?? "Couldn't load this affiliate.");
    setData({ summary: j.summary ?? {}, commissions: j.commissions });
  }, [userId]);
  useEffect(() => {
    void load();
  }, [load]);
  const saveTerms = async () => {
    setMsg(null);
    const body = { rateBp: rate.trim() === "" ? null : Math.round(Number(rate) * 100), basis: basis || null, fixedCents: fixed.trim() === "" ? null : Math.round(Number(fixed) * 100) };
    if ((body.rateBp !== null && !Number.isFinite(body.rateBp)) || (body.fixedCents !== null && !Number.isFinite(body.fixedCents))) return setMsg({ ok: false, text: "Numbers only." });
    const res = await sensitiveFetch(`/api/admin/exclusive-affiliates/${userId}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    setMsg(res.ok ? { ok: true, text: "Terms saved — they apply to new commissions." } : { ok: false, text: j.error ?? "Failed." });
  };
  const act = async (id: string, action: "cancel" | "reverse" | "clear_review") => {
    const note = (notes[id] ?? "").trim();
    if (note.length < 3) return setMsg({ ok: false, text: "Write a note of at least 3 characters first." });
    const res = await sensitiveFetch("/api/admin/exclusive-affiliates/commissions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action, note }) });
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    setMsg(res.ok ? { ok: true, text: "Done." } : { ok: false, text: j.error ?? "Failed." });
    if (res.ok) void load();
  };
  if (error) return <p className="text-sm text-rose-600">{error}</p>;
  if (!data) return <p className="text-sm text-muted-foreground">Loading history…</p>;
  const s = data.summary;
  const n = (k: string) => Number(s[k] ?? 0);
  return (
    <div className="space-y-3 border-t border-border pt-3">
      <p className="text-sm">
        {n("referred_subscribers")} referred · {n("conversions")} conversions · {money(n("generated_cents"))} earned · pending {money(n("pending_cents"))} · available {money(n("available_cents"))} · paid {money(n("paid_cents"))} · reversed {money(n("reversed_cents"))} · {n("clicks")} visits
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs text-muted-foreground">Own rate %<input value={rate} onChange={(e) => setRate(e.target.value)} placeholder="default" inputMode="decimal" className={cn(input, "mt-1 block w-24")} /></label>
        <label className="text-xs text-muted-foreground">
          Own basis
          <select value={basis} onChange={(e) => setBasis(e.target.value as ExclusiveAffiliateBasis | "")} className={cn(input, "mt-1 block")}>
            <option value="">Default</option>
            {EXCLUSIVE_AFFILIATE_BASES.map((b) => <option key={b} value={b}>{BASIS_LABEL[b]}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">Own fixed $<input value={fixed} onChange={(e) => setFixed(e.target.value)} placeholder="default" inputMode="decimal" className={cn(input, "mt-1 block w-24")} /></label>
        <button type="button" onClick={() => void saveTerms()} className={cn(btn, "bg-foreground text-background")}>Save terms</button>
      </div>
      {msg ? <p className={cn("text-sm", msg.ok ? "text-emerald-600" : "text-rose-600")}>{msg.text}</p> : null}
      {data.commissions.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-xs">
            <thead className="text-left text-muted-foreground">
              <tr><th className="py-1">Date</th><th>Creator</th><th>Subscriber</th><th>Kind</th><th>Price</th><th>Commission</th><th>Status</th><th>Flags</th><th>Action</th></tr>
            </thead>
            <tbody>
              {data.commissions.map((c) => (
                <tr key={c.id} className="border-t border-border align-top">
                  <td className="py-1.5">{day(c.createdAt)}</td>
                  <td>{c.linkKind === "own" ? "own" : c.creatorHandle ? `@${c.creatorHandle}` : "—"}</td>
                  <td>{c.subscriberHandle ? `@${c.subscriberHandle}` : "—"}</td>
                  <td>{c.purchaseKind}{c.months > 1 ? ` · ${c.months} mo` : ""}</td>
                  <td className="tabular-nums">{money(c.priceCents)} + {money(c.buyerFeeCents)}</td>
                  <td className="tabular-nums">{money(c.commissionCents)}<span className="block text-muted-foreground">{c.basisLabel}</span></td>
                  <td>{c.status}{c.holdReason ? ` (${c.holdReason})` : ""}{c.reversalReason ? ` · ${c.reversalReason}` : ""}{c.debtCents ? ` · debt ${money(c.debtCents)}` : ""}<span className="block text-muted-foreground">release {day(c.releaseAt)}</span></td>
                  <td>{c.flags.map((f) => `${f.kind}${f.severity === "hold" ? "!" : ""}${f.resolved ? " ✓" : ""}`).join(", ") || "—"}</td>
                  <td>
                    {c.status !== "reversed" && c.status !== "cancelled" ? (
                      <div className="flex min-w-[180px] flex-col gap-1">
                        <input value={notes[c.id] ?? ""} onChange={(e) => setNotes((x) => ({ ...x, [c.id]: e.target.value }))} placeholder="note (required)" maxLength={300} className={cn(input, "py-1 text-xs")} />
                        <div className="flex flex-wrap gap-1">
                          {c.underReview ? <button type="button" onClick={() => void act(c.id, "clear_review")} className={cn(btn, "bg-muted px-2 py-1 text-xs")}>Clear review</button> : null}
                          {c.status === "pending" || c.status === "available" ? <button type="button" onClick={() => void act(c.id, "cancel")} className={cn(btn, "bg-muted px-2 py-1 text-xs")}>Cancel</button> : null}
                          <button type="button" onClick={() => void act(c.id, "reverse")} className={cn(btn, "bg-rose-600 px-2 py-1 text-xs text-white")}>Reverse</button>
                        </div>
                      </div>
                    ) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No commissions yet.</p>
      )}
    </div>
  );
}

function ProgrammeSettings({ settings, sensitiveFetch }: { settings: LandingSettings; sensitiveFetch: SFetch }) {
  const router = useRouter();
  const c = normalizeExclusiveAffiliateConfig(settings.frenzRewards.exclusiveAffiliate);
  const [f, setF] = useState({ enabled: c.enabled, rate: String(c.rateBp / 100), basis: c.basis, fixed: String(c.fixedCents / 100), subsequent: c.subsequentPurchases, days: String(c.attributionDays), hold: String(c.holdDays), minTx: String(c.minTransactionCents / 100), payoutMin: String(c.payoutMinCents / 100), burst: String(c.burstPerHour) });
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const cents = (v: string, d: number) => (Number.isFinite(Number(v)) && v.trim() !== "" ? Math.max(0, Math.round(Number(v) * 100)) : d);
  const int = (v: string, d: number) => (Number.isFinite(Number(v)) && v.trim() !== "" ? Math.max(0, Math.floor(Number(v))) : d);
  const next = normalizeExclusiveAffiliateConfig({ enabled: f.enabled, rateBp: cents(f.rate, c.rateBp), basis: f.basis, fixedCents: cents(f.fixed, c.fixedCents), subsequentPurchases: f.subsequent, attributionDays: int(f.days, c.attributionDays), holdDays: int(f.hold, c.holdDays), minTransactionCents: cents(f.minTx, c.minTransactionCents), payoutMinCents: cents(f.payoutMin, c.payoutMinCents), burstPerHour: int(f.burst, c.burstPerHour) });
  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const res = await sensitiveFetch("/api/admin/landing", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ frenzRewards: { exclusiveAffiliate: next } }) });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setMsg(res.ok ? { ok: true, text: "Saved. New clicks and new commissions use these rules; existing commissions keep theirs." } : { ok: false, text: j.error ?? "Failed to save." });
      if (res.ok) router.refresh();
    } catch {
      setMsg({ ok: false, text: "Network error." });
    } finally {
      setSaving(false);
    }
  };
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <h3 className="text-[15px] font-semibold">Programme settings</h3>
      <p className="mt-1 text-xs text-muted-foreground">Preview on a $10.00 subscription (+ $1.00 buyer fee): {rateLabel(next)} → {money(next.basis === "fixed" ? next.fixedCents : Math.floor(((next.basis === "platform_fee" ? 100 : 1000) * next.rateBp) / 10000))}. At 10% of the price, the commission equals the whole 10% buyer fee.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /> Programme on</label>
        <label className="text-xs text-muted-foreground">Default rate %<input value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} inputMode="decimal" className={cn(input, "mt-1 block w-full")} /></label>
        <label className="text-xs text-muted-foreground">
          Calculation basis
          <select value={f.basis} onChange={(e) => setF({ ...f, basis: e.target.value as ExclusiveAffiliateBasis })} className={cn(input, "mt-1 block w-full")}>
            {EXCLUSIVE_AFFILIATE_BASES.map((b) => <option key={b} value={b}>{BASIS_LABEL[b]}</option>)}
          </select>
        </label>
        <label className="text-xs text-muted-foreground">Fixed amount $ (fixed basis)<input value={f.fixed} onChange={(e) => setF({ ...f, fixed: e.target.value })} inputMode="decimal" className={cn(input, "mt-1 block w-full")} /></label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.subsequent} onChange={(e) => setF({ ...f, subsequent: e.target.checked })} /> Also pay on later purchases &amp; renewals</label>
        <label className="text-xs text-muted-foreground">Attribution window (days)<input value={f.days} onChange={(e) => setF({ ...f, days: e.target.value })} inputMode="numeric" className={cn(input, "mt-1 block w-full")} /></label>
        <label className="text-xs text-muted-foreground">Commission hold (days)<input value={f.hold} onChange={(e) => setF({ ...f, hold: e.target.value })} inputMode="numeric" className={cn(input, "mt-1 block w-full")} /></label>
        <label className="text-xs text-muted-foreground">Minimum eligible price $<input value={f.minTx} onChange={(e) => setF({ ...f, minTx: e.target.value })} inputMode="decimal" className={cn(input, "mt-1 block w-full")} /></label>
        <label className="text-xs text-muted-foreground">Payout threshold $ (into the balance)<input value={f.payoutMin} onChange={(e) => setF({ ...f, payoutMin: e.target.value })} inputMode="decimal" className={cn(input, "mt-1 block w-full")} /></label>
        <label className="text-xs text-muted-foreground">Review above (referrals per hour)<input value={f.burst} onChange={(e) => setF({ ...f, burst: e.target.value })} inputMode="numeric" className={cn(input, "mt-1 block w-full")} /></label>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void save()} disabled={saving} className={cn("btn-lux bg-foreground text-background", saving && "opacity-60")}>{saving ? "Saving…" : "Save programme settings"}</button>
        {msg ? <p className={cn("text-sm", msg.ok ? "text-emerald-600" : "text-rose-600")}>{msg.text}</p> : null}
      </div>
    </section>
  );
}
