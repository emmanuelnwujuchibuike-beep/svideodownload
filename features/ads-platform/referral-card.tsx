"use client";

import { Check, ChevronDown, Copy, Megaphone } from "lucide-react";
import { useId, useState } from "react";

import { usdc } from "@/lib/ads-platform/public-offer";
import type { ReferralSummary } from "@/lib/ads-platform/referral-rules";

/**
 * The ads page (Your ads): a creator's link for businesses, and what it has earned. Real figures only, from the database.
 * Collapsed to a single button by default (owner, 2026-12-02); tapping it drops the details down.
 */
export function ReferralCard({ r }: { r: ReferralSummary }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(r.link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the link is on screen to copy by hand */
    }
  };
  const stats = [
    { label: "Businesses referred", value: r.referred.toLocaleString("en-US") },
    { label: "Their ad spend", value: usdc(r.spendCents) },
    { label: "Commission on hold", value: usdc(r.pendingCents) },
    { label: "Commission paid", value: usdc(r.paidCents) },
  ];
  return (
    <section className="mb-6 rounded-3xl border border-border bg-card shadow-card">
      <h2>
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-controls={panelId}
          className="flex min-h-[2.75rem] w-full items-center gap-2 rounded-3xl px-6 py-4 text-left text-sm font-semibold"
        >
          <Megaphone className="h-4 w-4 shrink-0 text-violet-500" aria-hidden />
          <span className="flex-1">Earn from businesses you refer</span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} aria-hidden />
        </button>
      </h2>
      <div id={panelId} hidden={!open} className="px-6 pb-6">
        <p className="text-[13.5px] leading-relaxed text-muted-foreground">
          Share your link with a business that hasn&apos;t advertised here. For {r.windowDays} days you earn {r.ratePercent}% of what they pay for ads. Free trial credit doesn&apos;t count. Commission reaches your Exclusive balance after a {r.holdDays}-day hold, and a refund reverses it.
        </p>
        <div className="mt-3 flex items-center gap-2">
          <code className="min-w-0 flex-1 truncate rounded-xl bg-secondary px-3 py-2.5 text-[12.5px]">{r.link}</code>
          <button type="button" onClick={() => void copy()} className="inline-flex min-h-[2.75rem] shrink-0 items-center gap-1.5 rounded-xl bg-foreground px-3.5 text-[13px] font-semibold text-background">
            {copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <p className="mt-1.5 text-[12px] text-muted-foreground">Your code: {r.code}</p>
        <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {stats.map((s) => (
            <div key={s.label} className="min-w-0">
              <dt className="text-[11.5px] leading-snug text-muted-foreground">{s.label}</dt>
              <dd className="mt-0.5 text-[1.1rem] font-bold tabular-nums tracking-tight">{s.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
