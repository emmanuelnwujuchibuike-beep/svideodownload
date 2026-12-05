"use client";

import { Loader2, Users } from "lucide-react";
import { useEffect, useState } from "react";

import { monthlyUsersLine } from "@/lib/ads-site/monthly-users-line";
import { cn } from "@/lib/utils";

/**
 * Admin → Ads → Monthly users (owner, 2026-12-05): the one number behind "Over ___ users monthly" on ad.frenzsave.com.
 * Raise it as the ecosystem grows; 0 hides the line.
 */
export function MonthlyUsersEditor() {
  const [loaded, setLoaded] = useState(false);
  const [value, setValue] = useState("");
  const [saved, setSaved] = useState(0);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await fetch("/api/admin/monthly-users", { cache: "no-store" });
        const j = (await res.json()) as { users?: number; error?: string };
        if (!res.ok) throw new Error(j.error ?? "Couldn't load the number.");
        setSaved(j.users ?? 0);
        setValue(j.users ? String(j.users) : "");
      } catch (e) {
        setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't load the number." });
      } finally {
        setLoaded(true);
      }
    })();
  }, []);

  const typed = Number(value.replace(/[,\s]/g, "") || "0");
  const valid = Number.isInteger(typed) && typed >= 0;

  const save = async () => {
    if (saving) return;
    if (!valid) return setMsg({ ok: false, text: "Enter a whole number (0 hides the line)." });
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/monthly-users", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ users: typed }) });
      const j = (await res.json().catch(() => ({}))) as { users?: number; error?: string };
      if (!res.ok) throw new Error(j.error ?? "Couldn't save.");
      setSaved(j.users ?? typed);
      setMsg({ ok: true, text: j.users ? "Saved — ad.frenzsave.com shows it on its next visit." : "Saved — the line is hidden." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't save." });
    } finally {
      setSaving(false);
    }
  };

  if (!loaded) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading…
      </p>
    );
  }

  const preview = valid ? monthlyUsersLine(typed) : null;
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <Users className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-bold">Monthly users</h3>
          <p className="text-[12.5px] text-muted-foreground">The number in &ldquo;Over ___ users monthly&rdquo; on ad.frenzsave.com — every Frenzsave site together. Raise it as you grow; 0 hides the line.</p>
        </div>
      </div>
      <label className="mt-4 block text-[12px] font-semibold text-muted-foreground">
        Users a month
        <input
          inputMode="numeric"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="e.g. 50000"
          className="mt-1 block h-11 w-full rounded-xl border border-border bg-background px-3 text-[15px] font-semibold text-foreground outline-none focus:ring-2 focus:ring-primary/40 sm:max-w-xs"
        />
      </label>
      <p className="mt-2 text-[12.5px] text-muted-foreground">Shows as: {preview ? <strong className="text-foreground">{preview}</strong> : "nothing (hidden)"}</p>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" disabled={saving} onClick={() => void save()} className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-[13px] font-semibold text-primary-foreground disabled:opacity-60">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save
        </button>
        <span className="text-[12.5px] text-muted-foreground">Live now: {monthlyUsersLine(saved) ?? "hidden"}</span>
      </div>
      {msg ? <p className={cn("mt-3 text-[12.5px] font-medium", msg.ok ? "text-emerald-600" : "text-rose-500")}>{msg.text}</p> : null}
    </section>
  );
}
