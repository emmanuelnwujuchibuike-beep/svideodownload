"use client";

import { Loader2, Percent } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { cn } from "@/lib/utils";

/**
 * Admin → Ad placements → Discount (owner, 2026-11-29: "I couldn't find the discount set up … always give features its
 * own tab … the discount should be 1 switch that applies on all slots, no much set up, only discount amount, expire date,
 * on and off").
 *
 * One promotion row, the all-slot discount: every placement, every length (placement and duration left empty), no
 * extra days. The database applies it to every quote; the landing's "Advertise on Frenz" pill shows its live percentage
 * (getAdDiscount), and saving rebuilds that page (POST /api/admin/ads/pricing → revalidatePath). It is found again by its
 * name, so the other promotions in Self-serve rules are never touched.
 */
export const ALL_SLOT_DISCOUNT_NAME = "All-slot discount";

type Promo = { id: string; name: string; placementId: string | null; durationId: string | null; extraDays: number; discountPercent: number; endsAt: string | null; enabled: boolean };

const toLocal = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

export function AdDiscountSwitch() {
  const [loaded, setLoaded] = useState(false);
  const [id, setId] = useState<string | null>(null);
  const [on, setOn] = useState(false);
  const [pct, setPct] = useState(50);
  const [ends, setEnds] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/ads/pricing", { cache: "no-store" });
      const j = (await res.json()) as { promotions?: Promo[]; error?: string };
      if (!res.ok) throw new Error(j.error ?? "Couldn't load the discount.");
      const mine = (j.promotions ?? []).find((p) => p.name === ALL_SLOT_DISCOUNT_NAME);
      if (mine) {
        setId(mine.id);
        setOn(mine.enabled);
        setPct(Math.round(mine.discountPercent) || 50);
        setEnds(mine.endsAt);
      }
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't load the discount." });
    } finally {
      setLoaded(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const save = async (nextOn: boolean) => {
    if (saving) return;
    if (!(pct >= 1 && pct <= 90)) return setMsg({ ok: false, text: "Choose a discount between 1% and 90%." });
    if (ends && Date.parse(ends) <= Date.now()) return setMsg({ ok: false, text: "The end date is in the past." });
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/ads/pricing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(id ? { id } : {}),
          name: ALL_SLOT_DISCOUNT_NAME,
          description: "Every ad slot, every length — set from Admin → Ad placements → Discount.",
          placementId: null,
          durationId: null,
          extraDays: 0,
          discountPercent: pct,
          startsAt: null,
          endsAt: ends,
          enabled: nextOn,
        }),
      });
      const j = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok) throw new Error(j.error ?? "Couldn't save the discount.");
      if (j.id) setId(j.id);
      setOn(nextOn);
      setMsg({ ok: true, text: nextOn ? `On — ${pct}% off every ad slot${ends ? ` until ${new Date(ends).toLocaleString()}` : ""}.` : "Off — ad slots are full price." });
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't save the discount." });
    } finally {
      setSaving(false);
    }
  };

  if (!loaded) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading the discount…
      </p>
    );
  }

  const expired = !!ends && Date.parse(ends) <= Date.now();
  return (
    <section className="rounded-3xl border border-border/70 bg-card p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#ffd84d] text-[#1c1300]">
          <Percent className="h-5 w-5" strokeWidth={2.6} />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-bold">Ad discount</h3>
          <p className="text-[12.5px] text-muted-foreground">One discount on every ad slot and every length. While it is on, &ldquo;Advertise on Frenz&rdquo; shows it.</p>
        </div>
        {/* the switch: on / off, saved at once */}
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={on ? "Turn the discount off" : "Turn the discount on"}
          disabled={saving}
          onClick={() => void save(!on)}
          className={cn("relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-60", on ? "bg-emerald-500" : "bg-muted-foreground/30")}
        >
          <span className={cn("absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-[left]", on ? "left-[22px]" : "left-0.5")} />
        </button>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-[12px] font-semibold text-muted-foreground">
          Discount
          <span className="mt-1 flex items-center rounded-xl border border-border bg-background pr-3 focus-within:ring-2 focus-within:ring-primary/40">
            <input type="number" min={1} max={90} value={pct} onChange={(e) => setPct(Number(e.target.value))} className="h-11 w-full rounded-xl bg-transparent px-3 text-[15px] font-semibold text-foreground outline-none" />
            <span className="text-[15px] font-semibold text-foreground">%</span>
          </span>
        </label>
        <label className="text-[12px] font-semibold text-muted-foreground">
          Ends (empty = until you turn it off)
          <input type="datetime-local" value={toLocal(ends)} onChange={(e) => setEnds(fromLocal(e.target.value))} className="mt-1 block h-11 w-full rounded-xl border border-border bg-background px-3 text-[14px] text-foreground outline-none focus:ring-2 focus:ring-primary/40" />
        </label>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button type="button" disabled={saving} onClick={() => void save(on)} className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-[13px] font-semibold text-primary-foreground disabled:opacity-60">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save
        </button>
        <span className={cn("text-[12.5px] font-medium", on && !expired ? "text-emerald-600" : "text-muted-foreground")}>
          {on && !expired ? `Live: ${pct}% off every ad slot${ends ? ` until ${new Date(ends).toLocaleString()}` : ""}` : on && expired ? "Ended — set a new end date to run it again" : "Off"}
        </span>
      </div>
      {msg ? <p className={cn("mt-2 text-[12.5px]", msg.ok ? "text-emerald-600" : "text-rose-600")}>{msg.text}</p> : null}
    </section>
  );
}
