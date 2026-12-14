"use client";

import { CreditCard, Loader2, Receipt } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

/**
 * Admin → Pricing → USD card (Bachs) (owner 2026-12-14): show or hide "Pay by card in USD" on the payment sheet.
 * Keep it OFF until Bachs approves the account's USD card payments — until then Bachs refuses every card-only dollar
 * checkout. Members outside Nigeria can always pay with the main button (priced in USD, shown in their own currency).
 * Nigeria never sees the card button.
 *
 * The card fee (owner 2026-12-14) sits on this same tab: added to every USD card checkout, because the Bachs USD wallet
 * costs $1 to withdraw and a local-currency payment does not. Members are credited the normal price; only the card
 * checkout total grows, and the button shows the fee before they tap.
 */
const dollars = (cents: number) => (cents / 100).toFixed(2);

export function BachsCardUsdSwitch({ initialOn, initialFeeCents }: { initialOn: boolean; initialFeeCents: number }) {
  const [on, setOn] = useState(initialOn);
  const [feeCents, setFeeCents] = useState(initialFeeCents);
  const [feeText, setFeeText] = useState(dollars(initialFeeCents));
  const [feeSaving, setFeeSaving] = useState(false);
  const [feeMsg, setFeeMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const typedCents = /^\d{1,2}(\.\d{0,2})?$/.test(feeText.trim()) ? Math.round(Number(feeText.trim()) * 100) : null;
  const feeValid = typedCents !== null && typedCents <= 5000;

  const saveFee = async () => {
    if (feeSaving || !feeValid || typedCents === null) return;
    setFeeSaving(true);
    setFeeMsg(null);
    try {
      const res = await fetch("/api/admin/bachs-card-usd", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ feeCents: typedCents }) });
      const j = (await res.json().catch(() => ({}))) as { error?: string; feeCents?: number };
      if (!res.ok) throw new Error(j.error ?? "Couldn't save that.");
      const saved = typeof j.feeCents === "number" ? j.feeCents : typedCents;
      setFeeCents(saved);
      setFeeText(dollars(saved));
      setFeeMsg({ ok: true, text: saved === 0 ? "Saved — no card fee." : `Saved — card checkouts add ${dollars(saved)}.` });
    } catch (e) {
      setFeeMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't save that." });
    } finally {
      setFeeSaving(false);
    }
  };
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

      <div className="mt-4 border-t border-border pt-4">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <Receipt className="h-5 w-5" strokeWidth={2.4} />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-[15px] font-bold">Card fee</h3>
            <p className="text-[12.5px] text-muted-foreground">
              Added to every Pay by card in USD checkout, because Bachs takes a fee on each USD withdrawal. Local-currency payments never pay it. Members get the normal price; the button shows the fee.
            </p>
          </div>
        </div>
        <form
          className="mt-3 flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void saveFee();
          }}
        >
          <label className="flex h-11 flex-1 items-center gap-1 rounded-xl border border-border bg-background px-3 text-[15px] font-semibold focus-within:ring-2 focus-within:ring-primary/40">
            <span className="text-muted-foreground">$</span>
            <input
              inputMode="decimal"
              aria-label="Card fee in US dollars"
              value={feeText}
              onChange={(e) => {
                setFeeText(e.target.value);
                setFeeMsg(null);
              }}
              className="w-full bg-transparent outline-none"
            />
          </label>
          <button
            type="submit"
            disabled={feeSaving || !feeValid || typedCents === feeCents}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-foreground px-4 text-[14px] font-bold text-background disabled:opacity-50"
          >
            {feeSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Save
          </button>
        </form>
        {!feeValid ? <p className="mt-1 text-[12.5px] text-rose-600">Enter an amount from $0.00 to $50.00.</p> : null}
        {feeMsg ? <p className={cn("mt-1 text-[12.5px]", feeMsg.ok ? "text-emerald-600" : "text-rose-600")}>{feeMsg.text}</p> : null}
        <p className="mt-1 text-[12.5px] text-muted-foreground">Now: {feeCents === 0 ? "no fee" : `${dollars(feeCents)} per card checkout`}</p>
      </div>
    </section>
  );
}
