"use client";

import { Loader2, Megaphone, Search, X } from "lucide-react";
import { useEffect, useState } from "react";

import type { Broadcast, BroadcastTargetPlan } from "@/lib/social/broadcasts";
import { cn } from "@/lib/utils";

const TARGETS: { value: BroadcastTargetPlan; label: string }[] = [
  { value: "all", label: "Everyone" },
  { value: "free", label: "Free plan" },
  { value: "pro", label: "Pro plan" },
  { value: "business", label: "Business plan" },
  // 0335: members picked by name
  { value: "people", label: "Chosen people" },
];

interface Person {
  id: string;
  handle: string | null;
  display_name: string | null;
}

/** Admin broadcast alerts (Part 4) — plan-tier targeting, real fan-out via the existing notifications + Web Push pipeline. */
export function BroadcastComposer({ initialBroadcasts }: { initialBroadcasts: Broadcast[] }) {
  const [history, setHistory] = useState(initialBroadcasts);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [target, setTarget] = useState<BroadcastTargetPlan>("all");
  const [sponsored, setSponsored] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // 0335: "Chosen people" — a search over every account, the picked ones as chips
  const [picked, setPicked] = useState<Person[]>([]);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Person[]>([]);
  const [searching, setSearching] = useState(false);
  useEffect(() => {
    if (target !== "people" || q.trim().length < 2) {
      setFound([]);
      return;
    }
    let alive = true;
    // one search after typing stops — never a request per keystroke
    const t = window.setTimeout(() => {
      setSearching(true);
      void fetch(`/api/admin/users?q=${encodeURIComponent(q.trim())}`, { cache: "no-store" })
        .then((r) => (r.ok ? (r.json() as Promise<{ users?: Person[] }>) : null))
        .then((d) => alive && setFound((d?.users ?? []).slice(0, 8)))
        .catch(() => {})
        .finally(() => alive && setSearching(false));
    }, 350);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, [q, target]);
  const nameOf = (p: Person) => p.display_name || (p.handle ? `@${p.handle}` : "Member");

  const send = async () => {
    if (!title.trim() || !body.trim() || busy) return;
    if (target === "people" && !picked.length) {
      setMsg({ ok: false, text: "Pick at least one person." });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/broadcast", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim(), body: body.trim(), targetPlan: target, sponsored, userIds: target === "people" ? picked.map((p) => p.id) : [] }),
      });
      const json = await res.json();
      if (!res.ok) {
        setMsg({ ok: false, text: json.error ?? "Failed." });
        return;
      }
      setMsg({ ok: true, text: `Sent now to ${json.sent} ${json.sent === 1 ? "member" : "members"}.` });
      setTitle("");
      setBody("");
      setPicked([]);
      setQ("");
      const fresh = await fetch("/api/admin/broadcast").then((r) => (r.ok ? r.json() : null));
      if (fresh?.broadcasts) setHistory(fresh.broadcasts);
    } catch {
      setMsg({ ok: false, text: "Network error." });
    } finally {
      setBusy(false);
    }
  };

  const input = "w-full rounded-xl bg-background px-3 py-2.5 text-sm outline-none ring-1 ring-inset ring-border focus:ring-2 focus:ring-primary";
  const label = "mb-1 block text-xs font-medium text-muted-foreground";

  return (
    <section className="mt-6 rounded-2xl border border-border bg-card p-4">
      <h2 className="mb-1 flex items-center gap-2 font-semibold text-[15px]">
        <Megaphone className="h-4 w-4 text-primary" /> Broadcast message
      </h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Sends now — no scheduling. Members who are online see it on screen at once. An installed app gets a push straight away. Everyone else
        sees it on screen the moment they open Frenz, and it stays in their notifications.
      </p>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label className={label}>Title</label>
          <input className={input} value={title} onChange={(e) => setTitle(e.target.value.slice(0, 120))} placeholder="Scheduled maintenance tonight" />
        </div>
        <div>
          <label className={label}>Target</label>
          <select className={input} value={target} onChange={(e) => setTarget(e.target.value as BroadcastTargetPlan)}>
            {TARGETS.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      {target === "people" ? (
        <div className="mt-3">
          <label className={label}>People ({picked.length})</label>
          {picked.length ? (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {picked.map((p) => (
                <span key={p.id} className="inline-flex items-center gap-1 rounded-full bg-primary/10 py-1 pl-3 pr-1 text-xs font-medium">
                  {nameOf(p)}
                  <button type="button" aria-label={`Remove ${nameOf(p)}`} onClick={() => setPicked((l) => l.filter((x) => x.id !== p.id))} className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-primary/15">
                    <X className="h-3.5 w-3.5" aria-hidden />
                  </button>
                </span>
              ))}
            </div>
          ) : null}
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <input className={cn(input, "pl-9")} value={q} onChange={(e) => setQ(e.target.value.slice(0, 60))} placeholder="Search by name or @handle" />
            {searching ? <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" aria-hidden /> : null}
          </div>
          {found.length ? (
            <ul className="mt-1.5 divide-y divide-border/60 overflow-hidden rounded-xl border border-border">
              {found.map((p) => {
                const on = picked.some((x) => x.id === p.id);
                return (
                  <li key={p.id}>
                    <button
                      type="button"
                      disabled={on}
                      onClick={() => setPicked((l) => (l.some((x) => x.id === p.id) ? l : [...l, p]))}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-muted/50 disabled:opacity-50"
                    >
                      <span className="min-w-0 truncate">
                        <span className="font-medium">{p.display_name || "Member"}</span>
                        {p.handle ? <span className="text-muted-foreground"> @{p.handle}</span> : null}
                      </span>
                      <span className="shrink-0 text-xs font-semibold text-primary">{on ? "Added" : "Add"}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="mt-3">
        <label className={label}>Message</label>
        <textarea
          className={cn(input, "min-h-20 resize-none")}
          value={body}
          onChange={(e) => setBody(e.target.value.slice(0, 500))}
          placeholder="Frenz will be briefly unavailable at 2am UTC for an upgrade."
        />
      </div>

      <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-xl border border-border/70 bg-background/50 p-3">
        <input
          type="checkbox"
          checked={sponsored}
          onChange={(e) => setSponsored(e.target.checked)}
          className="mt-0.5 h-4 w-4 accent-primary"
        />
        <span className="text-sm">
          <span className="font-medium">Sponsored / Ad</span>
          <span className="mt-0.5 block text-xs text-muted-foreground">
            Delivers with a clear “Sponsored” label on the notification. Leave off for a normal Frenz announcement.
          </span>
        </span>
      </label>

      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          onClick={send}
          disabled={busy || !title.trim() || !body.trim() || (target === "people" && !picked.length)}
          className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Send now
        </button>
        {msg ? <span className={cn("text-sm", msg.ok ? "text-green-500" : "text-red-400")}>{msg.text}</span> : null}
      </div>

      {history.length > 0 ? (
        <ul className="mt-5 divide-y divide-border/60 border-t border-border/60 pt-3">
          {history.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-4 py-2.5 text-sm">
              <span className="min-w-0 flex-1 truncate">
                <span className="font-medium">{b.title}</span> <span className="text-muted-foreground">· {b.targetPlan === "people" ? "chosen people" : b.targetPlan}</span>
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">
                {b.sentCount} sent · {new Date(b.createdAt).toLocaleDateString()}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
