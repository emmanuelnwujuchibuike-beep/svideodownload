import type { Metadata } from "next";

import { SiteFooterMinimal } from "@/components/layout/site-footer";
import { SiteHeader } from "@/components/layout/site-header";
import { FrenzAIWelcome } from "@/features/ai/frenz-ai-welcome";
import { getShowcaseSlides } from "@/lib/ai/showcase/server";

/**
 * ═══════════════════════════════════════════════════════════════════════════
 *  /ai — Frenz AI, for everybody
 * ═══════════════════════════════════════════════════════════════════════════
 *
 * Owner, 2026-09-08: "the visible to sign out user in admin dashboard is on but
 * the ai clean vignette and ai button in landing page direct to login, instead
 * of to open the ai page so anonymous users can use."
 *
 * Exactly right, and it was the missing half. The switch, the guest quota, the
 * guest subject and the anonymous job path were all built; the two entry points
 * pointed at `/studio/ai`, which lives behind the Studio shell's auth redirect.
 * A signed-out visitor pressing "Try AI Clean" was sent to a login form.
 *
 * ── 🔴 THIS IS THE INDEXABLE ONE ────────────────────────────────────────────
 *
 * The original reason for a public Frenz AI page (2026-09-08): "make it
 * anonymous and so google adsense crawler can see it and so it can be indexed
 * in google". So this route is in the MARKETING group — real header, real
 * footer, crawlable, no auth read that would un-static it — and it is the one
 * with metadata and a canonical.
 *
 * `/studio/ai` stays as it is for signed-in members inside the Studio shell.
 * Both render the same `FrenzAIWelcome`, so there is one design and two doors.
 *
 * ── The switch is honoured, and it is the only thing that gates this ────────
 *
 * `frenzAiPublicEnabled` is what the owner turns off once AdSense has approved.
 * When it is off a signed-out visitor is sent to sign in — which is the old
 * behaviour, deliberately, because that is what "turn off Frenz AI from
 * unsigned in users" means.
 *
 * A signed-in member is never redirected either way: the switch is about
 * ANONYMOUS access, not about the feature.
 */
/**
 * ── 🔴 NOINDEX. FRENZ AI IS NOT A PUBLIC PRODUCT ANY MORE ───────────────────
 *
 * Owner, 2026-09-09, as a PERMANENT product rule: "AI must NOT be publicly
 * exposed as a major landing-page feature, indexed standalone page, or publicly
 * usable tool… Remove AI metadata/title/description from public SEO surfaces."
 *
 * This page carried a keyword-shaped title ("remove captions and text from your
 * videos"), a marketing description ending "no sign-up needed", a canonical and
 * a full Open Graph block — all of it correct under the previous rule, which
 * was to be crawlable for the AdSense review, and all of it now exactly what
 * the new rule forbids.
 *
 * What replaces it is the minimum a browser tab needs and nothing a search
 * engine can use:
 *
 *   · `robots: index/follow false` — a `Disallow` in robots.txt stops the
 *     fetch but NOT a URL-only listing from an external link, so the page has
 *     to say it itself;
 *   · no `canonical` — a canonical is an instruction about how to index
 *     something that should not be indexed;
 *   · no Open Graph — that block exists to make the page shareable into feeds
 *     and previews, which is public promotion by another route;
 *   · a plain, factual title with no keywords in it.
 *
 * ⚠️ Removing the metadata is NOT sufficient on its own, and the spec says so:
 * "Do not simply hide AI visually while leaving publicly indexable content
 * behind it." The route also has to stop serving content to anonymous
 * visitors — see the auth gate below.
 */
export const metadata: Metadata = {
  title: "Frenz AI",
  robots: { index: false, follow: false, nocache: true },
};

/*
  Statically generated with ISR, like every other marketing page. It reads the
  operator switch through the service-role client (no cookies, no headers), so
  nothing here opts the route out of static rendering — the same discipline
  `getLandingSettings` was built for.
*/
/*
  ── 🔴 A CLOCK FOR SOMETHING THAT IS ALREADY AN EVENT (2026-10-05) ───

  This was 300 — a five-minute ISR window on a public marketing page. Under
  crawler traffic alone that is a regeneration treadmill that never stops:
  every turn bills ISR Writes AND Fast Origin Transfer AND Fluid Active CPU
  AND Observability Events, for a page whose content changes when an
  ADMINISTRATOR saves a switch and at no other moment.

  The only input is `getLandingSettings`, and `app/api/admin/landing/route.ts`
  already calls `revalidatePath("/", "layout")` the instant that save
  succeeds — which drops this page with everything else under the root
  layout. The clock was duplicating a bust that already happens, so it is now
  the layout's own 86400 and freshness stays exact.

  The standing rule this restores: freshness is an EVENT, not a clock
  (hard-law-never-ship-idle-consumption-2026-10-04).
*/
export const revalidate = 86400;
/*
  🔴 force-static, like every other page in this group (2026-12-05). Without it, each regeneration died on Vercel with
  "Page changed from static to dynamic at runtime /ai, reason: no-store fetch …upstash.io/pipeline" — the marketing
  layout's reel warm-up reads the feed through the Redis cache — so /ai kept serving one old copy for good: the one
  rendered without the hero videos (owner: "the ai page doesn't show the video from the download hero"). This page
  reads no cookie or header (the sign-in gate is middleware), so nothing changes for a visitor.
*/
export const dynamic = "force-static";

export default async function PublicFrenzAIPage() {
  /*
    ── 🟢 THIS ONE PAGE IS OPEN TO GUESTS AGAIN (owner, 2026-10-05) ─────────

    "the promo should replace rule … anonymous users should only see the
    welcome page and description, when they click the explore it show a pop up
    modal that says sign in or login to use frenz ai features."

    So middleware.ts exempts exactly `/ai` (lib/auth/ai-public-paths.ts) and
    every `/ai/*` tool stays guarded. The notes below describe the rule this
    replaces and why the gate lives in middleware; both still hold for the
    tools. The metadata stays noindex — the owner opened the page to visitors,
    not to search engines.

    The slides are read here, at render, from a data cache that only an admin
    save invalidates — a visitor never asks for them.
  */
  const slides = await getShowcaseSlides();

  /*
    Off means off. Sending them to the signed-in route is right rather than
    showing a dead page: that route's own redirect takes them to login with a
    `next` that brings them back afterwards, so the journey still completes.
  */
  /*
    ── 🔴 SIGNED IN, OR NOTHING (owner, 2026-09-09, standing product rule) ───

    "AI must NOT be publicly exposed as a major landing-page feature, indexed
    standalone page, or publicly usable tool… If an unauthenticated user
    somehow attempts to access an AI route directly, securely redirect them to
    the normal authentication flow."

    This route used to render for anonymous visitors whenever
    `frenzAiPublicEnabled` was on — deliberately, so the AdSense crawler could
    see the feature. That rule is replaced, and the setting no longer decides
    anything here: an unauthenticated request is redirected unconditionally.

    🔴 The redirect goes to the SIGNED-IN route rather than straight to
    /login, because that route already resolves the sign-in journey properly —
    it sends an anonymous visitor to login with a `next` that brings them back
    to the AI page afterwards. One implementation of that flow, not two.

    ⚠️ This is the page half. The API half is enforced independently in
    `resolveAiSubject`, which returns a null subject for anyone without a
    session — because a page redirect protects nothing from a direct fetch.
  */
  /*
    ── 🔴 THE AUTH GATE MOVED TO MIDDLEWARE, AND THAT IS A PERFORMANCE FIX ───

    Owner, 2026-09-09: "the ai pages still doesnt cache and open instant like
    the download history, it should cache and not load on every entry."

    This page used to call `createClient()` and `getUser()` here to enforce
    the signed-in-only rule. The rule is right; doing it HERE forced the route
    dynamic, so every entry paid a Supabase round-trip before any HTML — on a
    page that had been ISR and instant.

    `middleware.ts` now guards `/ai` and `/studio`, where a visitor with no
    auth cookie is redirected with NO `getUser()` call at all. Same guarantee,
    none of the per-entry cost, and this route is cacheable again.

    ⚠️ The API gate is separate and still there: `resolveAiSubject` refuses an
    anonymous subject on every AI endpoint, because a direct fetch never passes
    through a page.
  */

  return (
    <>
      <SiteHeader landing />
      <main
        className="container max-w-3xl px-3 pb-10 sm:pb-14"
        style={{ paddingTop: "calc(var(--frenz-header-bottom, calc(var(--frenz-safe-top, 0px) + 4rem)) + 1rem)" }}
      >
        {/*
          The hrefs point at the PUBLIC-group routes. Passing them rather than
          hard-coding inside the component is what lets a single design serve
          both doors — the Studio page passes nothing and gets the Studio routes.
        */}
        <FrenzAIWelcome base="/ai" slides={slides} />
      </main>
      {/* The closing line only (owner, 2026-09-13) — see SiteFooterMinimal. */}
      <SiteFooterMinimal />
    </>
  );
}
