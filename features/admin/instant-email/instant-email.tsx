"use client";

import { Check, Loader2, Mail, Send, Users, User, UserPlus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { MAX_PICKED, PRESET_SENDERS, SENDER_DOMAIN, validLocalPart, type AudienceMode } from "@/lib/email/admin-send-input";
import { adminFindRecipients } from "@/lib/support/actions";
import type { SupportRecipient } from "@/lib/support/chat";
import { cn } from "@/lib/utils";

/**
 * "Send email now" (owner, 2026-11-28): an email that goes out the moment the admin taps Send — to every member, to
 * members picked by hand, or to one member or address — from hello@, support@ or any @frenzsave.com sender. No
 * campaign, no schedule. The server (POST /api/admin/email/send) skips members who turned email off when sending to
 * many, and reports exactly what Resend accepted.
 *
 * One `sendId` per composed email, minted once: tapping Send twice, or "Finish sending" after a time-out, never
 * delivers the same batch twice. It changes only when the admin starts a new email.
 */

type Result = { sent: number; failed: number; optedOut: number; noEmail: number; notStarted: number; to?: string; from: string };
const looksLikeEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(s.trim());
const nameOf = (m: SupportRecipient) => m.displayName || (m.handle ? `@${m.handle}` : m.email || "Member");
const field = "h-11 w-full rounded-2xl border border-border/70 bg-background px-4 text-sm outline-none ring-primary/40 transition focus:ring-2";
const newId = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(16).padStart(8, "0").slice(-8)}-0000-4000-8000-${Math.random().toString(16).slice(2, 14).padEnd(12, "0")}`);

export function InstantEmail() {
  const [sendId, setSendId] = useState(newId);
  const [sender, setSender] = useState<string>("hello");
  const [customLocal, setCustomLocal] = useState("");
  const [senderName, setSenderName] = useState("Frenz");
  const [mode, setMode] = useState<AudienceMode>("all");
  const [picked, setPicked] = useState<SupportRecipient[]>([]);
  const [one, setOne] = useState<{ kind: "member"; member: SupportRecipient } | { kind: "email"; email: string } | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SupportRecipient[]>([]);
  const [searching, setSearching] = useState(false);
  const [subject, setSubject] = useState("");
  const [heading, setHeading] = useState("");
  const [body, setBody] = useState("");
  const [ctaLabel, setCtaLabel] = useState("");
  const [ctaHref, setCtaHref] = useState("");
  const [withEmail, setWithEmail] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const seq = useRef(0);

  const local = sender === "custom" ? customLocal.trim().toLowerCase() : sender;
  const localOk = validLocalPart(local);

  // the "All members" count, read once when the panel opens (never polled)
  useEffect(() => {
    let live = true;
    fetch("/api/admin/email/send", { credentials: "same-origin", cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { withEmail?: number | null } | null) => live && setWithEmail(j?.withEmail ?? null))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  // member search: after typing pauses, from two characters — never per keystroke
  const searchOpen = mode === "members" || (mode === "one" && !one);
  useEffect(() => {
    const q = query.trim();
    if (!searchOpen || q.length < 2) {
      setResults([]);
      return;
    }
    const mine = ++seq.current;
    const t = window.setTimeout(async () => {
      setSearching(true);
      const found = await adminFindRecipients(q).catch(() => []);
      if (mine !== seq.current) return;
      setResults(found);
      setSearching(false);
    }, 350);
    return () => window.clearTimeout(t);
  }, [query, searchOpen]);

  const pickPreset = (l: string) => {
    setSender(l);
    const preset = PRESET_SENDERS.find((p) => p.local === l);
    if (preset) setSenderName(preset.name);
  };

  const audienceReady = mode === "all" ? true : mode === "members" ? picked.length > 0 : !!one;
  const ctaOk = !ctaLabel.trim() && !ctaHref.trim() ? true : ctaLabel.trim().length >= 2 && (/^\/(?!\/)/.test(ctaHref.trim()) || /^https:\/\//.test(ctaHref.trim()));
  const canSend = localOk && audienceReady && subject.trim().length >= 2 && body.trim().length >= 2 && ctaOk && !sending;
  const audienceLabel = mode === "all" ? `all members${withEmail != null ? ` (${withEmail.toLocaleString()} with an email)` : ""}` : mode === "members" ? `${picked.length} member${picked.length === 1 ? "" : "s"}` : one?.kind === "member" ? nameOf(one.member) : (one?.email ?? "");

  const send = async () => {
    if (!canSend) return;
    // many people at once: a second tap confirms, so one slip never emails everyone
    if (mode !== "one" && !confirming) {
      setConfirming(true);
      return;
    }
    setConfirming(false);
    setSending(true);
    setError(null);
    const audience =
      mode === "all"
        ? { mode }
        : mode === "members"
          ? { mode, userIds: picked.map((m) => m.id) }
          : { mode, ...(one?.kind === "member" ? { userId: one.member.id, email: null } : { userId: null, email: one?.kind === "email" ? one.email : null }) };
    try {
      const res = await fetch("/api/admin/email/send", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sendId,
          from: { local, name: senderName },
          audience,
          subject,
          heading,
          body,
          cta: ctaLabel.trim() && ctaHref.trim() ? { label: ctaLabel, href: ctaHref } : null,
        }),
      });
      const j = (await res.json().catch(() => null)) as (Result & { error?: string; result?: Result }) | null;
      if (res.status === 423) setError("The dashboard is locked — unlock it and send again.");
      else if (!res.ok) {
        setError(j?.error ?? "Nothing was sent. Try again.");
        if (j?.result && j.result.sent > 0) setResult(j.result);
      } else if (j) setResult(j);
    } catch {
      setError("The connection dropped. Tap Send again — anything already sent will not be sent twice.");
    }
    setSending(false);
  };

  const startNew = () => {
    setSendId(newId());
    setResult(null);
    setError(null);
    setSubject("");
    setHeading("");
    setBody("");
    setCtaLabel("");
    setCtaHref("");
    setPicked([]);
    setOne(null);
    setQuery("");
  };

  if (result && result.notStarted === 0 && result.failed === 0) {
    return (
      <section className="rounded-2xl border border-border bg-card p-4">
        <div className="flex flex-col items-center gap-2 py-4 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/10 text-emerald-600">
            <Check className="h-6 w-6" />
          </span>
          <p className="text-sm font-bold">{result.to ? `Email sent to ${result.to}` : `Email sent to ${result.sent.toLocaleString()} member${result.sent === 1 ? "" : "s"}`}</p>
          <p className="text-xs text-muted-foreground">From {result.from}</p>
          <Counts r={result} />
          <button type="button" onClick={startNew} className="mt-2 rounded-full bg-secondary px-4 py-2 text-xs font-semibold transition active:scale-95">
            New email
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-card p-4">
      <div className="flex items-center gap-2">
        <Mail className="h-4 w-4 text-primary" />
        <h2 className="font-semibold text-[15px]">Send email now</h2>
        <span className="text-xs text-muted-foreground">goes out the moment you tap Send — no campaign, no schedule</span>
      </div>

      {/* From */}
      <div>
        <label className="mb-1 block text-xs font-semibold text-muted-foreground">From</label>
        <div className="flex flex-wrap gap-2">
          {PRESET_SENDERS.map((p) => (
            <Chip key={p.local} on={sender === p.local} onClick={() => pickPreset(p.local)}>
              {p.local}@{SENDER_DOMAIN}
            </Chip>
          ))}
          <Chip on={sender === "custom"} onClick={() => setSender("custom")}>
            Custom…
          </Chip>
        </div>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {sender === "custom" ? (
            <div className="flex items-center rounded-2xl border border-border/70 bg-background pr-4 ring-primary/40 focus-within:ring-2">
              <input value={customLocal} onChange={(e) => setCustomLocal(e.target.value)} placeholder="news" aria-label="Sender address" className="h-11 min-w-0 flex-1 rounded-2xl bg-transparent px-4 text-sm outline-none" />
              <span className="shrink-0 text-sm text-muted-foreground">@{SENDER_DOMAIN}</span>
            </div>
          ) : null}
          <input value={senderName} onChange={(e) => setSenderName(e.target.value)} maxLength={40} placeholder="Sender name (e.g. Frenz)" aria-label="Sender name" className={field} />
        </div>
        {sender === "custom" && customLocal && !localOk ? <p className="mt-1 px-1 text-[11px] text-rose-600">Letters, digits, dots or dashes only.</p> : null}
        <p className="mt-1 px-1 text-[11px] text-muted-foreground">Replies go to support@{SENDER_DOMAIN}.</p>
      </div>

      {/* To */}
      <div>
        <label className="mb-1 block text-xs font-semibold text-muted-foreground">To</label>
        <div className="flex flex-wrap gap-2">
          <Chip on={mode === "all"} onClick={() => { setMode("all"); setConfirming(false); }}>
            <Users className="h-3.5 w-3.5" /> All members{withEmail != null ? ` · ${withEmail.toLocaleString()}` : ""}
          </Chip>
          <Chip on={mode === "members"} onClick={() => { setMode("members"); setConfirming(false); }}>
            <UserPlus className="h-3.5 w-3.5" /> Some members
          </Chip>
          <Chip on={mode === "one"} onClick={() => { setMode("one"); setConfirming(false); }}>
            <User className="h-3.5 w-3.5" /> One person
          </Chip>
        </div>

        {mode === "members" && picked.length > 0 ? (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {picked.map((m) => (
              <span key={m.id} className="flex items-center gap-1 rounded-full bg-secondary py-1 pl-3 pr-1 text-xs font-semibold">
                {nameOf(m)}
                <button type="button" aria-label={`Remove ${nameOf(m)}`} onClick={() => setPicked((p) => p.filter((x) => x.id !== m.id))} className="rounded-full p-0.5 text-muted-foreground hover:bg-background">
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        {mode === "one" && one ? (
          <div className="mt-2 flex items-center gap-2 rounded-2xl border border-border/70 bg-background px-3 py-2">
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{one.kind === "member" ? `${nameOf(one.member)}${one.member.email ? ` · ${one.member.email}` : ""}` : one.email}</span>
            <button type="button" onClick={() => setOne(null)} aria-label="Change recipient" className="rounded-full p-1 text-muted-foreground transition hover:bg-secondary">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : null}

        {searchOpen ? (
          <div className="mt-2">
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={mode === "one" ? "@handle, name or any email address" : "Add members by @handle, name or email"} className={field} />
            {searching ? (
              <p className="mt-2 flex items-center gap-1.5 px-1 text-xs text-muted-foreground">
                <Loader2 className="h-3 w-3 animate-spin" /> Searching…
              </p>
            ) : null}
            <RecipientList
              results={results.filter((m) => !picked.some((p) => p.id === m.id))}
              typedEmail={mode === "one" && looksLikeEmail(query) && !results.some((r) => r.email?.toLowerCase() === query.trim().toLowerCase()) ? query.trim() : null}
              onPick={(m) => {
                if (mode === "one") setOne({ kind: "member", member: m });
                else if (picked.length < MAX_PICKED) setPicked((p) => [...p, m]);
                setQuery("");
              }}
              onPickEmail={(email) => {
                setOne({ kind: "email", email });
                setQuery("");
              }}
            />
          </div>
        ) : null}
        {mode !== "one" ? <p className="mt-1 px-1 text-[11px] text-muted-foreground">Members who turned email off are skipped. Each email has an unsubscribe link.</p> : null}
      </div>

      {/* The email */}
      <div className="space-y-2">
        <label className="block text-xs font-semibold text-muted-foreground">Email</label>
        <input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={150} placeholder="Subject" aria-label="Subject" className={field} />
        <input value={heading} onChange={(e) => setHeading(e.target.value)} maxLength={120} placeholder="Heading inside the email (optional — the subject if empty)" aria-label="Heading" className={field} />
        <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={6000} rows={8} placeholder="Write your message…" aria-label="Message" className="w-full resize-y rounded-2xl border border-border/70 bg-background px-4 py-3 text-sm leading-relaxed outline-none ring-primary/40 transition focus:ring-2" />
        <div className="grid gap-2 sm:grid-cols-2">
          <input value={ctaLabel} onChange={(e) => setCtaLabel(e.target.value)} maxLength={40} placeholder="Button text (optional)" aria-label="Button text" className={field} />
          <input value={ctaHref} onChange={(e) => setCtaHref(e.target.value)} maxLength={400} placeholder="Button link: /ai or https://…" aria-label="Button link" className={field} />
        </div>
        {!ctaOk ? <p className="px-1 text-[11px] text-rose-600">A button needs text and a link starting with / or https://.</p> : null}
        <p className="px-1 text-[11px] text-muted-foreground">Sent in the Frenz email template, starting “Hi {"{first name}"},”.</p>
      </div>

      {result ? <Counts r={result} /> : null}
      {error ? <p className="px-1 text-xs font-medium text-rose-600">{error}</p> : null}

      <button
        type="button"
        onClick={() => void send()}
        disabled={!canSend}
        className={cn(
          "flex h-11 w-full items-center justify-center gap-2 rounded-2xl text-sm font-semibold text-white shadow-md transition active:scale-[0.99] disabled:opacity-40",
          confirming ? "bg-rose-600" : "bg-gradient-to-br from-blue-600 to-violet-600",
        )}
      >
        {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
        {sending ? "Sending…" : confirming ? `Tap again to send to ${audienceLabel} now` : result && (result.notStarted > 0 || result.failed > 0) ? "Finish sending" : `Send to ${audienceLabel || "…"}`}
      </button>
      {confirming ? (
        <button type="button" onClick={() => setConfirming(false)} className="w-full text-center text-xs font-semibold text-muted-foreground">
          Cancel
        </button>
      ) : null}
    </section>
  );
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on} className={cn("flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition active:scale-95", on ? "border-primary bg-primary/10 text-primary" : "border-border/70 text-muted-foreground hover:bg-secondary")}>
      {children}
    </button>
  );
}

function Counts({ r }: { r: Result }) {
  const parts = [
    `${r.sent.toLocaleString()} sent`,
    r.optedOut ? `${r.optedOut.toLocaleString()} skipped (turned email off)` : null,
    r.noEmail ? `${r.noEmail.toLocaleString()} have no email` : null,
    r.failed ? `${r.failed.toLocaleString()} refused by Resend` : null,
    r.notStarted ? `${r.notStarted.toLocaleString()} not sent yet — tap Finish sending` : null,
  ].filter(Boolean);
  return <p className="text-center text-xs text-muted-foreground">{parts.join(" · ")}</p>;
}

function RecipientList({ results, typedEmail, onPick, onPickEmail }: { results: SupportRecipient[]; typedEmail: string | null; onPick: (m: SupportRecipient) => void; onPickEmail: (email: string) => void }) {
  if (!results.length && !typedEmail) return null;
  return (
    <ul className="mt-2 overflow-hidden rounded-2xl border border-border/60">
      {results.map((m) => (
        <li key={m.id}>
          <button type="button" onClick={() => onPick(m)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-secondary/60">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br from-blue-500 to-violet-600 text-xs font-bold text-white">
              {m.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={m.avatarUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                nameOf(m).replace(/^@/, "").charAt(0).toUpperCase()
              )}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{nameOf(m)}</span>
              <span className="block truncate text-xs text-muted-foreground">{[m.handle ? `@${m.handle}` : null, m.email].filter(Boolean).join(" · ") || "no email on file"}</span>
            </span>
          </button>
        </li>
      ))}
      {typedEmail ? (
        <li>
          <button type="button" onClick={() => onPickEmail(typedEmail)} className={cn("flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-secondary/60", results.length > 0 && "border-t border-border/60")}>
            <Mail className="h-4 w-4 text-muted-foreground" />
            <span className="text-sm">
              Send to <span className="font-semibold">{typedEmail}</span>
            </span>
          </button>
        </li>
      ) : null}
    </ul>
  );
}
