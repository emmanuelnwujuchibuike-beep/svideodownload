"use client";

import { Loader2, Tag } from "lucide-react";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";

import { useSensitiveAction } from "@/features/admin/use-sensitive-action";
import { cn } from "@/lib/utils";

interface Tier {
  name: string;
  price: string;
  period: string;
  /** 2026-11-27: the original price, crossed out beside the current one */
  originalPrice?: string;
}
interface Sale {
  enabled: boolean;
  label: string;
  hours: number;
}
interface Pricing {
  pro: Tier;
  business: Tier;
  ngQuarterly?: { pro: string; business: string };
  sale?: Sale;
}

export function PricingEditor({ pricing }: { pricing: Pricing }) {
  const router = useRouter();
  const [pro, setPro] = useState<Tier>({ ...pricing.pro, originalPrice: pricing.pro.originalPrice ?? "" });
  const [business, setBusiness] = useState<Tier>({ ...pricing.business, originalPrice: pricing.business.originalPrice ?? "" });
  // the season sale on the daily-limit upgrade sheet (owner, 2026-11-27)
  const [sale, setSale] = useState<Sale>(pricing.sale ?? { enabled: false, label: "Season sale", hours: 12 });
  // the Nigeria 3-month bundles (2026-10-24): carried in every save
  const [ngQuarterly, setNgQuarterly] = useState(pricing.ngQuarterly ?? { pro: "", business: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  /*
    Pricing is a SENSITIVE action (requirement 10). The route answers
    `REAUTH_REQUIRED` when the last password entry is stale; `sensitiveFetch`
    raises the prompt, re-authenticates and replays the save, so this handler
    never has to know the case exists.
  */
  const { sensitiveFetch, reauthPrompt } = useSensitiveAction();

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      const res = await sensitiveFetch("/api/admin/pricing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pro, business, ngQuarterly, sale }),
      });
      const json = await res.json();
      setMsg(
        res.ok
          ? { ok: true, text: "Pricing updated — live on /pricing." }
          : { ok: false, text: json.error ?? "Failed to save." },
      );
      if (res.ok) router.refresh();
    } catch {
      setMsg({ ok: false, text: "Network error." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-6 rounded-3xl border border-border bg-card px-3 py-6 sm:px-6 shadow-card">
      <h2 className="mb-1 flex items-center gap-2 font-semibold">
        <Tag className="h-5 w-5 text-primary" /> Pricing
      </h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Edit the prices shown on <code className="font-mono">/pricing</code>. The
        amount actually charged is set on your Paystack plan — keep them matched.
      </p>

      <form onSubmit={save} className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <TierFields label="Pro" tier={pro} onChange={setPro} />
        <TierFields label="Business" tier={business} onChange={setBusiness} />
        <fieldset className="space-y-2 sm:col-span-2">
          <legend className="text-sm font-semibold">Season sale — on the Upgrade to Pro sheet</legend>
          <p className="text-xs text-muted-foreground">
            Shown when a free member reaches the daily limit: the label, the % off (worked out from each plan&apos;s Original
            price and Price above) and an &ldquo;Ending soon&rdquo; countdown that starts again each time it ends.
            ⚠️ A countdown that never really ends can count as a misleading offer in some countries — switch the sale off
            when it is over.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={sale.enabled} onChange={(e) => setSale((s) => ({ ...s, enabled: e.target.checked }))} className="h-4 w-4" />
              Sale on
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Label</span>
              <input
                value={sale.label}
                maxLength={40}
                onChange={(e) => setSale((s) => ({ ...s, label: e.target.value }))}
                className="h-10 w-full rounded-xl bg-background px-3 text-sm outline-none ring-1 ring-inset ring-border focus:ring-2 focus:ring-primary"
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-xs font-medium text-muted-foreground">Countdown (hours)</span>
              <input
                type="number"
                min={1}
                max={72}
                value={sale.hours}
                onChange={(e) => setSale((s) => ({ ...s, hours: Math.min(72, Math.max(1, Math.round(Number(e.target.value) || 12))) }))}
                className="h-10 w-full rounded-xl bg-background px-3 text-sm outline-none ring-1 ring-inset ring-border focus:ring-2 focus:ring-primary"
              />
            </label>
          </div>
        </fieldset>
        <fieldset className="space-y-2 sm:col-span-2">
          <legend className="text-sm font-semibold">Nigeria — 3-month bundles</legend>
          <p className="text-xs text-muted-foreground">
            Members in Nigeria can buy 3 months at once, paid in naira at today&apos;s rate (bank transfer, USSD or card). Nothing
            renews. A dollar price like $4.99 — leave empty to not offer it.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(["pro", "business"] as const).map((id) => (
              <label key={id} className="block text-sm">
                <span className="mb-1 block text-xs font-medium text-muted-foreground">{id === "pro" ? "Pro" : "Business"} — 3 months</span>
                <input
                  value={ngQuarterly[id]}
                  onChange={(e) => setNgQuarterly((q) => ({ ...q, [id]: e.target.value }))}
                  placeholder="Not offered"
                  inputMode="decimal"
                  className="h-10 w-full rounded-xl bg-background px-3 text-sm outline-none ring-1 ring-inset ring-border focus:ring-2 focus:ring-primary"
                />
              </label>
            ))}
          </div>
        </fieldset>
        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground transition hover:opacity-90 disabled:opacity-60"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Save pricing
          </button>
          {msg ? (
            <span className={cn("ml-3 text-sm", msg.ok ? "text-green-500" : "text-red-400")}>
              {msg.text}
            </span>
          ) : null}
        </div>
      </form>
      {/* Renders nothing until the server asks for a password. */}
      {reauthPrompt}
    </section>
  );
}

function TierFields({
  label,
  tier,
  onChange,
}: {
  label: string;
  tier: Tier;
  onChange: (t: Tier) => void;
}) {
  const input =
    "h-10 w-full rounded-xl bg-background px-3 text-sm outline-none ring-1 ring-inset ring-border focus:ring-2 focus:ring-primary";
  return (
    <div className="rounded-2xl border border-border/70 bg-secondary/20 p-4">
      <p className="mb-3 text-sm font-semibold">{label}</p>
      <div className="space-y-2">
        <label className="block text-xs text-muted-foreground">Display name</label>
        <input className={input} value={tier.name} onChange={(e) => onChange({ ...tier, name: e.target.value })} />
        <label className="block text-xs text-muted-foreground">Original price — shown crossed out (empty = none)</label>
        <input
          className={input}
          value={tier.originalPrice ?? ""}
          placeholder="$9.98"
          onChange={(e) => onChange({ ...tier, originalPrice: e.target.value })}
        />
        <label className="block text-xs text-muted-foreground">Price (with symbol) — what members pay</label>
        <input
          className={input}
          value={tier.price}
          placeholder="₦2,500"
          onChange={(e) => onChange({ ...tier, price: e.target.value })}
        />
        <label className="block text-xs text-muted-foreground">Period</label>
        <input
          className={input}
          value={tier.period}
          placeholder="/mo"
          onChange={(e) => onChange({ ...tier, period: e.target.value })}
        />
      </div>
    </div>
  );
}
