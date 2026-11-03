"use client";

import { useEffect, useState } from "react";

/**
 * "Renew from my wallet" for a plan paid from the Frenz Coin wallet (0321). Read once when shown; saving moves no money.
 * On: the 10-minute sweep buys the next period from the wallet in the plan's last day; a short wallet is told once by
 * push and email. Off: the plan simply ends at its end.
 */
export function PlanAutoRenewSwitch({ target }: { target: "ai_plan" | "site_plan" }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const ctl = new AbortController();
    fetch("/api/plans/auto-renew", { cache: "no-store", signal: ctl.signal })
      .then((r) => (r.ok ? (r.json() as Promise<{ autoRenew?: Record<string, boolean> }>) : null))
      .then((j) => setOn(j?.autoRenew?.[target] === true))
      .catch(() => {});
    return () => ctl.abort();
  }, [target]);

  if (on === null) return null;
  const toggle = async (next: boolean) => {
    setSaving(true);
    setErr(null);
    const res = await fetch("/api/plans/auto-renew", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target, enabled: next }) }).catch(() => null);
    setSaving(false);
    if (res?.ok) return setOn(next);
    setErr("Couldn't save that. Try again.");
  };
  return (
    <div className="mt-2 w-full">
      <label className="flex items-center gap-2 text-xs font-semibold">
        <input type="checkbox" checked={on} disabled={saving} onChange={(e) => void toggle(e.target.checked)} className="h-4 w-4" />
        Renew from my wallet
        <span className="font-normal text-muted-foreground">{on ? "· renews in the plan's last day" : "· off — it ends at its end"}</span>
      </label>
      {err ? <p role="alert" className="mt-1 text-xs text-red-500">{err}</p> : null}
    </div>
  );
}
