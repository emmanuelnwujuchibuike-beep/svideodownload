"use client";

import { Check, Copy, Link2, Loader2, Share2, Wallet } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";

import { usd } from "@/lib/creator/membership/engine";
import { rateLabel, type ExclusiveAffiliateBasis } from "@/lib/exclusive-affiliate/config";
import type { AffiliateSummary, CommissionItem, MyAffiliate } from "@/lib/exclusive-affiliate/server";
import { haptic } from "@/lib/motion/haptics";
import { cn } from "@/lib/utils";

/**
 * The member's Exclusive affiliate programme (owner spec A + H, D1–D7, 2026-11-01). Every figure is the server's:
 * balances and states come from the database (0318), never computed here. The money lands in the member's Exclusive
 * (SUB) balance and is withdrawn from Earnings with the existing withdrawal and its fees.
 */

type Terms = { enabled: boolean; rateBp: number; basis: ExclusiveAffiliateBasis; fixedCents: number; subsequentPurchases: boolean; attributionDays: number; holdDays: number; payoutMinCents: number; minTransactionCents: number };
type History = { items: CommissionItem[]; next: string | null };

const CARD = "rounded-[22px] border border-frenz-line bg-frenz-card p-4 shadow-frenz-card";
const PRIMARY = "inline-flex min-h-[46px] items-center justify-center gap-2 rounded-full bg-frenz-gradient px-5 text-[15px] font-bold text-white disabled:opacity-60";
const QUIET = "inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-full bg-frenz-fill px-4 text-[14px] font-bold text-frenz-ink disabled:opacity-60";
const FIELD = "mt-1 block w-full rounded-xl border border-frenz-line bg-frenz-page px-3 py-2.5 text-[15px] text-frenz-ink outline-none focus-visible:ring-2 focus-visible:ring-frenz-blue";
const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

const STATUS_COPY: Record<CommissionItem["status"], { label: string; tone: string }> = {
  pending: { label: "Pending", tone: "ex-status ex-status--pending" },
  available: { label: "Available", tone: "ex-status ex-status--good" },
  paid: { label: "Paid to balance", tone: "ex-status ex-status--good" },
  reversed: { label: "Reversed", tone: "ex-status ex-status--bad" },
  cancelled: { label: "Cancelled", tone: "ex-status ex-status--bad" },
};
const HOLD_COPY: Record<string, string> = {
  review: "Held for a quick review",
  affiliate_suspended: "Held while your account is paused",
  account_restricted: "Held — contact support",
  payment_not_settled: "Waiting for the payment to settle",
};

export function AffiliateDashboard({
  unavailable,
  initialAffiliate,
  terms,
  initialSummary,
  initialHistory,
  initialOptIn,
}: {
  unavailable: string | null;
  initialAffiliate: MyAffiliate | null;
  terms: Terms | null;
  initialSummary: AffiliateSummary | null;
  initialHistory: History | null;
  initialOptIn: boolean | null;
}) {
  const [affiliate, setAffiliate] = useState<MyAffiliate | null>(initialAffiliate);
  if (unavailable || !terms) {
    return <p className={cn(CARD, "m-0 text-[14px] text-frenz-muted")}>{unavailable ?? "The affiliate programme isn't available right now."}</p>;
  }
  const status = affiliate?.status ?? null;
  return (
    <div className="frenz-ui space-y-4 text-frenz-ink">
      {status === "approved" || status === "suspended" ? (
        <ActiveAffiliate affiliate={affiliate!} summary={initialSummary} history={initialHistory} />
      ) : (
        <>
          <TermsCard terms={terms} />
          {status === "pending" ? (
            <section aria-label="Your application" className={CARD}>
              <span className="ex-status ex-status--pending">Under review</span>
              <p className="m-0 mt-2 text-[15px] font-bold">Thanks — your application is with the Frenz team.</p>
              <p className="m-0 mt-1 text-[13.5px] text-frenz-muted">Sent {fmtDate(affiliate!.appliedAt)}. We&apos;ll email you when it&apos;s decided. Your referral link is created the moment you&apos;re approved.</p>
            </section>
          ) : (
            <ApplyForm enabled={terms.enabled} rejection={status === "rejected" ? (affiliate?.rejectionReason ?? "") : null} onApplied={() => setAffiliate((a) => ({ ...(a ?? emptyAffiliate(terms)), status: "pending", appliedAt: new Date().toISOString(), rejectionReason: null }))} />
          )}
        </>
      )}
      <CreatorOptIn initial={initialOptIn} />
    </div>
  );
}

function emptyAffiliate(t: Terms): MyAffiliate {
  return { status: "pending", code: null, rejectionReason: null, suspensionReason: null, appliedAt: new Date().toISOString(), approvedAt: null, applications: 1, terms: { basis: t.basis, rateBp: t.rateBp, fixedCents: t.fixedCents, label: rateLabel(t) }, links: { own: null } };
}

function TermsCard({ terms }: { terms: Terms }) {
  const rows: [string, string][] = [
    ["Commission", rateLabel(terms)],
    ["Paid on", terms.subsequentPurchases ? "Every purchase a subscriber you referred makes with that creator" : "A subscriber's first purchase from each creator (a 3, 6 or 12-month bundle counts as one)"],
    ["Who pays it", "Frenz. Creators keep their full price and subscribers pay nothing extra."],
    ["Your link counts for", `${terms.attributionDays} days after a click. The last affiliate link clicked before the first purchase wins; after that the subscriber stays yours for that creator.`],
    ["When it's yours", `${terms.holdDays} days after the payment (refunds and chargebacks are taken back), then it goes into your Exclusive balance${terms.payoutMinCents > 0 ? ` once you have ${usd(terms.payoutMinCents)} ready` : ""}.`],
    ["Withdrawing", "From Exclusive → Earnings, with the same withdrawal and fees as Exclusive earnings."],
  ];
  return (
    <section aria-labelledby="xaff-terms" className={CARD}>
      <h2 id="xaff-terms" className="m-0 font-heading text-[18px] font-bold">How it works</h2>
      <dl className="m-0 mt-2 divide-y divide-frenz-line">
        {rows.map(([k, v]) => (
          <div key={k} className="py-2.5">
            <dt className="text-[12.5px] font-semibold text-frenz-muted">{k}</dt>
            <dd className="m-0 mt-0.5 text-[14px] leading-snug">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="m-0 mt-2 text-[12px] leading-snug text-frenz-muted">You can&apos;t earn on your own subscriptions. Referrals that look automated or abusive are held for review, and a paused account earns nothing new.</p>
    </section>
  );
}

function ApplyForm({ enabled, rejection, onApplied }: { enabled: boolean; rejection: string | null; onApplied: () => void }) {
  const [channels, setChannels] = useState("");
  const [audience, setAudience] = useState("");
  const [pitch, setPitch] = useState("");
  const [accept, setAccept] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    const res = await fetch("/api/exclusive-affiliate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ channels: channels.trim(), audience: audience.trim() || null, pitch: pitch.trim() || null, acceptTerms: accept }) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
    setBusy(false);
    if (res?.ok && j?.ok) {
      haptic("medium");
      onApplied();
      return;
    }
    setError(j?.error ?? "Couldn't send your application. Try again.");
  };
  if (!enabled) return <p className={cn(CARD, "m-0 text-[14px] text-frenz-muted")}>The programme isn&apos;t taking applications right now.</p>;
  return (
    <form onSubmit={(e) => void submit(e)} aria-labelledby="xaff-apply" className={CARD}>
      <h2 id="xaff-apply" className="m-0 font-heading text-[18px] font-bold">{rejection !== null ? "Apply again" : "Apply"}</h2>
      {rejection !== null ? (
        <p role="status" className="m-0 mt-2 rounded-xl bg-frenz-fill px-3 py-2 text-[13.5px]">
          <span className="ex-status ex-status--bad">Not approved</span>
          {rejection ? <span className="mt-1 block">{rejection}</span> : null}
        </p>
      ) : (
        <p className="m-0 mt-1 text-[13.5px] text-frenz-muted">Anyone can apply. The Frenz team reviews every application.</p>
      )}
      <label className="mt-3 block text-[13px] font-semibold">
        Where will you share your links?
        <input value={channels} onChange={(e) => setChannels(e.target.value)} required minLength={3} maxLength={300} placeholder="e.g. Instagram @me, a WhatsApp community, my blog" className={FIELD} />
      </label>
      <label className="mt-3 block text-[13px] font-semibold">
        Audience size <span className="font-normal text-frenz-muted">(optional)</span>
        <input value={audience} onChange={(e) => setAudience(e.target.value)} maxLength={120} placeholder="e.g. 3,000 followers" className={FIELD} />
      </label>
      <label className="mt-3 block text-[13px] font-semibold">
        Anything else? <span className="font-normal text-frenz-muted">(optional)</span>
        <textarea value={pitch} onChange={(e) => setPitch(e.target.value)} maxLength={1000} rows={3} className={cn(FIELD, "resize-y")} />
      </label>
      <label className="mt-3 flex items-start gap-2.5 text-[13.5px]">
        <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0" />
        <span>I accept the programme terms above.</span>
      </label>
      {error ? <p role="alert" className="m-0 mt-2 text-[13.5px] text-rose-600 dark:text-rose-400">{error}</p> : null}
      <button type="submit" disabled={busy || !accept || channels.trim().length < 3} className={cn(PRIMARY, "mt-4 w-full")}>
        {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} Send application
      </button>
    </form>
  );
}

function CopyRow({ url, label }: { url: string; label: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      haptic("selection");
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  };
  const share = async () => {
    if (typeof navigator.share !== "function") return void copy();
    await navigator.share({ title: "Frenz Exclusive", url }).catch(() => undefined);
  };
  return (
    <div className="mt-2 flex items-center gap-2">
      <code aria-label={label} className="min-w-0 flex-1 truncate rounded-xl bg-frenz-fill px-3 py-2.5 text-[13.5px]">{url.replace(/^https?:\/\//, "")}</code>
      <button type="button" onClick={() => void copy()} aria-label={`Copy ${label}`} className={QUIET}>
        {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
        <span className="max-[360px]:sr-only">{copied ? "Copied" : "Copy"}</span>
      </button>
      <button type="button" onClick={() => void share()} aria-label={`Share ${label}`} className={cn(QUIET, "px-3")}>
        <Share2 className="h-4 w-4" aria-hidden />
      </button>
    </div>
  );
}

function ActiveAffiliate({ affiliate, summary, history }: { affiliate: MyAffiliate; summary: AffiliateSummary | null; history: History | null }) {
  const paused = affiliate.status === "suspended";
  return (
    <>
      <section aria-labelledby="xaff-link" className={CARD}>
        <div className="flex items-center justify-between gap-2">
          <h2 id="xaff-link" className="m-0 font-heading text-[18px] font-bold">Your referral link</h2>
          <span className={cn("ex-status", paused ? "ex-status--warn" : "ex-status--good")}>{paused ? "Paused" : "Active"}</span>
        </div>
        {paused ? (
          <p className="m-0 mt-2 text-[13.5px]">Your affiliate account is paused{affiliate.suspensionReason ? `: ${affiliate.suspensionReason}` : "."} Your links don&apos;t track new visits while it&apos;s paused.</p>
        ) : affiliate.links.own ? (
          <>
            <p className="m-0 mt-1 text-[13.5px] text-frenz-muted">Opens your own Exclusive. It never changes.</p>
            <CopyRow url={affiliate.links.own} label="your referral link" />
            <p className="m-0 mt-3 text-[13px]">Your rate: <strong>{affiliate.terms.label}</strong></p>
          </>
        ) : null}
      </section>
      {!paused ? <CreatorLinkMaker /> : null}
      {summary ? <Figures s={summary} /> : <p className={cn(CARD, "m-0 text-[13.5px] text-frenz-muted")}>Your figures didn&apos;t load. Refresh to try again.</p>}
      <HistoryList initial={history} />
    </>
  );
}

function CreatorLinkMaker() {
  const [handle, setHandle] = useState("");
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<{ url: string; handle: string } | { error: string } | null>(null);
  const make = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !handle.trim()) return;
    setBusy(true);
    const res = await fetch("/api/exclusive-affiliate/link", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ handle: handle.trim() }) }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as { url?: string; creator?: { handle: string }; error?: string } | null;
    setBusy(false);
    setOut(res?.ok && j?.url ? { url: j.url, handle: j.creator?.handle ?? handle } : { error: j?.error ?? "Couldn't make that link." });
  };
  return (
    <section aria-labelledby="xaff-creator-link" className={CARD}>
      <h2 id="xaff-creator-link" className="m-0 font-heading text-[18px] font-bold">Promote another creator</h2>
      <p className="m-0 mt-1 text-[13.5px] text-frenz-muted">Creators who open their Exclusive to affiliates can be promoted with their own link.</p>
      <form onSubmit={(e) => void make(e)} className="mt-2 flex gap-2">
        <label className="sr-only" htmlFor="xaff-handle">Creator&apos;s @handle</label>
        <input id="xaff-handle" value={handle} onChange={(e) => setHandle(e.target.value)} maxLength={40} placeholder="@handle" autoCapitalize="none" autoCorrect="off" className={cn(FIELD, "mt-0 min-w-0 flex-1")} />
        <button type="submit" disabled={busy || !handle.trim()} className={QUIET}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Link2 className="h-4 w-4" aria-hidden />} Make link
        </button>
      </form>
      {out && "url" in out ? <CopyRow url={out.url} label={`link for @${out.handle}`} /> : out ? <p role="alert" className="m-0 mt-2 text-[13.5px] text-rose-600 dark:text-rose-400">{out.error}</p> : null}
    </section>
  );
}

function Figures({ s }: { s: AffiliateSummary }) {
  const tiles: [string, string, string | null][] = [
    ["Referred subscribers", s.referredSubscribers.toLocaleString(), `${s.clicks.toLocaleString()} link visits`],
    ["Commissions earned", usd(s.generatedCents), `${s.conversions.toLocaleString()} subscriptions`],
    ["Pending", usd(s.pendingCents), s.nextReleaseAt ? `Next on ${fmtDate(s.nextReleaseAt)}` : "Inside the hold period"],
    ["Available", usd(s.availableCents), "Ready to go into your balance"],
    ["Paid to your balance", usd(s.paidCents), "Withdraw from Earnings"],
    ["Reversed", usd(s.reversedCents), "Refunds and chargebacks"],
  ];
  return (
    <section aria-labelledby="xaff-figures">
      <h2 id="xaff-figures" className="m-0 mb-2 px-1 font-heading text-[17px] font-bold">Your figures</h2>
      <div className="grid grid-cols-2 gap-3">
        {tiles.map(([label, value, note]) => (
          <div key={label} className="rounded-[18px] border border-frenz-line bg-frenz-card p-3.5 shadow-frenz-card">
            <p className="m-0 text-[12.5px] font-semibold text-frenz-muted">{label}</p>
            <p className="m-0 mt-1 font-heading text-[22px] font-extrabold tabular-nums">{value}</p>
            {note ? <p className="m-0 mt-0.5 text-[11.5px] text-frenz-muted">{note}</p> : null}
          </div>
        ))}
      </div>
      <Link href="/exclusive/earnings" className={cn(QUIET, "mt-3 w-full no-underline")}>
        <Wallet className="h-4 w-4" aria-hidden /> Withdraw from your Exclusive balance
      </Link>
    </section>
  );
}

function HistoryList({ initial }: { initial: History | null }) {
  const [page, setPage] = useState<History | null>(initial);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(initial === null);
  const busy = useRef(false);
  const more = async () => {
    if (busy.current) return;
    busy.current = true;
    setLoading(true);
    const q = page?.next ? `?cursor=${encodeURIComponent(page.next)}` : "";
    const res = await fetch(`/api/exclusive-affiliate/history${q}`, { cache: "no-store" }).catch(() => null);
    const j = (await res?.json().catch(() => null)) as History | null;
    busy.current = false;
    setLoading(false);
    if (!res?.ok || !j) return setError(true);
    setError(false);
    setPage((pg) => (pg && q ? { items: [...pg.items, ...j.items.filter((x) => !pg.items.some((y) => y.id === x.id))], next: j.next } : j));
  };
  return (
    <section aria-labelledby="xaff-history" className="pb-4">
      <h2 id="xaff-history" className="m-0 mb-2 px-1 font-heading text-[17px] font-bold">Referrals and commissions</h2>
      {page && page.items.length ? (
        <ul className="m-0 list-none divide-y divide-frenz-line rounded-[22px] border border-frenz-line bg-frenz-card p-0 shadow-frenz-card">
          {page.items.map((c) => (
            <li key={c.id} className="flex items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="m-0 truncate text-[14px] font-semibold">
                  {c.ownLink ? "Your Exclusive" : c.creator.handle ? `@${c.creator.handle}` : "A creator"}
                  <span className="font-normal text-frenz-muted"> · {c.months > 1 ? `${c.months}-month bundle` : c.purchaseKind === "first" ? "new subscriber" : "renewal"}</span>
                </p>
                <p className="m-0 mt-0.5 text-[12px] text-frenz-muted">
                  {fmtDate(c.createdAt)} · {c.basisLabel}
                  {c.status === "pending" ? ` · ${c.holdReason ? (HOLD_COPY[c.holdReason] ?? "Held") : `yours on ${fmtDate(c.releaseAt)}`}` : ""}
                  {c.status === "reversed" && c.reversalReason ? ` · ${c.reversalReason === "admin" ? "reversed by Frenz" : c.reversalReason}` : ""}
                </p>
              </div>
              <div className="shrink-0 text-right">
                <p className={cn("m-0 text-[15px] font-bold tabular-nums", (c.status === "reversed" || c.status === "cancelled") && "text-frenz-muted line-through")}>{usd(c.commissionCents)}</p>
                <span className={STATUS_COPY[c.status].tone}>{STATUS_COPY[c.status].label}</span>
              </div>
            </li>
          ))}
        </ul>
      ) : error ? (
        <p className={cn(CARD, "m-0 text-[13.5px] text-frenz-muted")}>Your history didn&apos;t load.</p>
      ) : (
        <p className={cn(CARD, "m-0 text-[13.5px] text-frenz-muted")}>No referrals yet. Share your link — commissions show here the moment a referred subscriber pays.</p>
      )}
      {page?.next || error ? (
        <button type="button" onClick={() => void more()} disabled={loading} className={cn(QUIET, "mt-3 w-full")}>
          {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null} {error ? "Try again" : "Load more"}
        </button>
      ) : null}
    </section>
  );
}

function CreatorOptIn({ initial }: { initial: boolean | null }) {
  const [on, setOn] = useState<boolean | null>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (on === null) return null;
  const toggle = async () => {
    if (busy) return;
    const next = !on;
    setBusy(true);
    setError(null);
    setOn(next);
    const res = await fetch("/api/exclusive-affiliate/opt-in", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ optedIn: next }) }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      setOn(!next);
      setError("Couldn't save. Try again.");
      return;
    }
    haptic("selection");
  };
  return (
    <section aria-labelledby="xaff-optin" className={CARD}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="xaff-optin" className="m-0 font-heading text-[16px] font-bold">Let affiliates promote your Exclusive</h2>
          <p className="m-0 mt-1 text-[13px] leading-snug text-frenz-muted">For creators. Approved affiliates can make links to your Exclusive. You still earn your full price — Frenz pays their commission.</p>
        </div>
        <button type="button" role="switch" aria-checked={on} aria-labelledby="xaff-optin" disabled={busy} onClick={() => void toggle()} className="ex-switch mt-1" />
      </div>
      {error ? <p role="alert" className="m-0 mt-2 text-[13px] text-rose-600 dark:text-rose-400">{error}</p> : null}
    </section>
  );
}
