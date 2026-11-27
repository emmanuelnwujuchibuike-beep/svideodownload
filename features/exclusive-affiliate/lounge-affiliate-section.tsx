"use client";

import { ChevronDown, Handshake } from "lucide-react";
import { useState } from "react";

import type { AffiliateDashboardProps } from "@/lib/exclusive-affiliate/dashboard-props";
import { cn } from "@/lib/utils";

import { AffiliateDashboard } from "./affiliate-dashboard";

/**
 * The Exclusive affiliate programme IN the Creator Lounge (owner, 2026-11-27, with a screenshot of the advertisers'
 * referral card there: "this ad affiliate link and card shouldn't be in the creator lounge page, it should be in the ad
 * page. What should be in the creator lounge is the exclusive affiliate and it should open the exclusive setup also in
 * the creator lounge page"). One card that says where the member stands; tapping it opens the whole setup — terms,
 * apply, status, links, figures, the creator switch — right here, the same dashboard /exclusive/affiliate shows.
 */
const STATUS: Record<string, string> = {
  pending: "Your application is being reviewed.",
  approved: "You're an affiliate — your links and earnings are inside.",
  suspended: "Your affiliate account is paused — the reason is inside.",
  rejected: "Your application wasn't approved — the reason is inside.",
};

export function LoungeAffiliateSection(props: AffiliateDashboardProps) {
  const status = props.initialAffiliate?.status ?? null;
  // an affiliate sees their figures straight away; everyone else opens it with a tap
  const [open, setOpen] = useState(status === "approved");
  const line = (status && STATUS[status]) ?? "Share Exclusive creators and earn when people subscribe. Apply in a minute.";

  return (
    <section className="mb-6 overflow-hidden rounded-3xl border border-border bg-card shadow-card">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-start gap-3 p-6 text-left">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-violet-500/10 text-violet-600 dark:text-violet-300">
          <Handshake className="h-5 w-5" aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold">Exclusive affiliate programme</span>
          <span className="mt-0.5 block text-[13.5px] leading-relaxed text-muted-foreground">{line}</span>
          {!open ? <span className="mt-2 inline-flex text-[13.5px] font-semibold text-primary">{status ? "Open" : "Set up"}</span> : null}
        </span>
        <ChevronDown className={cn("mt-1 h-5 w-5 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open ? (
        <div className="frenz-ui border-t border-border/60 bg-frenz-page px-4 pb-5 pt-4 text-frenz-ink">
          <AffiliateDashboard {...props} />
        </div>
      ) : null}
    </section>
  );
}
