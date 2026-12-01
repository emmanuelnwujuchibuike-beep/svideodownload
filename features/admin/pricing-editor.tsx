"use client";

import { CalendarRange, Tag, Timer } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { useSensitiveAction } from "@/features/admin/use-sensitive-action";

import { NumberBox, SaveBar, SettingRow, SettingsCard, TextBox, Toggle } from "./ui/settings-kit";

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

  const save = async () => {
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

  // owner 2026-12-01: the admin settings kit — one card per thing, one row per setting, one Save
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        The prices shown on <code className="font-mono">/pricing</code> and the upgrade sheets. The amount actually charged is set on your Paystack
        plan — keep them matched.
      </p>
      <TierCard icon={<Tag />} label="Pro" tier={pro} onChange={setPro} />
      <TierCard icon={<Tag />} label="Business" tier={business} onChange={setBusiness} />
      <SettingsCard
        icon={<Timer />}
        title="Season sale"
        subtitle="On the Upgrade to Pro sheet when a free member reaches the limit: the label, the % off (from each plan's Original price and Price) and an Ending soon countdown that restarts when it ends. Switch it off when the sale is over."
      >
        <SettingRow label="Sale on">
          <Toggle checked={sale.enabled} onChange={(v) => setSale((x) => ({ ...x, enabled: v }))} label="Sale on" />
        </SettingRow>
        <SettingRow label="Label">
          <TextBox value={sale.label} maxLength={40} onChange={(v) => setSale((x) => ({ ...x, label: v }))} label="Sale label" wide />
        </SettingRow>
        <SettingRow label="Countdown" hint="Hours, 1 to 72.">
          <div className="w-28">
            <NumberBox cell={{ value: sale.hours, set: (v) => setSale((x) => ({ ...x, hours: v ?? 12 })), fallback: "12", min: 1, max: 72, optional: false }} label="Countdown hours" />
          </div>
        </SettingRow>
      </SettingsCard>
      <SettingsCard
        icon={<CalendarRange />}
        title="Nigeria — 3-month bundles"
        subtitle="Members in Nigeria can buy 3 months at once, in naira at today's rate. Nothing renews. A dollar price like $4.99 — empty = not offered."
      >
        {(["pro", "business"] as const).map((id) => (
          <SettingRow key={id} label={id === "pro" ? "Pro — 3 months" : "Business — 3 months"}>
            <TextBox value={ngQuarterly[id]} onChange={(v) => setNgQuarterly((q) => ({ ...q, [id]: v }))} label={`${id} 3-month price`} placeholder="Not offered" inputMode="decimal" />
          </SettingRow>
        ))}
      </SettingsCard>
      <SaveBar busy={busy} onSave={() => void save()} label="Save pricing" note={msg} />
      {/* Renders nothing until the server asks for a password. */}
      {reauthPrompt}
    </div>
  );
}

function TierCard({ icon, label, tier, onChange }: { icon: React.ReactNode; label: string; tier: Tier; onChange: (t: Tier) => void }) {
  return (
    <SettingsCard icon={icon} title={label} subtitle="What members see on the pricing page and the upgrade sheets.">
      <SettingRow label="Display name">
        <TextBox value={tier.name} onChange={(v) => onChange({ ...tier, name: v })} label={`${label} display name`} wide />
      </SettingRow>
      <SettingRow label="Original price" hint="Shown crossed out. Empty = none.">
        <TextBox value={tier.originalPrice ?? ""} placeholder="$9.98" onChange={(v) => onChange({ ...tier, originalPrice: v })} label={`${label} original price`} />
      </SettingRow>
      <SettingRow label="Price" hint="With its symbol — what members pay.">
        <TextBox value={tier.price} placeholder="$4.99" onChange={(v) => onChange({ ...tier, price: v })} label={`${label} price`} />
      </SettingRow>
      <SettingRow label="Period">
        <TextBox value={tier.period} placeholder="/mo" onChange={(v) => onChange({ ...tier, period: v })} label={`${label} period`} />
      </SettingRow>
    </SettingsCard>
  );
}
