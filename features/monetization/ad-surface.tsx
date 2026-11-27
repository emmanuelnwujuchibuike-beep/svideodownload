"use client";

import dynamic from "next/dynamic";
import { HouseAd } from "@/features/ads-platform/serve/house-ad-lazy";
import { useEffect, useState } from "react";

import { useSlotProvider } from "@/features/ads-platform/serve/use-slot-provider";
import { slotForZone } from "@/lib/ads-platform/slot-registry";
import type { AdZone } from "@/lib/monetization/types";
import { cn } from "@/lib/utils";

import { AdSlot } from "./ad-slot";
import { useShowAds } from "./use-show-ads";

// the paid provider's renderer — fetched only when a paid campaign occupies this slot
const SelfAdCard = dynamic(() => import("@/features/ads-platform/serve/self-ad-card").then((m) => m.SelfAdCard), { ssr: false });

/**
 * The shared frame for an in-page ad placement.
 *
 * ── One component so every placement looks like the same product ──────────────
 *
 * The brief was for ads that read as part of the design rather than as things
 * pasted on top of it — the SofaScore model, where a unit sits on a solid card
 * in the page's own rhythm, with a small label, and no dismiss control. Doing
 * that per call site is how the home page and the downloader pages end up with
 * two different-looking "premium" treatments, so the treatment lives here and
 * the call sites choose only a placement and a width.
 *
 * ── It renders NOTHING until the slot says there is an ad ─────────────────────
 *
 * This is the whole reason the component exists rather than a `className`.
 * `AdSlot` returns null for an unseeded zone, and a card, a label and padding
 * around null is the "empty white space" that was reported. Seven of the eight
 * zones were unseeded when this was written, so the empty case is the NORMAL
 * case and has to be the default state.
 *
 * ── The label is deliberate, not decoration ───────────────────────────────────
 *
 * A unit styled to belong to the page is, without a label, a unit disguised as
 * editorial content. That is a dark pattern and, for AdSense specifically, a
 * policy violation. "Sponsored" is the smallest honest thing that keeps the
 * placement clearly identifiable while still looking designed.
 */
export function AdSurface({
  zone,
  className,
  /** Constrains the card. Match it to the content column it sits under. */
  maxWidth = "max-w-2xl",
  label = "Sponsored",
  /**
   * Drop the card, the padding and the caption, and let the unit span its
   * container.
   *
   * Owner, 2026-08-30: "the slot isnt full width, i still see some white
   * background border round it."
   *
   * The card treatment is right for a fixed-size banner sitting in a column of
   * text — it gives a 300x250 somewhere to live. It is wrong for a full-motion
   * vertical video, where the border reads as a frame around an advert rather
   * than something to watch, and where capping the width wastes the format.
   *
   * 🔴 Disclosure is NOT lost with the caption. `ExoClickUnit` — the format
   * every full-bleed zone here serves — draws its own "Ad" badge and mute
   * control ON the video, which is exactly how TikTok and Instagram mark a
   * sponsored clip. Do not set this on a zone seeded with a bare display banner,
   * which carries no label of its own.
   */
  fullBleed = false,
  feedFrame = false,
  wideSelfAd = false,
  onResolved,
}: {
  zone: AdZone;
  className?: string;
  maxWidth?: string;
  label?: string | null;
  fullBleed?: boolean;
  /** A PAID (self-serve) campaign here uses the wide card — the landing and download pages (owner, 2026-11-27). */
  wideSelfAd?: boolean;
  /** The feed (2026-10-24): a paid card spans the feed's full width like a post, its media in the post frame. */
  feedFrame?: boolean;
  /**
   * Mirrors `AdSlot`'s own `onResolved` up to this surface's parent.
   *
   * Added for the in-feed placement (2026-08-24), which reserves vertical space
   * BEFORE the ad answers so a late arrival cannot shove posts downward, and
   * therefore has to know when to release that reservation. This component
   * already computes the answer for its own `hidden` class — a parent that
   * needed it was otherwise forced to duplicate the whole card treatment just
   * to get at it, which is exactly the divergence this component exists to
   * prevent.
   */
  onResolved?: (hasAd: boolean) => void;
}) {
  const { showAds, ready } = useShowAds(zone);
  const [hasAd, setHasAd] = useState<boolean | null>(null);
  /*
    Ad Platform Part 5 — ONE physical slot, ONE provider (owner, 2026-10-08:
    docs/AD_PLATFORM_PART5_SLOTS_ADDENDUM.md). This container IS the canonical
    slot named by its zone (lib/ads-platform/slot-registry.ts). Where that slot
    can carry a paid campaign, the resolver picks the provider first and only
    that one is mounted: the paid creative here, or the network unit below
    exactly as before. Zones with no paid placement skip all of this.
  */
  const slot = slotForZone(zone);
  const { state: occupant, networkEmpty } = useSlotProvider(slot?.id ?? "", slot?.pages?.[0] ?? null);
  const paid = slot && occupant.status === "ready" && occupant.provider === "frenzsave" ? occupant : null;
  const answered = (has: boolean) => {
    setHasAd(has);
    onResolved?.(has);
    if (!has && slot) networkEmpty();
  };

  useEffect(() => {
    if (paid) onResolved?.(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!paid]);
  // A slot the resolver gave to nobody renders nothing, so it must SAY so: a parent holding a
  // reserved box open until the answer (the feed) otherwise kept an empty gap (owner 2026-10-14).
  const house = !!slot && occupant.status === "ready" && occupant.provider === "house";
  useEffect(() => {
    if (house) onResolved?.(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [house]);
  const noProvider = !!slot && occupant.status !== "pending" && !paid && occupant.provider === null;
  useEffect(() => {
    if (noProvider) onResolved?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noProvider]);

  // `ready` guards the premium check: rendering before the plan resolves would
  // flash an ad frame at a paying user.
  if (!ready || !showAds) return null;

  if (slot) {
    // decide first — never mount two providers in one slot
    if (occupant.status === "pending") return null;
    if (paid) {
      return (
        <div data-ad-slot={slot.id} data-ad-provider="frenzsave" className={className}>
          <SelfAdCard ads={paid.ads} rules={paid.rules} placement={slot.paidPlacement!} page={slot.pages?.[0] ?? "all_pages"} feedFrame={feedFrame} wide={wideSelfAd} />
        </div>
      );
    }
    if (occupant.status === "ready" && occupant.provider === "house") return <HouseAd slot={slot.id} className={className} />;
    if (occupant.provider === null) return null;
  }

  // Full-bleed: no card, no padding, no caption, no width cap — the creative IS
  // the presentation. Still collapses to nothing until the slot confirms an ad.
  if (fullBleed) {
    return (
      <div data-ad-slot={slot?.id ?? zone} className={cn("w-full", hasAd !== true && "hidden", className)} aria-hidden={hasAd !== true}>
        {/*
          NOTE: `fullBleed` is deliberately NOT forwarded to AdSlot.

          Two different ideas got conflated and it showed: on this surface it
          means DROP THE CARD, while AdSlot's `fullBleed` means FILL THE
          PARENT'S HEIGHT — which only the full-screen reels slide wants.
          Forwarding it made in-page units render `h-full` on a black ground,
          measured live at 406x722 with a black backdrop. Left off, the unit
          uses its natural width + creative aspect + transparent ground.
        */}
        <AdSlot
          zone={zone}
          dismissible={false}
          onResolved={answered}
        />
      </div>
    );
  }

  return (
    /*
      The card SHRINKS TO THE AD rather than filling a fixed column.

      `maxWidth` was applied as a width, so a 468×60 leaderboard sat inside a
      `max-w-2xl` card with wide bands of empty card either side of it — the ad
      looked lost in a box built for something else. `w-fit` makes the card hug
      whatever the unit turns out to be, and `maxWidth` becomes a ceiling rather
      than a target, so an oversized or responsive unit is still constrained to
      the content column.
    */
    <div
      data-ad-slot={slot?.id ?? zone}
      className={cn(
        "mx-auto w-fit max-w-full",
        maxWidth,
        hasAd !== true && "hidden",
        className,
      )}
      aria-hidden={hasAd !== true}
    >
      <div className="rounded-2xl border border-border/60 bg-card p-3 shadow-soft">
        {label ? (
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground/70">
            {label}
          </p>
        ) : null}
        {/*
          The slot keeps a fixed position in the tree and the WRAPPER is hidden,
          rather than the slot being conditionally mounted. Mounting it only
          after it answers is impossible — it is the thing that asks — and
          moving it between branches would remount it into a second request.
        */}
        <AdSlot
          zone={zone}
          dismissible={false}
          onResolved={answered}
        />
      </div>
    </div>
  );
}
