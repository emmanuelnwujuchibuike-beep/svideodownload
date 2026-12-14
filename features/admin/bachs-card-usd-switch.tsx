"use client";

import { CreditCard, Loader2 } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

/**
 * Admin → Pricing → USD card (Bachs) (owner 2026-12-14): show or hide "Pay by card in USD" on the payment sheet.
 * Keep it OFF until Bachs approves the account's USD card payments — until then Bachs refuses every card-only dollar
 * checkout. Members outside Nigeria can always pay with the main button (priced in USD, shown in their own currency).
 * Nigeria never sees the card button.
 */
export function BachsCardUsdSwitch({ initialOn }: { initialOn: boolean }) {
  const [on, setOn] = useState(initialOn);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const save = async (next: boolean) => {
    if (saving) return;
    setSaving(true);
    setMsg(null);
    const was = on;
    setOn(next); // the switch moves on tap; the server confirms
    try {
      const res = await fetch("/api/admin/bachs-card-usd", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ on: next }) });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(j.error ?? "Couldn't save that.");
      setMsg({ ok: true, text: next ? "On — members outside Nigeria see Pay by card in USD." : "Off — the button is hidden." });
    } catch (e) {
      setOn(was);
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't save that." });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <CreditCard className="h-5 w-5" strokeWidth={2.4} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-bold">Pay by card in USD</h3>
          <p className="text-[12.5px] text-muted-foreground">
            A second button on the payment sheet that opens a card-only dollar checkout on Bachs, for members outside Nigeria. Turn it on once Bachs has approved your USD card payments.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={on ? "Hide Pay by card in USD" : "Show Pay by card in USD"}
          disabled={saving}
          onClick={() => void save(!on)}
          className={cn("relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-60", on ? "bg-emerald-500" : "bg-muted-foreground/30")}
        >
          <span className={cn("absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-[left]", on ? "left-[22px]" : "left-0.5")} />
        </button>
      </div>
      <p className="mt-3 flex items-center gap-2 text-[12.5px] font-medium">
        {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
        <span className={on ? "text-emerald-600" : "text-muted-foreground"}>{on ? "Shown to members outside Nigeria." : "Hidden from everyone."}</span>
      </p>
      {msg ? <p className={cn("mt-1 text-[12.5px]", msg.ok ? "text-emerald-600" : "text-rose-600")}>{msg.text}</p> : null}
    </section>
  );
}
