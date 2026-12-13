import { MapPin } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { CalendarIcon } from "@/features/frenz-ui/icons";
import { VerifiedBadge } from "@/features/frenz-ui/primitives";
import { CoverViewer } from "@/features/profile/cover-viewer";
import { LivingGlow } from "@/features/profile/living-glow";
import { cn, formatCompactNumber } from "@/lib/utils";

/*
  The profile hero (design/Profile.dc.html, updated 2026-10-18), shared by the owner's and a
  visitor's view so the two can never drift: the cover running under the status bar, the
  avatar overlapping it on the left, the name in Sora with the seal, the handle and the
  profile type, bio, joined date, a white stats card and the action row — on the white page,
  no glass card around it. Every piece of data and every action is the page's own; this file
  only arranges them.
*/


/**
 * The cover: the member's banner (or the Living Profile light), a soft scrim at its foot for the avatar. A cover picture
 * opens full-screen when tapped (CoverViewer, 2026-11-28); `owner` adds "Remove cover" there. `name` labels the view.
 */
export function ProfileCover({ bannerUrl, joinedAt, name, owner = false, children }: { bannerUrl: string | null; joinedAt: string; name: string; owner?: boolean; children?: ReactNode }) {
  return (
    // no cover picture: the plain app white (owner, 2026-10-31: "should show [no] purple or blue background, rather a plain
    // app white") — no theme wash, no glow, no dark scrim; the scrim only exists to seat the avatar on a photo
    <div className={cn("relative h-[calc(210px+var(--frenz-safe-top))] w-full overflow-hidden sm:h-60 sm:rounded-3xl", bannerUrl ? "frenz-profile-wash" : "bg-frenz-page")}>
      {bannerUrl ? (
        <>
          <Image src={bannerUrl} alt="" fill priority sizes="(max-width: 1024px) 100vw, 900px" className="object-cover" />
          <LivingGlow joinedAt={joinedAt} />
          <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-[90px] bg-gradient-to-t from-black/55 to-transparent" />
          {/* under the cover's own controls (children, below), which stay on top and keep working */}
          <CoverViewer src={bannerUrl} name={name} canRemove={owner} />
        </>
      ) : (
        // no cover picture (owner's design file, 2026-11-27): the purple wave is gone — a vertical light sky blue fading
        // into white (#BBD6FF → #D9E9FF → #EEF5FF → white), like TikTok's default cover, running up under the status
        // bar so the top edge has no line. One static gradient (globals.css .fz-cover): nothing at rest.
        <div aria-hidden className="fz-cover pointer-events-none absolute inset-0" />
      )}
      {children}
    </div>
  );
}

/** Avatar on the left over the cover's edge, something (the streak) on the right, then who this is. */
export function ProfileIdentity({
  avatar,
  aside,
  name,
  verified,
  badges,
  handle,
  typeLabel,
  handleExtras,
  extras,
  bio,
  website,
  location = null,
  joined,
}: {
  avatar: ReactNode;
  aside?: ReactNode;
  name: string;
  verified: boolean;
  /** The plan badge etc. — beside the name, after the seal. */
  badges?: ReactNode;
  handle: string;
  /** "BUSINESS", "CREATOR"… — only for a declared profile type. */
  typeLabel?: string | null;
  /** Small marks on the handle line after the handle (the visitor hero's type icon and reputation rank). */
  handleExtras?: ReactNode;
  /** Headline, mood / status, reputation — under the handle when there is any. */
  extras?: ReactNode;
  bio?: string | null;
  website?: string | null;
  /** 0344: "City, Country" — only when the member lets this viewer see it (lib/profile/location-server.ts) */
  location?: string | null;
  /** null = not in the hero (the visitor hero shows it under the media grid — owner, 2026-12-13) */
  joined: string | null;
}) {
  /*
    A long name never runs off the screen (owner, 2026-10-29, with a screenshot of "richmondodurokwarteng99" cut at the
    edge): the size steps down with the length so most names still sit on one line, and `overflow-wrap: anywhere`
    breaks a single unbroken word as the last resort. `min-w-0` lets the heading shrink inside the flex row.
  */
  const nameSize = name.length <= 14 ? "text-[30px] tracking-[-1px]" : name.length <= 20 ? "text-[25px] tracking-[-0.75px]" : "text-[21px] tracking-[-0.5px]";
  return (
    <section className="frenz-ui relative flex flex-col gap-3.5 px-5">
      <div className="-mt-[52px] flex items-end justify-between">
        {avatar}
        {aside ? <div className="pb-1">{aside}</div> : null}
      </div>

      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className={cn("m-0 min-w-0 max-w-full font-heading font-extrabold leading-tight text-frenz-ink [overflow-wrap:anywhere]", nameSize)}>{name}</h1>
          {verified ? <VerifiedBadge size={22} /> : null}
          {badges}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[15px] text-frenz-muted">
          <span className="min-w-0 max-w-full [overflow-wrap:anywhere]">@{handle}</span>
          {typeLabel ? (
            <>
              <span aria-hidden>·</span>
              <span className="rounded-md bg-frenz-violet/10 px-2 py-0.5 text-xs font-bold uppercase tracking-[0.4px] text-frenz-violet">{typeLabel}</span>
            </>
          ) : null}
          {handleExtras}
        </div>
        {extras}
      </div>

      {bio || website || joined || location ? (
        <div className="flex flex-col gap-1.5">
          {bio ? <p className="m-0 text-base leading-[1.45] text-frenz-ink/90">{bio}</p> : null}
          {/* the location in its OWN section under the bio (owner 2026-12-12: "so users don't confuse it with other write up
              on profile") — a pin, a label, the place; only when this viewer may see it (0344/0350) */}
          {location ? (
            <p className="m-0 mt-1.5 mb-0.5 flex items-center gap-1.5 text-[15px] font-semibold text-frenz-ink" aria-label={`Location: ${location}`}>
              <MapPin className="h-[17px] w-[17px] shrink-0 text-frenz-violet" aria-hidden />
              <span className="min-w-0 truncate">{location}</span>
            </p>
          ) : null}
          {website || joined ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-frenz-muted">
            {website ? (
              <a href={website} target="_blank" rel="nofollow noopener" className="font-semibold text-frenz-blue hover:underline">
                {website.replace(/^https?:\/\//, "")}
              </a>
            ) : null}
            {joined ? (
              <span className="inline-flex items-center gap-1.5">
                <CalendarIcon size={14} />
                {joined}
              </span>
            ) : null}
          </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** The design's white stats card: four figures, Followers / Following open their lists. */
export function ProfileStats({ stats }: { stats: { label: string; value: number; href?: string }[] }) {
  return (
    <div className={cn("mx-5 mt-3.5 grid rounded-[20px] border border-frenz-line bg-frenz-card py-3.5", stats.length >= 5 ? "grid-cols-5" : "grid-cols-4")}>
      {stats.map((s, i) => {
        const inner = (
          <>
            <span className="font-heading text-[19px] font-bold tabular-nums text-frenz-ink">{formatCompactNumber(s.value)}</span>
            <span className="text-xs font-semibold text-frenz-muted">{s.label}</span>
          </>
        );
        const cls = cn("flex min-h-11 flex-col items-center justify-center gap-0.5 no-underline", i > 0 && "border-l border-frenz-line");
        return s.href ? (
          <Link key={s.label} href={s.href} className={cn(cls, "transition active:opacity-70")}>
            {inner}
          </Link>
        ) : (
          <div key={s.label} className={cls}>
            {inner}
          </div>
        );
      })}
    </div>
  );
}

/** The row of actions under the stats (Edit profile + Share profile, or a visitor's Follow / Message …). */
export function ProfileActionRow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("frenz-ui mx-5 mt-3.5 flex items-center gap-2.5", className)}>{children}</div>;
}

/** The design's dark primary action (Edit profile) — solid ink, not the gradient. */
export const PROFILE_PRIMARY_BUTTON =
  "flex h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-[14px] bg-frenz-ink text-[15px] font-bold text-frenz-page no-underline transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frenz-violet focus-visible:ring-offset-2";
/** The design's white secondary action. */
export const PROFILE_SECONDARY_BUTTON =
  "flex h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-[14px] border border-frenz-line bg-frenz-card text-[15px] font-bold text-frenz-ink no-underline transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frenz-violet";
