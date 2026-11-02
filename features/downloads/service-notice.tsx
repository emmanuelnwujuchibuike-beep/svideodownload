import { TriangleAlert } from "lucide-react";

import { cn } from "@/lib/utils";

/**
 * The service-status warning above the paste box (owner, 2026-11-02, during the Supabase outage: "put a clear warning
 * above the placeholder that can be removed later by admin when Supabase goes live … a warning icon, that we noticed our
 * database has been down and some features are temporarily paused while we work hard to get everything back online; for
 * now downloads still work anonymously but more slowly; we expect the server to be up in a few hours").
 *
 * Shown on the landing, /downloads and every downloader page while `serviceNoticeEnabled` is on (lib/landing/settings.ts
 * — ON by default, and the defaults are what the pages get while the database is unreachable). Admin → Landing →
 * "Service warning" turns it off. A server component: plain HTML in the first paint, no script, no animation.
 */
export function ServiceNotice({ className }: { className?: string }) {
  return (
    <div
      role="status"
      className={cn(
        "flex items-start gap-3 rounded-[20px] border border-amber-300 bg-amber-50 px-4 py-3.5 text-left text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100",
        className,
      )}
    >
      <TriangleAlert aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" strokeWidth={2.4} />
      <div className="min-w-0">
        <p className="m-0 text-[15px] font-bold leading-snug">Some features are temporarily paused</p>
        <p className="m-0 mt-1 text-[13.5px] leading-relaxed text-amber-900 dark:text-amber-100/85">
          We noticed our database has been down, and we&apos;re working hard to get everything back online.{" "}
          {/* the line people need, bold and darker so it's read first (owner, 2026-11-02) */}
          <strong className="font-bold text-amber-950 dark:text-white">
            Downloads still work without signing in, but more slowly for now.
          </strong>{" "}
          We expect to be back up within a few hours.
        </p>
      </div>
    </div>
  );
}
