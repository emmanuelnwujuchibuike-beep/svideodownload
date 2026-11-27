import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { AppContent } from "@/features/app-shell/app-content";
import { NotificationDetailView } from "@/features/notifications/notification-detail-view";
import { destinationLabel, getNotificationDetail } from "@/lib/social/notification-detail";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Notification", robots: { index: false, follow: false } };

/**
 * One notification, opened in full (owner, 2026-11-27: "opening the notification fully in all details and so users can
 * read clearly"). The bell, the live banner and every card in Notifications open this for anything that is not about a
 * post, a chat or a person (features/notifications/meta.tsx hrefFor). Only the member's own notification is shown.
 */
export default async function NotificationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/notifications/${id}`)}`);

  const detail = await getNotificationDetail(user.id, id);

  return (
    <AppContent>
      <div className="frenz-ui mx-auto max-w-2xl px-4 pb-28 pt-3">
        <Link href="/notifications" className="inline-flex min-h-11 items-center gap-1 text-[14px] font-semibold text-primary">
          ‹ Notifications
        </Link>
        {detail ? (
          <NotificationDetailView detail={detail} openLabel={detail.destination ? destinationLabel(detail.destination) : null} />
        ) : (
          // never a "Page not found" for a member (owner, 2026-11-05) — a cleared notification says so
          <p className="mt-6 rounded-3xl border border-border/60 bg-card p-6 text-center text-[14px] text-muted-foreground">
            This notification is no longer available — it may have been cleared.
          </p>
        )}
      </div>
    </AppContent>
  );
}
