import { Heart, LayoutGrid, MapPin, UserCheck, Users } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";

import { CalendarIcon } from "@/features/frenz-ui/icons";
import { VerifiedBadge } from "@/features/frenz-ui/primitives";
import { CoverViewer } from "@/features/profile/cover-viewer";
import { LivingGlow } from "@/features/profile/living-glow";
import { cn, formatCompactNumber } from "@/lib/utils";

/*
  The profile hero (design/Profile.dc.html, updated 2026-10-18; the header redesign of 2026-12-16 is
  design/ProfileHeader.dc.html — a shorter cover, the lilac band, figures with glyphs and no card), shared by the owner's and a
  visitor's view so the two can never drift: the cover running under the status bar, the
  avatar overlapping it on the left, the name in Sora with the seal, the handle and the
  profile type, bio, joined date, a white stats card and the action row — on the white page,
  no glass card around it. Every piece of data and every action is the page's own; this file
  only arranges them.
*/


/**
 * The cover: the member's banner (or the Living Profile light), its foot fading into the white band under it. A cover picture
 * opens full-screen when tapped (CoverViewer, 2026-11-28); `owner` adds "Remove cover" there. `name` labels the view.
 */
export function ProfileCover({ bannerUrl, joinedAt, name, owner = false, children }: { bannerUrl: string | null; joinedAt: string; name: string; owner?: boolean; children?: ReactNode }) {
  return (
    // no cover picture: the plain app white (owner, 2026-10-31: "should show [no] purple or blue background, rather a plain
    // app white") — no theme wash, no glow, no dark scrim; the scrim only exists to seat the avatar on a photo
    <div className={cn("relative h-[calc(176px+var(--frenz-safe-top))] w-full overflow-hidden sm:h-60 sm:rounded-3xl", bannerUrl ? "frenz-profile-wash" : "bg-frenz-page")}>
      {bannerUrl ? (
        <>
          {/* quality 90 (owner, 2026-12-17: "never reduce … cover picture quality"): the optimizer still re-encodes to
              AVIF/WebP at the shown width — smaller, not softer — instead of the default 75 */}
          <Image src={bannerUrl} alt="" fill priority quality={90} sizes="(max-width: 1024px) 100vw, 900px" className="object-cover" />
          <LivingGlow joinedAt={joinedAt} />
          {/* the cover's foot melts into the white band under it (owner, 2026-12-17: "the cover picture bottom must fade
              and blend together with the hero white section") — the page colour, eased in over the lower part, no line */}
          <div aria-hidden className="fz-cover-fade pointer-events-none absolute inset-x-0 bottom-0 h-[55%]" />
          {/* under the cover's own controls (children, below), which stay on top and keep working */}
          <CoverViewer src={bannerUrl} name={name} canRemove={owner} />
        </>
      ) : (
        // no cover picture (owner, 2026-12-16): the band's violet + pink glow, lighter, running up under the status bar
        // and down into the band with no line. Static gradients only (globals.css .fz-cover): nothing at rest.
        <div aria-hidden className="fz-cover pointer-events-none absolute inset-0" />
      )}
      {children}
    </div>
  );
}

/**
 * The band under the cover (owner's "Profile header redesign", 2026-12-16): white warming to lilac, a violet glow on
 * the left and a pink one on the right (globals.css .fz-profile-band — static CSS gradients, nothing else). It wraps the
 * identity, stats, actions and highlights so the glow sits behind all of them; the sections' wrapper carries
 * .fz-profile-band-tail, so the tabs sit on the same glow with no white gap.
 */
export function ProfileBand({ children }: { children: ReactNode }) {
  return <div className="fz-profile-band">{children}</div>;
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
  const nameSize = name.length <= 14 ? "text-[26px] tracking-[-0.5px]" : name.length <= 20 ? "text-[23px] tracking-[-0.5px]" : "text-[20px] tracking-[-0.4px]";
  return (
    <section className="frenz-ui relative flex flex-col gap-3 px-5">
      <div className="-mt-[44px] flex items-end justify-between">
        {avatar}
        {aside ? <div className="pb-1">{aside}</div> : null}
      </div>

      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <h1 className={cn("m-0 min-w-0 max-w-full font-heading font-extrabold leading-tight text-frenz-ink [overflow-wrap:anywhere]", nameSize)}>{name}</h1>
          {verified ? <VerifiedBadge size={20} /> : null}
          {badges}
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[15px] text-frenz-muted">
          <span className="min-w-0 max-w-full [overflow-wrap:anywhere]">@{handle}</span>
          {typeLabel ? (
            <span className="rounded-md bg-frenz-violet/10 px-2 py-[3px] text-[10px] font-bold uppercase leading-none tracking-[0.8px] text-frenz-violet">{typeLabel}</span>
          ) : null}
          {handleExtras}
        </div>
        {extras}
      </div>

      {bio || website || joined || location ? (
        <div className="flex flex-col gap-2.5">
          {bio ? <p className="m-0 text-[15px] leading-[22px] text-frenz-ink/90">{bio}</p> : null}
          {/* one quiet meta row (the redesign, 2026-12-16): the place — only when this viewer may see it (0344/0350) —
              the website and the joined date, each with its own glyph so none reads as part of the bio */}
          {website || joined || location ? (
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-[13px] text-frenz-muted">
              {location ? (
                <span className="inline-flex min-w-0 max-w-full items-center gap-1.5" aria-label={`Location: ${location}`}>
                  <MapPin className="h-[15px] w-[15px] shrink-0" strokeWidth={2} aria-hidden />
                  <span className="min-w-0 truncate">{location}</span>
                </span>
              ) : null}
              {website ? (
                <a href={website} target="_blank" rel="nofollow noopener" className="font-semibold text-frenz-blue hover:underline">
                  {website.replace(/^https?:\/\//, "")}
                </a>
              ) : null}
              {joined ? (
                <span className="inline-flex items-center gap-1.5">
                  <CalendarIcon size={15} />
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

/** A glyph per figure (the redesign, 2026-12-16): violet line icons, the likes a filled pink heart. */
const STAT_ICON: Record<string, ReactNode> = {
  Posts: <LayoutGrid className="h-3.5 w-3.5 text-frenz-violet" strokeWidth={2.2} aria-hidden />,
  Followers: <Users className="h-[15px] w-[15px] text-frenz-violet" strokeWidth={2.2} aria-hidden />,
  Following: <UserCheck className="h-[15px] w-[15px] text-frenz-violet" strokeWidth={2.2} aria-hidden />,
  Likes: <Heart className="h-3.5 w-3.5 fill-[#DB2777] text-[#DB2777]" strokeWidth={0} aria-hidden />,
};

/**
 * The figures row (the redesign, 2026-12-16): no card — four figures straight on the band, each with its glyph, split
 * by short lilac rules. Followers / Following open their lists.
 */
export function ProfileStats({ stats }: { stats: { label: string; value: number; href?: string }[] }) {
  return (
    <div className={cn("mx-5 mt-4 grid", stats.length >= 5 ? "grid-cols-5" : "grid-cols-4")}>
      {stats.map((s, i) => {
        const inner = (
          <>
            {i > 0 ? <span aria-hidden className="absolute bottom-3 left-0 top-3 w-px bg-frenz-violet/20" /> : null}
            <span className="flex items-center gap-1 font-heading text-[19px] font-extrabold leading-6 tabular-nums text-frenz-ink">
              {STAT_ICON[s.label] ?? null}
              {formatCompactNumber(s.value)}
            </span>
            <span className="text-xs font-medium text-frenz-muted">{s.label}</span>
          </>
        );
        const cls = "relative flex min-h-11 flex-col items-center justify-center gap-0.5 py-2.5 no-underline";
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
  return <div className={cn("frenz-ui mx-5 mt-3 flex items-center gap-2", className)}>{children}</div>;
}

/** The design's dark primary action (Edit profile) — solid ink, not the gradient. */
export const PROFILE_PRIMARY_BUTTON =
  "flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl bg-frenz-ink text-sm font-bold text-frenz-page no-underline transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frenz-violet focus-visible:ring-offset-2";
/** The design's white secondary action. */
export const PROFILE_SECONDARY_BUTTON =
  "flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl border border-frenz-violet/15 bg-frenz-card text-sm font-bold text-frenz-ink no-underline transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frenz-violet";
