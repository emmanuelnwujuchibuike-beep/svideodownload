"use client";

import { announceSaved } from "@/features/app-shell/use-refresh-after-save";
import { useState } from "react";

import { cn } from "@/lib/utils";

/**
 * A card of notification rows, each with its own push / email switches (Phase 3, 2026-11-03) — the same look and
 * the same save rules as PushEmailSwitches (features/account/push-email-switches.tsx): a switch moves at once,
 * says "Saved" only once the server has it, and goes back (and says so) if the save fails. Turning one switch
 * never changes another — two switches per row give the four choices: both, push only, email only, neither.
 *
 * Every switch names its save target as DATA (the page is a server component and passes no functions):
 *   { field: "messageEmail" }                         → PATCH { messageEmail: on }
 *   { field: "marketingEmail" }                       → PATCH { marketingEmail: on }
 *   { engagement: { category, channel } }             → PATCH { engagementChannel: { category, channel, on } }
 * All three are the signed-in member's own row on the server (app/api/notification-settings).
 */

export type SwitchTarget = { field: "messageEmail" | "marketingEmail" } | { engagement: { category: string; channel: "push" | "email" } };

export interface SwitchSpec {
  id: string;
  label: string;
  on: boolean;
  target: SwitchTarget;
}

export interface RowSpec {
  id: string;
  title: string;
  desc: string;
  switches: SwitchSpec[];
  /** shown under the row, e.g. "You haven't chosen yet." */
  hint?: string;
}

const bodyFor = (t: SwitchTarget, on: boolean) => ("field" in t ? { [t.field]: on } : { engagementChannel: { ...t.engagement, on } });

export function ChannelSwitchCard({ id, title, blurb, rows, notes = [], ready = true }: { id: string; title: string; blurb: string; rows: RowSpec[]; notes?: string[]; ready?: boolean }) {
  const all = rows.flatMap((r) => r.switches.map((s) => [s.id, s.on] as const));
  const [on, setOn] = useState<Record<string, boolean>>(() => Object.fromEntries(all));
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  // one line for the latest outcome: a later save that works replaces an earlier error
  const [status, setStatus] = useState<{ error: boolean; text: string }>({ error: false, text: "" });

  const toggle = async (s: SwitchSpec, rowTitle: string) => {
    if (saving[s.id] || !ready) return;
    const next = !on[s.id];
    setOn((o) => ({ ...o, [s.id]: next }));
    setSaving((x) => ({ ...x, [s.id]: true }));
    setStatus({ error: false, text: `Saving ${rowTitle} — ${s.label.toLowerCase()}…` });
    const res = await fetch("/api/notification-settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(bodyFor(s.target, next)) }).catch(() => null);
    setSaving((x) => ({ ...x, [s.id]: false }));
    if (res?.ok) {
      announceSaved();
      setStatus({ error: false, text: `Saved. ${rowTitle} — ${s.label.toLowerCase()} ${next ? "on" : "off"}.` });
      return;
    }
    setOn((o) => ({ ...o, [s.id]: !next }));
    const j = (await res?.json().catch(() => null)) as { error?: string } | null;
    setStatus({ error: true, text: j?.error ?? "Couldn't save. Try again." });
  };

  return (
    <section aria-labelledby={`${id}-title`} className="ex-card mb-4 px-4 py-4">
      <h2 id={`${id}-title`} className="text-[15px] font-semibold">
        {title}
      </h2>
      <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{blurb}</p>
      <div className="mt-2 divide-y divide-border">
        {rows.map((r) => (
          <div key={r.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 py-2.5">
            <div className="min-w-0 flex-1 basis-56">
              <h3 id={`${id}-${r.id}-title`} className="text-[14px] font-semibold">
                {r.title}
              </h3>
              <p id={`${id}-${r.id}-desc`} className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">
                {r.desc}
              </p>
              {r.hint ? <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">{r.hint}</p> : null}
            </div>
            <div className="flex shrink-0 items-start gap-4">
              {r.switches.map((s) => (
                <div key={s.id} className="flex flex-col items-center gap-1">
                  <span id={`${id}-${s.id}-label`} className="text-[11.5px] font-semibold text-muted-foreground">
                    {s.label}
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={on[s.id]}
                    aria-labelledby={`${id}-${r.id}-title ${id}-${s.id}-label`}
                    aria-describedby={`${id}-${r.id}-desc`}
                    aria-busy={!!saving[s.id]}
                    disabled={!ready}
                    onClick={() => void toggle(s, r.title)}
                    className="ex-switch"
                  />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
      {notes.length ? (
        <ul className="mt-2 space-y-1">
          {notes.map((n) => (
            <li key={n} className="text-[12px] leading-relaxed text-muted-foreground">
              {n}
            </li>
          ))}
        </ul>
      ) : null}
      <p aria-live="polite" className={cn("mt-1 min-h-[1.1rem] text-[12.5px] font-medium", status.error ? "text-rose-600 dark:text-rose-400" : "text-muted-foreground")}>
        {!ready ? "These switches arrive with the next update." : status.text}
      </p>
    </section>
  );
}
