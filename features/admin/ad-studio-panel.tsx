"use client";

import { LayoutGrid, Loader2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { cn } from "@/lib/utils";

/**
 * Admin → Ads → Apps Studio (0337, owner 2026-12-03: "Slot Price should be able to be set by admin … 5 is the limit …
 * the price gets reduced when the slot is filled"). Its own tab (owner: every admin feature gets its own tab).
 *
 *   · Spots — how many of the Studio's spots are taken now (its own buyers plus All-slots ads aimed at every page).
 *   · Price — the Apps Studio slot's price per campaign length (USD), saved through the one price path
 *     (PUT /api/admin/ads/pricing). A length with no price is not offered to advertisers.
 *   · Studio-full discount — the percent All slots costs less while every Studio spot is taken (a new All-slots buyer no
 *     longer gets a Studio spot). 0 = no discount. The database switches it on and off by itself.
 *
 * The team's own apps in the Studio are still edited in Landing → "More from Frenz Studio", and an admin can still place
 * an Apps Studio ad without payment from the Advertise page (the admin test publish).
 */

type Duration = { id: string; name: string; days: number; enabled: boolean };
type Price = { durationId: string; currency: string; priceMinor: number; enabled: boolean };
type State =
  | { ready: false }
  | { ready: true; placementId: string; placementEnabled: boolean; capacity: number; taken: number; full: boolean; discountPercent: number; durations: Duration[]; prices: Price[] };

const dollars = (minor: number) => (minor / 100).toFixed(2).replace(/\.00$/, "");

export function AdStudioPanel() {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [pct, setPct] = useState("0");
  const [saving, setSaving] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/ads/studio", { cache: "no-store" });
      const j = (await res.json()) as State & { error?: string };
      if (!res.ok) throw new Error(j.error ?? "Couldn't load Apps Studio.");
      setState(j);
      if (j.ready) {
        setPct(String(j.discountPercent));
        setDrafts(Object.fromEntries(j.durations.map((d) => [d.id, (() => {
          const p = j.prices.find((x) => x.durationId === d.id && x.currency === "USD");
          return p ? dollars(p.priceMinor) : "";
        })()])));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load Apps Studio.");
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  if (error) return <p className="text-sm text-rose-600">{error}</p>;
  if (!state) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading Apps Studio…
      </p>
    );
  }
  if (!state.ready) {
    return <p className="text-sm text-muted-foreground">Apps Studio needs migration 0337. It appears here once the database has it.</p>;
  }

  const savePrice = async (d: Duration) => {
    const raw = (drafts[d.id] ?? "").trim();
    const existing = state.prices.find((x) => x.durationId === d.id && x.currency === "USD");
    const value = raw === "" ? null : Number(raw);
    if (value !== null && !(value >= 0 && value <= 100_000_000)) return setMsg({ ok: false, text: "Enter a price in dollars, like 25 or 9.99." });
    setSaving(d.id);
    setMsg(null);
    try {
      const res = await fetch("/api/admin/ads/pricing", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          placementId: state.placementId,
          durationId: d.id,
          currency: "USD",
          priceMinor: value === null ? (existing?.priceMinor ?? 0) : Math.round(value * 100),
          // an emptied price takes the length off sale
          enabled: value !== null,
        }),
      });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(j.error ?? "Couldn't save that price.");
      setMsg({ ok: true, text: value === null ? `${d.name} is no longer offered for Apps Studio.` : `Apps Studio, ${d.name}: $${dollars(Math.round(value * 100))}.` });
      await load();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't save that price." });
    } finally {
      setSaving(null);
    }
  };

  const saveDiscount = async () => {
    const n = Number(pct);
    if (!(n >= 0 && n <= 90)) return setMsg({ ok: false, text: "Choose a discount between 0% and 90%." });
    setSaving("discount");
    setMsg(null);
    try {
      const res = await fetch("/api/admin/ads/studio", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ discountPercent: n }) });
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(j.error ?? "Couldn't save the discount.");
      setMsg({ ok: true, text: n > 0 ? `Saved — All slots is ${n}% off while Apps Studio is full.` : "Saved — no discount when Apps Studio is full." });
      await load();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't save the discount." });
    } finally {
      setSaving(null);
    }
  };

  const durations = state.durations.filter((d) => d.enabled);
  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-border bg-card p-4">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <LayoutGrid className="h-5 w-5" strokeWidth={2.4} />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="text-[15px] font-bold">Apps Studio slot</h3>
            <p className="text-[12.5px] text-muted-foreground">
              Ads in the Studio sheet under the paste box. Apps and websites only — WhatsApp, Telegram, Facebook, Instagram and X links never show there. Its own buyers come first, then All-slots ads aimed at every page.
            </p>
          </div>
        </div>
        <div className="mt-4 flex items-center gap-3">
          <div className="flex gap-1" aria-hidden>
            {Array.from({ length: state.capacity }, (_, i) => (
              <span key={i} className={cn("h-3 w-7 rounded-full", i < state.taken ? "bg-primary" : "bg-muted")} />
            ))}
          </div>
          <p className="text-[13px] font-semibold">
            {state.taken} of {state.capacity} spots taken{state.full ? " — full" : ""}
          </p>
        </div>
        {!state.placementEnabled ? <p className="mt-2 text-[12.5px] text-amber-600">The Apps Studio placement is switched off in Self-serve rules.</p> : null}
      </div>

      <div className="rounded-2xl border border-border bg-card p-4">
        <h3 className="text-[15px] font-bold">Price</h3>
        <p className="text-[12.5px] text-muted-foreground">Per campaign length, in US dollars. Leave a length empty to not offer it. New quotes use the new price; a quote already given keeps its price.</p>
        {durations.length === 0 ? <p className="mt-3 text-[13px] text-muted-foreground">No campaign length is switched on yet (Self-serve rules).</p> : null}
        <div className="mt-3 space-y-2">
          {durations.map((d) => (
            <div key={d.id} className="flex items-center gap-2">
              <span className="w-28 shrink-0 text-[13px] font-semibold">{d.name}</span>
              <span className="flex flex-1 items-center rounded-xl border border-border bg-background pl-3 focus-within:ring-2 focus-within:ring-primary/40">
                <span className="text-[14px] font-semibold text-muted-foreground">$</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={0}
                  step="0.01"
                  value={drafts[d.id] ?? ""}
                  placeholder="Not offered"
                  onChange={(e) => setDrafts((x) => ({ ...x, [d.id]: e.target.value }))}
                  className="h-10 w-full rounded-xl bg-transparent px-2 text-[14px] font-semibold text-foreground outline-none"
                  aria-label={`Apps Studio price for ${d.name}`}
                />
              </span>
              <button
                type="button"
                disabled={saving !== null}
                onClick={() => void savePrice(d)}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-3 text-[13px] font-semibold text-primary-foreground disabled:opacity-60"
              >
                {saving === d.id ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save
              </button>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-card p-4">
        <h3 className="text-[15px] font-bold">When Apps Studio is full</h3>
        <p className="text-[12.5px] text-muted-foreground">
          All slots costs this much less while every Apps Studio spot is taken — a new All-slots ad then runs in every other slot but not in the Studio. 0% = no discount.
        </p>
        <div className="mt-3 flex items-center gap-2">
          <span className="flex w-32 items-center rounded-xl border border-border bg-background pr-3 focus-within:ring-2 focus-within:ring-primary/40">
            <input type="number" min={0} max={90} value={pct} onChange={(e) => setPct(e.target.value)} className="h-10 w-full rounded-xl bg-transparent px-3 text-[14px] font-semibold text-foreground outline-none" aria-label="Discount when Apps Studio is full" />
            <span className="text-[14px] font-semibold">%</span>
          </span>
          <button type="button" disabled={saving !== null} onClick={() => void saveDiscount()} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-primary px-3 text-[13px] font-semibold text-primary-foreground disabled:opacity-60">
            {saving === "discount" ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save
          </button>
          <span className={cn("text-[12.5px] font-medium", state.full && state.discountPercent > 0 ? "text-emerald-600" : "text-muted-foreground")}>
            {state.full && state.discountPercent > 0 ? `Live now: ${state.discountPercent}% off All slots` : state.discountPercent > 0 ? "Starts when the Studio fills" : "Off"}
          </span>
        </div>
      </div>

      {msg ? <p className={cn("text-[12.5px]", msg.ok ? "text-emerald-600" : "text-rose-600")}>{msg.text}</p> : null}
    </section>
  );
}
