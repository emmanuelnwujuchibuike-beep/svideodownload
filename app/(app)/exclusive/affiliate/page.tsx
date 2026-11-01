import { ChevronLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AffiliateDashboard } from "@/features/exclusive-affiliate/affiliate-dashboard";
import { affiliateSummary, commissionHistory, creatorOptIn, myAffiliate } from "@/lib/exclusive-affiliate/server";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Exclusive affiliate programme", robots: { index: false, follow: false } };

/**
 * /exclusive/affiliate — the Exclusive affiliate programme for the signed-in member (owner spec A + H, 2026-11-01):
 * terms, apply, status (with the reason when rejected or paused), the referral links, figures and history; and, for
 * creators, the switch that lets other affiliates promote their Exclusive. Rendered on the server for the session user
 * only — no client fetch on open.
 */
export default async function ExclusiveAffiliateRoute() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/exclusive/affiliate");
  const [me, optIn] = await Promise.all([myAffiliate(user.id), creatorOptIn(user.id)]);
  const active = me.ok && (me.affiliate?.status === "approved" || me.affiliate?.status === "suspended");
  const [summary, history] = active ? await Promise.all([affiliateSummary(user.id), commissionHistory(user.id)]) : [null, null];
  return (
    <div className="w-full flex-1 bg-frenz-page">
      <div className="mx-auto w-full max-w-2xl px-4 pt-4" style={{ paddingBottom: "calc(var(--frenz-bottom-nav) + 1rem)" }}>
        <header className="frenz-ui mb-4 text-frenz-ink">
          <Link href="/exclusive" className="-ml-1 inline-flex min-h-[44px] items-center gap-0.5 text-[16px] font-bold text-frenz-blue no-underline">
            <ChevronLeft className="h-5 w-5" aria-hidden /> Exclusive
          </Link>
          <h1 className="m-0 font-heading text-[30px] font-extrabold leading-tight tracking-[-0.8px]">Affiliate programme</h1>
          <p className="m-0 mt-0.5 text-[13.5px] text-frenz-muted">Share Exclusive creators and earn when people subscribe. Only you can see this.</p>
        </header>
        <AffiliateDashboard
          unavailable={me.ok ? null : me.error}
          initialAffiliate={me.ok ? me.affiliate : null}
          terms={me.ok ? { rateBp: me.config.rateBp, basis: me.config.basis, fixedCents: me.config.fixedCents, subsequentPurchases: me.config.subsequentPurchases, attributionDays: me.config.attributionDays, holdDays: me.config.holdDays, payoutMinCents: me.config.payoutMinCents, minTransactionCents: me.config.minTransactionCents, enabled: me.config.enabled } : null}
          initialSummary={summary?.ok ? summary.summary : null}
          initialHistory={history?.ok ? { items: history.items, next: history.next } : null}
          initialOptIn={optIn.ok ? optIn.optedIn : null}
        />
      </div>
    </div>
  );
}
