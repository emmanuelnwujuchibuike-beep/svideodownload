import type { Metadata } from "next";

import { SiteHeader } from "@/components/layout/site-header";
import { PromotePost } from "@/features/ads-platform/promote-post";

/*
  Promote a post (0363). Static: no cookie, no query read on the server — the browser reads ?post= and asks
  /api/ads/promote for the post, where it would show and the admin's Everywhere menu.
*/
export const dynamic = "force-static";

export const metadata: Metadata = { title: "Promote your post — Frenzsave", robots: { index: false, follow: false } };

export default function PromotePage() {
  return (
    <>
      <SiteHeader />
      <main className="bg-background">
        <div className="mx-auto w-full max-w-xl px-4 pb-28 pt-[calc(var(--frenz-safe-top)+5rem)] sm:pt-[calc(var(--frenz-safe-top)+6.5rem)]">
          <PromotePost />
        </div>
      </main>
    </>
  );
}
