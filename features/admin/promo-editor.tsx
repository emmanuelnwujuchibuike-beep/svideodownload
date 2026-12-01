"use client";

import { Gift, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import type { PromoDuration, PromoSettings } from "@/lib/monetization/promo";
import { cn } from "@/lib/utils";

import { SettingRow, SettingsCard } from "./ui/settings-kit";

const DURATION_LABELS: Record<PromoDuration, string> = {
  "1week": "1 week",
  "2weeks": "2 weeks",
  "1month": "1 month",
};

function fmtRemaining(endsAt: number): string {
  const ms = endsAt - Date.now();
  if (ms <= 0) return "ending now";
  const days = Math.floor(ms / 86_400_000);
  const hours = Math.floor((ms % 86_400_000) / 3_600_000);
  if (days > 0) return `${days}d ${hours}h left`;
  const mins = Math.floor((ms % 3_600_000) / 60_000);
  return hours > 0 ? `${hours}h ${mins}m left` : `${mins}m left`;
}

/**
 * "Set up a promo system where admin can activate a 1week or 1month or 2
 * weeks, depends on the promo, free pro plan for users in a certain period
 * and can turn it off at anytime" (owner, 2026-08-16).
 *
 * Every free-plan resolution (lib/monetization/plan.ts's `getUserPlan`)
 * checks this — while a promo is running, "free" resolves to "pro" site-
 * wide. It never touches an actual paying subscriber's real plan.
 */
export function PromoEditor({ initial }: { initial: PromoSettings }) {
  const router = useRouter();
  const [state, setState] = useState(initial);
  const [duration, setDuration] = useState<PromoDuration>("1week");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const isRunning = state.active && (state.endsAt === null || state.endsAt > Date.now());

  const activate = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/promo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "activate", duration }),
      });
      const json = await res.json();
      if (res.ok) {
        setState(json);
        setMsg({ ok: true, text: `Free Pro is on for ${DURATION_LABELS[duration]}.` });
        router.refresh();
      } else {
        setMsg({ ok: false, text: json.error ?? "Failed to activate." });
      }
    } catch {
      setMsg({ ok: false, text: "Network error." });
    } finally {
      setBusy(false);
    }
  };

  const deactivate = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/promo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "deactivate" }),
      });
      const json = await res.json();
      if (res.ok) {
        setState(json);
        setMsg({ ok: true, text: "Promo turned off." });
        router.refresh();
      } else {
        setMsg({ ok: false, text: json.error ?? "Failed to turn off." });
      }
    } catch {
      setMsg({ ok: false, text: "Network error." });
    } finally {
      setBusy(false);
    }
  };

  // owner 2026-12-01: the admin settings kit — one card, one row per setting
  return (
    <SettingsCard
      icon={<Gift />}
      title="Free Pro promo"
      subtitle="Every free or signed-out visitor gets Pro for a limited run (no ads, higher download caps, batch downloads). Never affects someone on a paid plan."
    >
      <SettingRow label="Status" hint={isRunning ? (state.endsAt !== null ? fmtRemaining(state.endsAt) : "No end date set") : "Off"}>
        {isRunning ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Live
          </span>
        ) : (
          <span className="text-sm font-semibold text-muted-foreground">Off</span>
        )}
      </SettingRow>
      {isRunning ? (
        <SettingRow label="Stop the promo">
          <button type="button" onClick={deactivate} disabled={busy} className="inline-flex min-h-[2.5rem] items-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-semibold text-white disabled:opacity-60">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Turn off
          </button>
        </SettingRow>
      ) : (
        <>
          <SettingRow label="How long">
            <div className="inline-flex rounded-xl bg-secondary/60 p-1">
              {(Object.keys(DURATION_LABELS) as PromoDuration[]).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDuration(d)}
                  className={cn("rounded-lg px-3 py-1.5 text-sm font-semibold transition", duration === d ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground")}
                >
                  {DURATION_LABELS[d]}
                </button>
              ))}
            </div>
          </SettingRow>
          <SettingRow label="Start the promo">
            <button type="button" onClick={activate} disabled={busy} className="inline-flex min-h-[2.5rem] items-center gap-2 rounded-xl bg-foreground px-4 text-sm font-semibold text-background disabled:opacity-60">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Activate
            </button>
          </SettingRow>
        </>
      )}
      {msg ? <p role="status" className={cn("pt-2 text-sm", msg.ok ? "text-emerald-700 dark:text-emerald-300" : "text-rose-700 dark:text-rose-300")}>{msg.text}</p> : null}
    </SettingsCard>
  );
}
