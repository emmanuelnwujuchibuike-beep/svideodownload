import { Coffee } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { AppContent } from "@/features/app-shell/app-content";
import { LoungeActions } from "@/features/creator-lounge/lounge-actions";
import { LoungeAffiliateSection } from "@/features/exclusive-affiliate/lounge-affiliate-section";
import { loadAffiliateDashboardProps } from "@/lib/exclusive-affiliate/dashboard-props";
import { profilePath } from "@/lib/social/profile-url";
import { getSubSettings } from "@/lib/sub/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Creator Lounge",
  robots: { index: false, follow: false },
};

const hasSupabase = !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/**
 * Creator Lounge — where a creator sets up and posts Exclusive content (owner, 2026-12-03: "This creator lounge page has
 * the most invalid information. Creator lounge is supposed to be a page where users set up or post exclusive posts; the
 * creator analytics button that leads to the creator analytics page should be in the creator lounge page").
 *
 * The comment statistics that filled it (reply rate, "regular commenters", unanswered questions…) are gone from here.
 * What stays: the Exclusive action (post, or set up first), Creator analytics, the subscriptions dashboard and earnings,
 * and the Exclusive affiliate programme (owner, 2026-11-27).
 */
export default async function CreatorLoungePage() {
  if (!hasSupabase) redirect("/login");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login?next=/account/creator-lounge");

  // the Exclusive affiliate programme lives here; the advertisers' referral link moved to the ads page (owner, 2026-11-27)
  const [affiliate, settings, prof] = await Promise.all([
    loadAffiliateDashboardProps(user.id),
    getSubSettings(user.id).catch(() => null),
    createAdminClient()
      .from("profiles")
      .select("handle")
      .eq("id", user.id)
      .maybeSingle()
      .then(
        (r) => r,
        () => ({ data: null }),
      ),
  ]);
  const handle = (prof.data as { handle?: string } | null)?.handle ?? null;
  const ready = !!settings?.ready && !!settings.setupCompleted;
  const setupHref = handle ? `${profilePath(handle)}?tab=sub#profile-sections` : "/account";

  return (
    <AppContent>
      <div className="mx-auto max-w-3xl">
        <header className="mb-6">
          <h1 className="flex items-center gap-2 text-3xl font-bold tracking-[-0.03em] sm:text-4xl">
            <Coffee className="h-7 w-7 text-primary" /> Creator Lounge
          </h1>
          <p className="mt-2 text-muted-foreground">{ready ? "Post for your subscribers and see how you're doing." : "Set up Exclusive and start posting for your subscribers."}</p>
        </header>

        <LoungeActions ready={ready} viewerId={user.id} setupHref={setupHref} />

        {/* the Exclusive affiliate programme — the whole setup opens right here (owner, 2026-11-27) */}
        <LoungeAffiliateSection {...affiliate} />
      </div>
    </AppContent>
  );
}
