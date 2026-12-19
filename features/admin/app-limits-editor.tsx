"use client";

import { Loader2, Smartphone } from "lucide-react";
import { useEffect, useState } from "react";

import { Switch } from "@/components/ui/switch";
import { type AppLimitSettings, isAdmobUnit, MAX_MONTHLY_SAVES } from "@/lib/downloads/app-limits-config";
import { SITE_URL } from "@/lib/site";
import { cn } from "@/lib/utils";

/**
 * Admin → App saves & ads (owner 2026-12-19: "set in admin dashboard where I can set limit for app and website
 * separately"). The APP's numbers only: the website's download limits are the Download limits tab and are untouched
 * by this form. Enforced server-side in /api/v1/app/media/file (claim_app_save_monthly); the app only draws them.
 *
 * Imports the CONFIG module (pure), never lib/downloads/app-limits (server-only).
 */
export function AppLimitsEditor() {
  const [state, setState] = useState<AppLimitSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/admin/app-limits", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { settings?: AppLimitSettings; error?: string }) => {
        if (!live) return;
        if (j.settings) setState(j.settings);
        else setMsg({ ok: false, text: j.error ?? "Couldn't load." });
      })
      .catch(() => live && setMsg({ ok: false, text: "Network error." }));
    return () => {
      live = false;
    };
  }, []);

  if (!state) return <p className={cn("text-xs", msg ? "text-red-400" : "text-muted-foreground")}>{msg?.text ?? "Loading…"}</p>;

  const set = <K extends keyof AppLimitSettings>(k: K, v: AppLimitSettings[K]) => setState((s) => (s ? { ...s, [k]: v } : s));
  const badUnit = (v: string) => v.trim() !== "" && !isAdmobUnit(v);
  const invalid = badUnit(state.admobIosRewardedUnit) || badUnit(state.admobAndroidRewardedUnit);

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/app-limits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(state),
      });
      const json = (await res.json()) as { settings?: AppLimitSettings; error?: string };
      if (res.ok && json.settings) setState(json.settings);
      setMsg(res.ok ? { ok: true, text: "Saved. The app picks it up within a minute." } : { ok: false, text: json.error ?? "Failed." });
    } catch {
      setMsg({ ok: false, text: "Network error." });
    } finally {
      setBusy(false);
    }
  };

  const input = "h-10 w-full rounded-xl bg-background px-3 text-sm outline-none ring-1 ring-inset ring-border focus:ring-2 focus:ring-primary";
  const label = "mb-1 block text-xs font-medium text-muted-foreground";
  const num = (v: string, min: number, max: number) => Math.max(min, Math.min(max, Math.floor(Number(v) || 0)));

  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <h2 className="mb-1 flex items-center gap-2 font-semibold text-[15px]">
        <Smartphone className="h-4 w-4 text-primary" /> App saves &amp; ads
      </h2>
      <p className="mb-4 text-sm text-muted-foreground">
        For the iOS and Android app only. Free members must be signed in, get this many saves a month (counted for the account and the
        phone together, back on the 1st, UTC), and watch a reward ad before each save. Pro and Business are never limited here and never
        see these ads. The website&apos;s limits are in <b>Download limits</b> and are separate.
      </p>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={label} htmlFor="app-monthly">
            Free saves per month (app)
          </label>
          <input
            id="app-monthly"
            type="number"
            min={0}
            max={MAX_MONTHLY_SAVES}
            className={input}
            value={state.freeMonthlySaves}
            onChange={(e) => set("freeMonthlySaves", num(e.target.value, 0, MAX_MONTHLY_SAVES))}
          />
          <p className="mt-1 text-[11px] text-muted-foreground">0 = free members can&apos;t save in the app.</p>
        </div>
        <div>
          <label className={label} htmlFor="app-campaign-secs">
            Frenz ad: seconds before reward
          </label>
          <input
            id="app-campaign-secs"
            type="number"
            min={5}
            max={60}
            className={input}
            value={state.campaignMinSeconds}
            onChange={(e) => set("campaignMinSeconds", num(e.target.value, 5, 60))}
          />
        </div>
      </div>

      <div className="mt-4 space-y-3">
        <Row title="Reward ad before each free save" hint="Off: free saves need no ad (the monthly limit still applies).">
          <Switch checked={state.rewardAdRequired} onChange={() => set("rewardAdRequired", !state.rewardAdRequired)} label="Reward ad before each free save" />
        </Row>
        <Row title="Frenz campaign when AdMob has no ad" hint="Plays an active video campaign from the Frenz ad platform. With neither, the save goes through without an ad.">
          <Switch checked={state.campaignFallback} onChange={() => set("campaignFallback", !state.campaignFallback)} label="Frenz campaign fallback" />
        </Row>
        <Row
          title="Only AdMob server verification grants a reward"
          hint="Turn on once Server-side verification is set in AdMob with the callback URL below. Off: the app's own 'reward earned' is accepted."
        >
          <Switch checked={state.requireAdmobSsv} onChange={() => set("requireAdmobSsv", !state.requireAdmobSsv)} label="Require AdMob server-side verification" />
        </Row>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {(
          [
            ["admobIosRewardedUnit", "AdMob rewarded unit — iOS"],
            ["admobAndroidRewardedUnit", "AdMob rewarded unit — Android"],
          ] as const
        ).map(([k, title]) => (
          <div key={k}>
            <label className={label} htmlFor={`app-${k}`}>
              {title}
            </label>
            <input
              id={`app-${k}`}
              type="text"
              placeholder="ca-app-pub-0000000000000000/0000000000"
              className={cn(input, badUnit(state[k]) && "ring-red-400")}
              value={state[k]}
              onChange={(e) => set(k, e.target.value)}
            />
            {badUnit(state[k]) ? <p className="mt-1 text-[11px] text-red-400">Not an AdMob unit id.</p> : null}
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Empty = AdMob off on that platform (the Frenz campaign plays instead). AdMob also needs its app id in the app build. SSV callback URL:{" "}
        <code className="rounded bg-secondary px-1 text-[11px]">{SITE_URL}/api/admob/ssv</code>
      </p>

      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={busy || invalid}
          className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save app settings
        </button>
        {msg ? <span className={cn("text-sm", msg.ok ? "text-green-500" : "text-red-400")}>{msg.text}</span> : null}
      </div>
    </section>
  );
}

function Row({ title, hint, children }: { title: string; hint: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-2xl border border-border/70 bg-background/50 px-3 py-2.5">
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">{title}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
      </div>
      {children}
    </div>
  );
}
