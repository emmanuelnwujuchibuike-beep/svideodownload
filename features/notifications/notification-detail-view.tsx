import Link from "next/link";

import { iconFor, tintFor } from "@/features/notifications/meta";
import type { NotificationDetail } from "@/lib/social/notification-detail";
import { profilePath } from "@/lib/social/profile-url";
import { cn } from "@/lib/utils";

/**
 * One notification, readable in full (owner, 2026-11-27): who it is from, what it says — every word, wrapped, never
 * cut to one line — when, what kind, how it was delivered, and one button to the page it relates to.
 * A server component: nothing here needs the browser.
 */

const DELIVERY: Record<string, string> = {
  pushed: "Sent to your devices",
  held: "Held — Do Not Disturb, focus or quiet hours",
  in_app: "Shown here only (push off for this kind)",
};

export function NotificationDetailView({ detail: d, openLabel }: { detail: NotificationDetail; openLabel: string | null }) {
  const Icon = iconFor(d.type);
  const at = new Date(d.createdAt);
  const title = d.title || (d.actor ? `${d.actor.displayName} · ${d.label}` : d.label);
  const rows: [string, string][] = [
    ["When", at.toLocaleString(undefined, { weekday: "short", year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })],
    ["Kind", d.label],
    ["Category", d.category.charAt(0).toUpperCase() + d.category.slice(1)],
    ...(d.delivery ? ([["Delivery", DELIVERY[d.delivery] ?? d.delivery]] as [string, string][]) : []),
  ];

  return (
    <article className="mt-3 overflow-hidden rounded-3xl border border-border/60 bg-card shadow-card">
      <header className="flex items-start gap-3 border-b border-border/60 p-5">
        <span className="relative shrink-0">
          {d.actor?.avatarUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={d.actor.avatarUrl} alt="" className="h-12 w-12 rounded-full object-cover" />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img src="/icon.png" alt="" className="h-12 w-12 rounded-2xl object-cover" />
          )}
          <span className={cn("absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full ring-2 ring-card", tintFor(d.category, d.type))}>
            <Icon className="h-3 w-3" />
          </span>
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-[19px] font-bold leading-snug tracking-[-0.01em]">{title}</h1>
          {d.actor ? (
            <Link href={profilePath(d.actor.handle)} className="mt-0.5 inline-block text-[13px] font-semibold text-primary">
              @{d.actor.handle}
            </Link>
          ) : (
            <p className="mt-0.5 text-[13px] text-muted-foreground">From Frenz</p>
          )}
        </div>
      </header>

      {d.body ? <p className="whitespace-pre-wrap break-words p-5 text-[15.5px] leading-relaxed">{d.body}</p> : null}

      <dl className="divide-y divide-border/50 border-t border-border/60">
        {rows.map(([k, v]) => (
          <div key={k} className="grid grid-cols-[6.5rem_1fr] gap-3 px-5 py-3">
            <dt className="text-[12px] font-semibold text-muted-foreground">{k}</dt>
            <dd className="min-w-0 break-words text-[14px]">{v}</dd>
          </div>
        ))}
      </dl>

      {d.destination && openLabel ? (
        <div className="border-t border-border/60 p-5">
          <Link href={d.destination} className="flex min-h-12 w-full items-center justify-center rounded-full bg-primary px-5 text-[15px] font-semibold text-primary-foreground">
            {openLabel}
          </Link>
        </div>
      ) : null}
    </article>
  );
}
