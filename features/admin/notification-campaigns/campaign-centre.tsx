"use client";

import { BellRing, CircleStop, Loader2, Mail, Send } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { cn } from "@/lib/utils";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  ADMIN CAMPAIGN CONTROL CENTRE (Smart Notification Engine, Phase 4)
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Create and edit DRAFT campaigns, see each one's estimated reach, preview the push and the email, test-send to
 * yourself, activate (only after the rules and the legal warning are shown and confirmed), pause, resume, archive,
 * and read delivery and click analytics — plus the sends that wait for a human.
 *
 * Everything decided here is decided AGAIN on the server (lib/notifications/campaigns/*): this file holds no rule of
 * its own. Fetched only when /admin renders the Notifications panel (campaign-centre-lazy.tsx), so it never reaches
 * a public page's bundle.
 */

type DisplayStatus = "draft" | "scheduled" | "active" | "paused" | "completed" | "archived";
type Channel = "push" | "email";

interface Content {
  name: string;
  description: string;
  type: string;
  audience: string;
  email: { subject: string; heading: string; body: string; ctaLabel: string; ctaPath: string; image: { src: string; alt: string } | null };
  push: { title: string; body: string; url: string };
  startsAt: string;
  endsAt: string | null;
}
interface View {
  key: string;
  builtin: boolean;
  stored: string | null;
  status: DisplayStatus;
  channels: string[];
  name: string;
  description: string;
  type: string | null;
  audience: string | null;
  content: Content | null;
  localWindow: { start: number; end: number };
  activatedAt: string | null;
  updatedAt: string | null;
}
interface Estimate {
  scanned: number;
  matched: number;
  reachable: { push: number; email: number; either: number };
  excluded: Record<string, number>;
  partial: boolean;
  note: string;
}
interface Line {
  campaign: string;
  channel: Channel;
  counts: Record<string, number>;
  reasons: Record<string, number>;
  retries: number;
  clicked: number;
  clickRate: number;
}
interface ReviewItem {
  id: string;
  campaign: string;
  channel: Channel;
  reason: string;
  attempts: number;
  kind: "unverified" | "proven_not_delivered";
  updatedAt: string;
}
type Option = { id: string; label: string };

const VIEWS: { id: "all" | DisplayStatus; label: string }[] = [
  { id: "all", label: "All" },
  { id: "draft", label: "Draft" },
  { id: "scheduled", label: "Scheduled" },
  { id: "active", label: "Active" },
  { id: "paused", label: "Paused" },
  { id: "completed", label: "Completed" },
  { id: "archived", label: "Archived" },
];

const BADGE: Record<DisplayStatus, string> = {
  draft: "bg-muted text-muted-foreground",
  scheduled: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  active: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  paused: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  completed: "bg-violet-500/10 text-violet-700 dark:text-violet-300",
  archived: "bg-muted text-muted-foreground line-through",
};

const input = "w-full rounded-xl bg-background px-3 py-2.5 text-sm outline-none ring-1 ring-inset ring-border focus:ring-2 focus:ring-primary";
const label = "mb-1 block text-xs font-medium text-muted-foreground";
const btn = "inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-semibold ring-1 ring-inset ring-border transition active:scale-[0.97] disabled:opacity-50";
const primary = "inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-sm font-semibold text-primary-foreground transition active:scale-[0.97] disabled:opacity-50";

function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const fromLocalInput = (v: string): string | null => (v ? new Date(v).toISOString() : null);

function blankForm() {
  return {
    name: "",
    description: "",
    type: "feature_tips",
    audience: "not_explored",
    channels: ["push", "email"] as Channel[],
    email: { subject: "", heading: "", body: "", ctaLabel: "Open Frenz", ctaPath: "/home", imageSrc: "", imageAlt: "" },
    push: { title: "", body: "", url: "/home" },
    startsAt: toLocalInput(new Date(Date.now() + 3_600_000).toISOString()),
    endsAt: "",
    windowStart: 10,
    windowEnd: 20,
  };
}
type Form = ReturnType<typeof blankForm>;

function formFrom(v: View): Form {
  const c = v.content!;
  return {
    name: c.name,
    description: c.description,
    type: c.type,
    audience: c.audience,
    channels: v.channels.filter((x): x is Channel => x === "push" || x === "email"),
    email: { subject: c.email.subject, heading: c.email.heading, body: c.email.body, ctaLabel: c.email.ctaLabel, ctaPath: c.email.ctaPath, imageSrc: c.email.image?.src ?? "", imageAlt: c.email.image?.alt ?? "" },
    push: { ...c.push },
    startsAt: toLocalInput(c.startsAt),
    endsAt: toLocalInput(c.endsAt),
    windowStart: v.localWindow.start,
    windowEnd: v.localWindow.end,
  };
}

function payloadOf(f: Form) {
  return {
    name: f.name,
    description: f.description,
    type: f.type,
    audience: f.audience,
    channels: f.channels,
    email: { subject: f.email.subject, heading: f.email.heading, body: f.email.body, ctaLabel: f.email.ctaLabel, ctaPath: f.email.ctaPath, image: f.email.imageSrc ? { src: f.email.imageSrc, alt: f.email.imageAlt } : null },
    push: f.push,
    startsAt: fromLocalInput(f.startsAt),
    endsAt: fromLocalInput(f.endsAt),
    localWindow: { start: Number(f.windowStart), end: Number(f.windowEnd) },
  };
}

async function api<T>(url: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; error: string; issues?: unknown }> {
  try {
    const res = await fetch(url, { cache: "no-store", ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) } });
    const json = (await res.json().catch(() => ({}))) as T & { error?: string; issues?: unknown };
    return res.ok ? { ok: true, data: json } : { ok: false, error: json.error ?? `Failed (${res.status}).`, issues: json.issues };
  } catch {
    return { ok: false, error: "Network error." };
  }
}

function issuesText(issues: unknown): string {
  const f = (issues as { fieldErrors?: Record<string, string[]> } | undefined)?.fieldErrors;
  return f ? Object.entries(f).map(([k, v]) => `${k}: ${v.join(", ")}`).join(" · ") : "";
}

export function CampaignCentre() {
  const [list, setList] = useState<View[] | null>(null);
  const [types, setTypes] = useState<Option[]>([]);
  const [audiences, setAudiences] = useState<Option[]>([]);
  const [rules, setRules] = useState<Record<string, string>>({});
  const [view, setView] = useState<"all" | DisplayStatus>("all");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [editing, setEditing] = useState<{ key: string | null; updatedAt: string | null; form: Form } | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  const load = useCallback(async () => {
    const r = await api<{ campaigns: View[]; types: Option[]; audiences: Option[]; rules: Record<string, string> }>("/api/admin/notification-campaigns");
    if (!r.ok) {
      setMsg({ ok: false, text: r.error });
      setList([]);
      return;
    }
    setList(r.data.campaigns);
    setTypes(r.data.types);
    setAudiences(r.data.audiences);
    setRules(r.data.rules);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => (list ?? []).filter((c) => view === "all" || c.status === view), [list, view]);
  /*
    🔴 STOP ALL (owner, 2026-12-02: "push and email campaigns have been running on schedule since and I want to stop them — I
    thought they were instant and one time. Make a way admin can stop an email and push campaign"). The running ones (switched on,
    including those waiting for their start date) are named here with one button that stops every one of them; a second tap
    confirms. For a message sent ONCE, right now, use Broadcast message.
  */
  const running = useMemo(() => (list ?? []).filter((c) => c.stored === "active"), [list]);
  const [stopArmed, setStopArmed] = useState(false);
  const [stopping, setStopping] = useState(false);
  useEffect(() => {
    if (!stopArmed) return;
    const t = window.setTimeout(() => setStopArmed(false), 5000);
    return () => window.clearTimeout(t);
  }, [stopArmed]);
  const stopAll = async () => {
    if (!stopArmed) {
      setStopArmed(true);
      return;
    }
    setStopArmed(false);
    setStopping(true);
    const r = await api<{ stopped: string[] }>("/api/admin/notification-campaigns/stop-all", { method: "POST", body: "{}" });
    setStopping(false);
    setMsg(r.ok ? { ok: true, text: r.data.stopped.length ? `Stopped ${r.data.stopped.length} ${r.data.stopped.length === 1 ? "campaign" : "campaigns"}. Nothing more will be sent. You can resume any of them on its own.` : "Nothing was running." } : { ok: false, text: r.error });
    await load();
  };
  const current = (list ?? []).find((c) => c.key === selected) ?? null;

  return (
    <section className="mt-6 rounded-2xl border border-border bg-card p-4">
      <h2 className="mb-1 flex items-center gap-2 font-semibold text-[15px]">
        <BellRing className="h-4 w-4 text-primary" /> Campaign Control Centre
      </h2>
      <p className="mb-4 text-xs text-muted-foreground">Engagement campaigns by push and email. A new campaign is always a draft; nothing sends until you activate it.</p>

      {/* (2026-11-05, owner: opt-in by default is decided — the "legal review" banner is gone) */}

      {running.length ? (
        <div className="mb-4 rounded-xl border border-rose-500/30 bg-rose-500/[0.06] p-3">
          <p className="text-sm font-semibold">
            {running.length} {running.length === 1 ? "campaign is" : "campaigns are"} sending on a schedule
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            They keep sending push and email every day until stopped: {running.map((c) => c.name).join(", ")}. For a one-time message sent right now, use Broadcast message.
          </p>
          <button
            type="button"
            onClick={() => void stopAll()}
            disabled={stopping}
            className="mt-2.5 inline-flex items-center gap-2 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:opacity-60"
          >
            {stopping ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CircleStop className="h-4 w-4" aria-hidden />}
            {stopArmed ? "Tap again to stop them all" : `Stop all ${running.length} ${running.length === 1 ? "campaign" : "campaigns"}`}
          </button>
        </div>
      ) : list ? (
        <p className="mb-4 text-xs font-medium text-emerald-600">No campaign is sending. Nothing goes out on a schedule.</p>
      ) : null}

      {msg && <p className={cn("mb-3 text-sm", msg.ok ? "text-emerald-600" : "text-rose-500")}>{msg.text}</p>}

      {editing ? (
        <Editor
          editing={editing}
          types={types}
          audiences={audiences}
          onCancel={() => setEditing(null)}
          onSaved={async (v) => {
            setEditing(null);
            setSelected(v.key);
            setMsg({ ok: true, text: "Draft saved." });
            await load();
          }}
        />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {VIEWS.map((v) => (
              <button key={v.id} type="button" onClick={() => setView(v.id)} className={cn("rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ring-inset ring-border", view === v.id && "bg-primary text-primary-foreground ring-primary")}>
                {v.label}
              </button>
            ))}
            <button type="button" className={cn(primary, "ml-auto")} onClick={() => setEditing({ key: null, updatedAt: null, form: blankForm() })}>
              New draft
            </button>
          </div>

          {list === null ? (
            <p className="text-xs text-muted-foreground">Loading…</p>
          ) : shown.length === 0 ? (
            <p className="text-xs text-muted-foreground">No campaigns here.</p>
          ) : (
            <ul className="divide-y divide-border rounded-2xl ring-1 ring-inset ring-border">
              {shown.map((c) => (
                <li key={c.key}>
                  <button type="button" onClick={() => setSelected(c.key === selected ? null : c.key)} className="flex w-full items-center gap-3 px-3 py-3 text-left">
                    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize", BADGE[c.status])}>{c.status}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold">{c.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {c.builtin ? "Built-in" : "Admin campaign"} · {c.channels.join(" + ") || "no channel"}
                      </span>
                    </span>
                  </button>
                  {selected === c.key && current && (
                    <Detail
                      c={current}
                      rules={rules}
                      onEdit={() => current.content && setEditing({ key: current.key, updatedAt: current.updatedAt, form: formFrom(current) })}
                      onChanged={async (text, ok) => {
                        setMsg({ ok, text });
                        await load();
                      }}
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <Report />
      <ReviewQueue />
    </section>
  );
}

/* ── the editor (drafts only) ─────────────────────────────────────────────── */

function Editor({ editing, types, audiences, onCancel, onSaved }: { editing: { key: string | null; updatedAt: string | null; form: Form }; types: Option[]; audiences: Option[]; onCancel: () => void; onSaved: (v: View) => void }) {
  const [f, setF] = useState<Form>(editing.form);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  // the email picture comes from the device (owner, 2026-11-05: "uploading from phone or any device storage like
  // Wallpaper upload, not URL") — POST /api/admin/notification-campaigns/image stores it and answers its URL
  const [imgBusy, setImgBusy] = useState(false);
  const [imgErr, setImgErr] = useState<string | null>(null);
  const uploadImage = async (file: File) => {
    setImgBusy(true);
    setImgErr(null);
    const body = new FormData();
    body.append("file", file);
    try {
      const res = await fetch("/api/admin/notification-campaigns/image", { method: "POST", body, credentials: "same-origin" });
      const json = (await res.json().catch(() => null)) as { url?: string; error?: string } | null;
      if (!res.ok || !json?.url) setImgErr(json?.error ?? "Couldn't upload the picture.");
      else setF((x) => ({ ...x, email: { ...x.email, imageSrc: json.url!, imageAlt: x.email.imageAlt || x.email.heading.slice(0, 120) || "Frenz" } }));
    } catch {
      setImgErr("Couldn't reach the server.");
    }
    setImgBusy(false);
  };

  const save = async () => {
    setBusy(true);
    setErr(null);
    const r = editing.key
      ? await api<{ campaign: View }>(`/api/admin/notification-campaigns/${editing.key}`, { method: "PATCH", body: JSON.stringify({ campaign: payloadOf(f), expectedUpdatedAt: editing.updatedAt }) })
      : await api<{ campaign: View }>("/api/admin/notification-campaigns", { method: "POST", body: JSON.stringify({ campaign: payloadOf(f) }) });
    setBusy(false);
    if (r.ok) onSaved(r.data.campaign);
    else setErr([r.error, issuesText(r.issues)].filter(Boolean).join(" "));
  };

  const runEstimate = async () => {
    setBusy(true);
    setErr(null);
    const r = await api<{ estimate: Estimate }>("/api/admin/notification-campaigns/estimate", { method: "POST", body: JSON.stringify({ campaign: payloadOf(f) }) });
    setBusy(false);
    if (r.ok) setEstimate(r.data.estimate);
    else setErr([r.error, issuesText(r.issues)].filter(Boolean).join(" "));
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={label}>Name</label>
          <input className={input} value={f.name} maxLength={80} onChange={(e) => set("name", e.target.value)} />
        </div>
        <div>
          <label className={label}>Type</label>
          <select className={input} value={f.type} onChange={(e) => set("type", e.target.value)}>
            {types.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className={label}>Description (admins only)</label>
          <textarea className={input} rows={2} maxLength={500} value={f.description} onChange={(e) => set("description", e.target.value)} />
        </div>
        <div className="sm:col-span-2">
          <label className={label}>Audience</label>
          <select className={input} value={f.audience} onChange={(e) => set("audience", e.target.value)}>
            {audiences.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label}
              </option>
            ))}
          </select>
        </div>
        <div className="sm:col-span-2 flex flex-wrap gap-4">
          {(["push", "email"] as Channel[]).map((ch) => (
            <label key={ch} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={f.channels.includes(ch)} onChange={(e) => set("channels", e.target.checked ? [...new Set([...f.channels, ch])] : f.channels.filter((x) => x !== ch))} />
              {ch === "push" ? "Push" : "Email"}
            </label>
          ))}
        </div>
      </div>

      <fieldset className="space-y-3 rounded-2xl p-3 ring-1 ring-inset ring-border">
        <legend className="px-1 text-xs font-semibold">Push</legend>
        <input className={input} placeholder="Title" maxLength={60} value={f.push.title} onChange={(e) => set("push", { ...f.push, title: e.target.value })} />
        <input className={input} placeholder="Message" maxLength={140} value={f.push.body} onChange={(e) => set("push", { ...f.push, body: e.target.value })} />
        <input className={input} placeholder="In-app path, e.g. /ai" value={f.push.url} onChange={(e) => set("push", { ...f.push, url: e.target.value })} />
      </fieldset>

      <fieldset className="space-y-3 rounded-2xl p-3 ring-1 ring-inset ring-border">
        <legend className="px-1 text-xs font-semibold">Email</legend>
        <input className={input} placeholder="Subject" maxLength={78} value={f.email.subject} onChange={(e) => set("email", { ...f.email, subject: e.target.value })} />
        <input className={input} placeholder="Title" maxLength={90} value={f.email.heading} onChange={(e) => set("email", { ...f.email, heading: e.target.value })} />
        <textarea className={input} rows={4} placeholder="Content" maxLength={600} value={f.email.body} onChange={(e) => set("email", { ...f.email, body: e.target.value })} />
        <div className="grid gap-3 sm:grid-cols-2">
          <input className={input} placeholder="Button label" maxLength={30} value={f.email.ctaLabel} onChange={(e) => set("email", { ...f.email, ctaLabel: e.target.value })} />
          <input className={input} placeholder="Button path, e.g. /ai" value={f.email.ctaPath} onChange={(e) => set("email", { ...f.email, ctaPath: e.target.value })} />
        </div>
        <div className="space-y-2">
          {f.email.imageSrc ? (
            // eslint-disable-next-line @next/next/no-img-element -- an admin preview of the uploaded email picture
            <img src={f.email.imageSrc} alt="" className="max-h-48 w-full rounded-xl object-contain ring-1 ring-inset ring-border" />
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <label className={cn("inline-flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2.5 text-sm font-semibold ring-1 ring-inset ring-border active:scale-[0.98]", imgBusy && "pointer-events-none opacity-60")}>
              {imgBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              {imgBusy ? "Uploading…" : f.email.imageSrc ? "Change picture" : "Add picture"}
              <input type="file" accept="image/*" className="sr-only" disabled={imgBusy} onChange={(e) => { const file = e.target.files?.[0]; if (file) void uploadImage(file); e.target.value = ""; }} />
            </label>
            {f.email.imageSrc && !imgBusy ? (
              <button type="button" className="rounded-xl px-3 py-2.5 text-sm font-semibold text-red-600 ring-1 ring-inset ring-border" onClick={() => set("email", { ...f.email, imageSrc: "", imageAlt: "" })}>
                Remove
              </button>
            ) : null}
          </div>
          {imgErr ? <p className="text-xs font-medium text-red-600">{imgErr}</p> : null}
          {f.email.imageSrc ? <input className={input} placeholder="Picture description (for screen readers)" maxLength={120} value={f.email.imageAlt} onChange={(e) => set("email", { ...f.email, imageAlt: e.target.value })} /> : null}
        </div>
      </fieldset>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className={label}>Starts</label>
          <input type="datetime-local" className={input} value={f.startsAt} onChange={(e) => set("startsAt", e.target.value)} />
        </div>
        <div>
          <label className={label}>Ends (optional)</label>
          <input type="datetime-local" className={input} value={f.endsAt} onChange={(e) => set("endsAt", e.target.value)} />
        </div>
        <div>
          <label className={label}>Member local window from (hour)</label>
          <input type="number" min={0} max={23} className={input} value={f.windowStart} onChange={(e) => set("windowStart", Number(e.target.value))} />
        </div>
        <div>
          <label className={label}>to (hour)</label>
          <input type="number" min={1} max={24} className={input} value={f.windowEnd} onChange={(e) => set("windowEnd", Number(e.target.value))} />
        </div>
      </div>

      {estimate && <EstimateBox e={estimate} />}
      {err && <p className="text-sm text-rose-500">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={primary} disabled={busy} onClick={save}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Save draft
        </button>
        <button type="button" className={btn} disabled={busy} onClick={runEstimate}>
          Estimate audience
        </button>
        <button type="button" className={btn} disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function EstimateBox({ e }: { e: Estimate }) {
  const top = Object.entries(e.excluded)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8);
  return (
    <div className="rounded-2xl bg-muted/40 p-3 text-xs">
      <p className="font-semibold">
        {e.matched} in the audience of {e.scanned} members read · push {e.reachable.push} · email {e.reachable.email} · either {e.reachable.either}
      </p>
      {e.partial && <p className="mt-1 text-amber-700 dark:text-amber-300">Partial: the read stopped at its limit, so every number is a lower bound.</p>}
      {top.length > 0 && <p className="mt-1 text-muted-foreground">Not counted: {top.map(([k, n]) => `${k.replace(/_/g, " ")} ${n}`).join(" · ")}</p>}
      <p className="mt-1 text-muted-foreground">{e.note}</p>
    </div>
  );
}

/* ── one campaign: preview, test, estimate, lifecycle ─────────────────────── */

function Detail({ c, rules, onEdit, onChanged }: { c: View; rules: Record<string, string>; onEdit: () => void; onChanged: (text: string, ok: boolean) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ push: { title: string; body: string; url: string }; email: { subject: string; html: string } } | null>(null);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [ack, setAck] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const isChat = c.key === "chat_reminder_48h";
  const act = async (action: "activate" | "pause" | "resume" | "archive") => {
    setBusy(action);
    const r = await api<{ campaign: View }>(`/api/admin/notification-campaigns/${c.key}`, { method: "POST", body: JSON.stringify({ action, expectedUpdatedAt: c.updatedAt, confirm: action === "activate" ? ack : undefined }) });
    setBusy(null);
    setConfirming(false);
    setAck(false);
    onChanged(r.ok ? `Campaign ${action}d.` : [r.error, issuesText(r.issues)].filter(Boolean).join(" "), r.ok);
  };
  const loadPreview = async () => {
    setBusy("preview");
    const r = await api<{ push: { title: string; body: string; url: string }; email: { subject: string; html: string } }>("/api/admin/notification-campaigns/preview", { method: "POST", body: JSON.stringify({ key: c.key }) });
    setBusy(null);
    if (r.ok) setPreview(r.data);
    else setNote(r.error);
  };
  const loadEstimate = async () => {
    setBusy("estimate");
    const r = await api<{ estimate: Estimate }>("/api/admin/notification-campaigns/estimate", { method: "POST", body: JSON.stringify({ key: c.key }) });
    setBusy(null);
    if (r.ok) setEstimate(r.data.estimate);
    else setNote(r.error);
  };
  const test = async (channel: Channel) => {
    setBusy(`test-${channel}`);
    const r = await api<{ outcome: string }>("/api/admin/notification-campaigns/test", { method: "POST", body: JSON.stringify({ key: c.key, channel }) });
    setBusy(null);
    setNote(r.ok ? `Test ${channel}: ${r.data.outcome.replace(/_/g, " ")} (to you only, not counted).` : r.error);
  };
  const startActivate = async () => {
    setConfirming(true);
    if (!estimate && !isChat) await loadEstimate();
  };

  const stored = c.stored ?? "draft";
  return (
    <div className="space-y-3 border-t border-border px-3 pb-4 pt-3 text-sm">
      {c.description && <p className="text-xs text-muted-foreground">{c.description}</p>}
      {c.content && (
        <p className="text-xs text-muted-foreground">
          {new Date(c.content.startsAt).toLocaleString()} → {c.content.endsAt ? new Date(c.content.endsAt).toLocaleString() : "no end"} · local {c.localWindow.start}:00–{c.localWindow.end}:00
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {stored === "draft" && c.content && (
          <button type="button" className={btn} onClick={onEdit}>
            Edit draft
          </button>
        )}
        <button type="button" className={btn} disabled={!!busy} onClick={loadPreview}>
          Preview
        </button>
        {!isChat && (
          <button type="button" className={btn} disabled={!!busy} onClick={loadEstimate}>
            {busy === "estimate" && <Loader2 className="h-4 w-4 animate-spin" />} Estimate
          </button>
        )}
        {c.channels.includes("push") && (
          <button type="button" className={btn} disabled={!!busy} onClick={() => test("push")}>
            <Send className="h-4 w-4" /> Test push to me
          </button>
        )}
        {c.channels.includes("email") && (
          <button type="button" className={btn} disabled={!!busy} onClick={() => test("email")}>
            <Mail className="h-4 w-4" /> Test email to me
          </button>
        )}
        {stored === "draft" && (
          <button type="button" className={primary} disabled={!!busy} onClick={startActivate}>
            Activate…
          </button>
        )}
        {stored === "active" && (
          <button type="button" className={btn} disabled={!!busy} onClick={() => act("pause")}>
            Stop sending
          </button>
        )}
        {stored === "paused" && (
          <button type="button" className={btn} disabled={!!busy} onClick={() => act("resume")}>
            Resume
          </button>
        )}
        {stored !== "archived" && (
          <button type="button" className={btn} disabled={!!busy} onClick={() => act("archive")}>
            Archive
          </button>
        )}
      </div>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      {estimate && <EstimateBox e={estimate} />}

      {confirming && (
        <div className="space-y-2 rounded-2xl p-3 ring-2 ring-inset ring-amber-500/50">
          <p className="font-semibold">Before you activate “{c.name}”</p>
          <ul className="list-disc space-y-1 pl-5 text-xs">
            <li>Channels: {c.channels.join(" + ")}</li>
            {c.content && <li>Schedule: from {new Date(c.content.startsAt).toLocaleString()}{c.content.endsAt ? ` until ${new Date(c.content.endsAt).toLocaleString()}` : ", no end date"}</li>}
            {Object.entries(rules).map(([k, v]) => (
              <li key={k} className={k === "legal" ? "font-semibold text-amber-700 dark:text-amber-300" : undefined}>
                {v}
              </li>
            ))}
          </ul>
          {!isChat && (estimate ? <EstimateBox e={estimate} /> : <p className="text-xs text-muted-foreground">Reading the estimate…</p>)}
          <label className="flex items-start gap-2 text-xs">
            <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-0.5" />
            I have read these rules and the legal-review warning, and I want this campaign to start sending.
          </label>
          <div className="flex gap-2">
            <button type="button" className={primary} disabled={!ack || !!busy} onClick={() => act("activate")}>
              {busy === "activate" && <Loader2 className="h-4 w-4 animate-spin" />} Activate
            </button>
            <button type="button" className={btn} onClick={() => setConfirming(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {preview && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl bg-muted/40 p-3">
            <p className="mb-1 text-xs font-semibold text-muted-foreground">Push</p>
            <p className="text-sm font-semibold">{preview.push.title}</p>
            <p className="text-sm">{preview.push.body}</p>
            <p className="mt-1 text-xs text-muted-foreground">Opens {preview.push.url}</p>
          </div>
          <div className="rounded-2xl bg-muted/40 p-3">
            <p className="mb-1 text-xs font-semibold text-muted-foreground">Email · {preview.email.subject}</p>
            {/* sandboxed: no script, no same-origin, no navigation */}
            <iframe title="Email preview" sandbox="" srcDoc={preview.email.html} className="h-[420px] w-full rounded-xl bg-white" />
          </div>
        </div>
      )}
    </div>
  );
}

/* ── analytics ────────────────────────────────────────────────────────────── */

function Report() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<{ lines: Line[]; partial: boolean } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async (d: number) => {
    const r = await api<{ report: { lines: Line[]; partial: boolean } }>(`/api/admin/notification-campaigns/report?days=${d}`);
    if (r.ok) setData(r.data.report);
    else setErr(r.error);
  }, []);
  useEffect(() => {
    void load(days);
  }, [days, load]);

  return (
    <div className="mt-6">
      <div className="mb-2 flex items-center gap-2">
        <h3 className="text-sm font-semibold">Delivery and clicks</h3>
        <select className="ml-auto rounded-lg bg-background px-2 py-1 text-xs ring-1 ring-inset ring-border" value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {[7, 30, 90, 180].map((d) => (
            <option key={d} value={d}>
              Last {d} days
            </option>
          ))}
        </select>
      </div>
      {err && <p className="text-xs text-rose-500">{err}</p>}
      {data?.partial && <p className="mb-2 text-xs text-amber-700 dark:text-amber-300">Partial data: the read stopped at its limit, so these numbers are a lower bound.</p>}
      {data && data.lines.length === 0 && <p className="text-xs text-muted-foreground">Nothing has been sent in this period.</p>}
      {data && data.lines.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="text-muted-foreground">
              <tr>
                <th className="py-1 pr-2">Campaign</th>
                <th className="pr-2">Channel</th>
                <th className="pr-2">Sent</th>
                <th className="pr-2">Skipped</th>
                <th className="pr-2">Failed</th>
                <th className="pr-2">Retries</th>
                <th className="pr-2">{/* email only: pushes are not click-tracked */}Clicks</th>
              </tr>
            </thead>
            <tbody>
              {data.lines.map((l) => (
                <tr key={`${l.campaign}-${l.channel}`} className="border-t border-border" title={Object.entries(l.reasons).map(([k, n]) => `${k} ${n}`).join(", ")}>
                  <td className="py-1.5 pr-2 font-medium">{l.campaign}</td>
                  <td className="pr-2">{l.channel}</td>
                  <td className="pr-2">{l.counts.sent ?? 0}</td>
                  <td className="pr-2">{l.counts.skipped ?? 0}</td>
                  <td className="pr-2">{l.counts.failed ?? 0}</td>
                  <td className="pr-2">{l.retries}</td>
                  <td className="pr-2">{l.channel === "email" ? `${l.clicked} (${Math.round(l.clickRate * 1000) / 10}%)` : "not tracked"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ── sends waiting for a human ────────────────────────────────────────────── */

function ReviewQueue() {
  const [items, setItems] = useState<ReviewItem[] | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await api<{ items: ReviewItem[] }>("/api/admin/notification-campaigns/deliveries");
    if (r.ok) setItems(r.data.items);
    else setMsg(r.error);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const post = async (body: Record<string, unknown>) => {
    const r = await api<{ ok: true }>("/api/admin/notification-campaigns/deliveries", { method: "POST", body: JSON.stringify(body) });
    setMsg(r.ok ? "Recorded." : r.error);
    await load();
  };

  return (
    <div className="mt-6">
      <h3 className="mb-1 text-sm font-semibold">Needs review</h3>
      <p className="mb-2 text-xs text-muted-foreground">Unverified sends may already have arrived, so they are never resent; mark them reviewed with a note. Only a send proven not delivered can be retried, once, and only if the member is still due.</p>
      {msg && <p className="mb-2 text-xs text-muted-foreground">{msg}</p>}
      {items && items.length === 0 && <p className="text-xs text-muted-foreground">Nothing waiting.</p>}
      <ul className="space-y-2">
        {(items ?? []).map((i) => (
          <li key={i.id} className="rounded-2xl p-3 text-xs ring-1 ring-inset ring-border">
            <p className="font-semibold">
              {i.campaign} · {i.channel} · {i.reason.replace(/_/g, " ")} · {i.attempts} attempt{i.attempts === 1 ? "" : "s"}
            </p>
            <p className="text-muted-foreground">{new Date(i.updatedAt).toLocaleString()}</p>
            {i.kind === "unverified" ? (
              <div className="mt-2 flex gap-2">
                <input className={cn(input, "py-1.5 text-xs")} placeholder="What you checked" value={notes[i.id] ?? ""} onChange={(e) => setNotes((n) => ({ ...n, [i.id]: e.target.value }))} />
                <button type="button" className={btn} onClick={() => post({ action: "review", id: i.id, note: notes[i.id] ?? "" })}>
                  Mark reviewed
                </button>
              </div>
            ) : (
              <button type="button" className={cn(btn, "mt-2")} onClick={() => post({ action: "retry", id: i.id })}>
                Allow one more attempt
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
