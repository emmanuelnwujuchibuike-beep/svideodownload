"use client";

import { ExternalLink, Loader2, Mail, RefreshCw } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { ENQUIRY_STATUSES, type EnquiryStatus } from "@/lib/ads-site/enquiry";
import { ADS_SITE_URL } from "@/lib/ads-site/links";

/**
 * Admin → Ads → Ad enquiries (0340). The applications (/apply) and business enquiries (/contact) sent from
 * ad.frenzsave.com, newest first. Move each one along — New → In review → Contacted → Approved / Declined / Closed —
 * and keep a note of what was agreed. Reply happens by email (the Reply button opens it).
 */

interface Enquiry {
  id: string;
  kind: "application" | "contact";
  status: EnquiryStatus;
  business_name: string;
  contact_name: string;
  email: string;
  website: string | null;
  category: string | null;
  budget: string | null;
  countries: string | null;
  placements: string[];
  duration: string | null;
  message: string;
  admin_note: string | null;
  created_at: string;
}

const STATUS_LABEL: Record<EnquiryStatus, string> = {
  new: "New",
  in_review: "In review",
  contacted: "Contacted",
  approved: "Approved",
  declined: "Declined",
  closed: "Closed",
  spam: "Spam",
};

const FILTERS: { id: string; label: string }[] = [
  { id: "open", label: "Open" },
  ...ENQUIRY_STATUSES.map((s) => ({ id: s, label: STATUS_LABEL[s] })),
  { id: "all", label: "All" },
];

const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

function Row({ e, onSaved }: { e: Enquiry; onSaved: () => void }) {
  const [note, setNote] = useState(e.admin_note ?? "");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function save(body: { status?: EnquiryStatus; admin_note?: string | null }) {
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/admin/ads/enquiries", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: e.id, ...body }) }).catch(() => null);
    const json = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
    setBusy(false);
    if (!res?.ok) {
      setMsg(json?.error ?? "Couldn't save that.");
      return;
    }
    setMsg("Saved.");
    onSaved();
  }

  const subject = encodeURIComponent(`Your ${e.kind === "application" ? "campaign application" : "message"} to Frenzsave Ads`);
  return (
    <li className="rounded-2xl border border-border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[15px] font-semibold">
            {e.business_name} <span className="font-normal text-muted-foreground">· {e.contact_name}</span>
          </p>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">
            {e.kind === "application" ? "Campaign application" : "Contact message"} · {when(e.created_at)}
          </p>
        </div>
        <span className="rounded-full bg-muted px-2.5 py-1 text-[12px] font-semibold">{STATUS_LABEL[e.status]}</span>
      </div>

      <dl className="mt-3 grid gap-x-4 gap-y-1.5 text-[13.5px] sm:grid-cols-2">
        <div>
          <dt className="inline text-muted-foreground">Email: </dt>
          <dd className="inline break-all">{e.email}</dd>
        </div>
        {e.website ? (
          <div>
            <dt className="inline text-muted-foreground">Website: </dt>
            <dd className="inline break-all">
              <a href={e.website} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-indigo-700 underline dark:text-indigo-300">
                {e.website.replace(/^https?:\/\//, "")} <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
            </dd>
          </div>
        ) : null}
        {[
          ["Category", e.category],
          ["Budget", e.budget],
          ["Duration", e.duration],
          ["Locations", e.countries],
          ["Placements", e.placements.length ? e.placements.join(", ") : null],
        ]
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k}>
              <dt className="inline text-muted-foreground">{k}: </dt>
              <dd className="inline">{v}</dd>
            </div>
          ))}
      </dl>
      <p className="mt-3 whitespace-pre-wrap rounded-xl bg-muted/60 p-3 text-[14px] leading-relaxed">{e.message}</p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="text-[13px] font-semibold" htmlFor={`status-${e.id}`}>
          Status
        </label>
        <select
          id={`status-${e.id}`}
          value={e.status}
          disabled={busy}
          onChange={(ev) => void save({ status: ev.target.value as EnquiryStatus })}
          className="min-h-[2.5rem] rounded-xl border border-border bg-background px-3 text-sm"
        >
          {ENQUIRY_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABEL[s]}
            </option>
          ))}
        </select>
        <a href={`mailto:${e.email}?subject=${subject}`} className="inline-flex min-h-[2.5rem] items-center gap-1.5 rounded-xl border border-border px-3 text-sm font-semibold">
          <Mail className="h-4 w-4" aria-hidden /> Reply
        </a>
      </div>
      <div className="mt-3">
        <label className="text-[13px] font-semibold" htmlFor={`note-${e.id}`}>
          Note for the team
        </label>
        <textarea id={`note-${e.id}`} value={note} maxLength={2000} onChange={(ev) => setNote(ev.target.value)} className="mt-1 min-h-[4rem] w-full rounded-xl border border-border bg-background px-3 py-2 text-sm" />
        <div className="mt-1.5 flex items-center gap-3">
          <button type="button" disabled={busy || note === (e.admin_note ?? "")} onClick={() => void save({ admin_note: note.trim() || null })} className="min-h-[2.5rem] rounded-xl bg-foreground px-4 text-sm font-semibold text-background disabled:opacity-50">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : "Save note"}
          </button>
          {msg ? <span className="text-[13px] text-muted-foreground">{msg}</span> : null}
        </div>
      </div>
    </li>
  );
}

export function AdEnquiries() {
  const [filter, setFilter] = useState("open");
  const [kind, setKind] = useState("all");
  const [data, setData] = useState<{ enquiries: Enquiry[]; counts: Record<string, number> } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await fetch(`/api/admin/ads/enquiries?status=${filter}&kind=${kind}`, { cache: "no-store" }).catch(() => null);
    const json = (await res?.json().catch(() => null)) as { enquiries?: Enquiry[]; counts?: Record<string, number>; error?: string } | null;
    setLoading(false);
    if (!res?.ok || !json?.enquiries) {
      setError(json?.error ?? "Couldn't load the enquiries.");
      return;
    }
    setData({ enquiries: json.enquiries, counts: json.counts ?? {} });
  }, [filter, kind]);

  useEffect(() => {
    void load();
  }, [load]);

  const count = (id: string) => (id === "all" ? Object.values(data?.counts ?? {}).reduce((a, b) => a + b, 0) : id === "open" ? ["new", "in_review", "contacted"].reduce((a, s) => a + (data?.counts[s] ?? 0), 0) : (data?.counts[id] ?? 0));

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Campaign applications and messages sent from{" "}
        <a href={ADS_SITE_URL} target="_blank" rel="noopener noreferrer" className="font-semibold text-indigo-700 underline dark:text-indigo-300">
          ad.frenzsave.com
        </a>
        . Reply by email, then move each one along. Spam sends (a hidden trap field, a form sent too fast, more than 5 an hour from one connection) never reach this list.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            aria-pressed={filter === f.id}
            className={`min-h-[2.5rem] rounded-full border px-3.5 text-[13px] font-semibold ${filter === f.id ? "border-foreground bg-foreground text-background" : "border-border"}`}
          >
            {f.label}
            {data ? <span className="ml-1.5 tabular-nums opacity-70">{count(f.id)}</span> : null}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type" className="min-h-[2.5rem] rounded-xl border border-border bg-background px-3 text-sm">
          <option value="all">Applications and messages</option>
          <option value="application">Applications only</option>
          <option value="contact">Messages only</option>
        </select>
        <button type="button" onClick={() => void load()} disabled={loading} className="inline-flex min-h-[2.5rem] items-center gap-1.5 rounded-xl border border-border px-3 text-sm font-semibold">
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} aria-hidden /> Refresh
        </button>
      </div>
      {error ? <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:bg-rose-500/10 dark:text-rose-200">{error}</p> : null}
      {data && !data.enquiries.length ? <p className="text-sm text-muted-foreground">Nothing here.</p> : null}
      <ul className="space-y-3">
        {data?.enquiries.map((e) => (
          <Row key={`${e.id}-${e.status}-${e.admin_note ?? ""}`} e={e} onSaved={() => void load()} />
        ))}
      </ul>
    </div>
  );
}
