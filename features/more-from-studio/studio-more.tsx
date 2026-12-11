import { ArrowUpRight, LayoutGrid, X } from "lucide-react";

import { minifyInline } from "@/lib/perf/inline-min";
import { studioOrigins, type StudioLink } from "@/lib/more-from-studio/links-model";
import { STUDIO_ADS_SCRIPT, STUDIO_ADS_LIST_ID, STUDIO_ADS_SECTION_ID } from "@/lib/more-from-studio/studio-ads";
import { CUBE_CELL, CUBE_ICON, CubeFace } from "@/features/downloads/hero-tiles";
import { cn } from "@/lib/utils";

import { STUDIO_SHEET_ID } from "./sheet-id";

/**
 * Apps Studio — a button under the paste card that opens a sheet of apps: the paid Apps Studio ads first (0337, up to 5:
 * the slot's own buyers, then All-slots campaigns aimed at every page), then the team's own projects from Admin → Landing
 * → "More from Frenz Studio" (lib/more-from-studio/links.ts), each with its site's og:image, title and description.
 *
 * Owner, 2026-12-03: "The title and description of the Frenz studio page, not the button, should be changed … to Apps
 * Studio. Apps Recommended for you." The button keeps its word "Studio".
 *
 * 🔴 ZERO JAVASCRIPT BUNDLE (owner, 2026-11-05: "it shouldn't touch the landing/download page budget"). This is a SERVER
 * component and the sheet is the browser's own `popover`: the button opens it with `popovertarget`, a tap outside or
 * Esc closes it — no React state, no client component, nothing added to the route's first-load JS. Its images sit in
 * the closed popover (display:none) with loading="lazy", so they are not requested at page load either: LCP/FCP are
 * untouched.
 *
 * The "handshake" is a ~1 kB inline script that does nothing until the visitor reaches for the button:
 *   • pointer over / focus on the button → preconnect (DNS + TCP + TLS) to every linked site, warm the card images, and
 *     fetch the Studio ad runtime (public/studio-ads.js — a static file, never part of any route's JS) which reads the
 *     shared CDN-cached ad payload and warms the ads' pictures and video covers;
 *   • the sheet opens → prefetch each linked page (Speculation Rules where supported, else a rel=prefetch hint), so the
 *     tap on a card navigates into an already-fetched document. The ad runtime buffers the videos in view, so a tap
 *     plays at once.
 * Team links open in the SAME tab on purpose: a browser only uses a prefetched page for a same-tab navigation. Ads open
 * in a new tab, like every ad on Frenzsave.
 * Browsers without `popover` (iOS < 17) get no button rather than a dead one.
 */

export { STUDIO_SHEET_ID } from "./sheet-id";

const SCRIPT = minifyInline(`
(function () {
  if (window.__frenzStudio) return;
  window.__frenzStudio = 1;
  var d = document;
  if (!HTMLElement.prototype.hasOwnProperty("popover")) {
    d.documentElement.classList.add("no-popover");
    return;
  }
  var warmed = 0, fetched = 0, ads = 0;
  function sheet() { return d.getElementById("${STUDIO_SHEET_ID}"); }
  function add(rel, href) {
    var l = d.createElement("link");
    l.rel = rel;
    l.href = href;
    d.head.appendChild(l);
  }
  function loadAds() {
    var s = sheet();
    if (ads || !s || !s.getAttribute("data-ads-src")) return;
    ads = 1;
    var t = d.createElement("script");
    t.src = s.getAttribute("data-ads-src");
    t.async = true;
    d.head.appendChild(t);
  }
  function warm() {
    var s = sheet();
    if (warmed || !s) return;
    warmed = 1;
    JSON.parse(s.getAttribute("data-origins") || "[]").forEach(function (o) { add("preconnect", o); });
    s.querySelectorAll("img").forEach(function (i) { i.loading = "eager"; });
    loadAds();
  }
  function prefetch() {
    var s = sheet();
    if (fetched || !s) return;
    fetched = 1;
    var urls = [];
    s.querySelectorAll("a[data-studio-link]").forEach(function (a) { urls.push(a.href); });
    if (!urls.length) return;
    if (HTMLScriptElement.supports && HTMLScriptElement.supports("speculationrules")) {
      var r = d.createElement("script");
      r.type = "speculationrules";
      r.textContent = JSON.stringify({ prefetch: [{ source: "list", urls: urls, eagerness: "immediate" }] });
      d.head.appendChild(r);
    } else {
      urls.forEach(function (u) { add("prefetch", u); });
    }
  }
  function nearTrigger(e) {
    var t = e.target;
    if (t && t.closest && t.closest("[data-studio-trigger]")) warm();
  }
  d.addEventListener("pointerover", nearTrigger, { passive: true, capture: true });
  d.addEventListener("pointerdown", nearTrigger, { passive: true, capture: true });
  d.addEventListener("focusin", nearTrigger, true);
  d.addEventListener("beforetoggle", function (e) {
    if (e.target && e.target.id === "${STUDIO_SHEET_ID}" && e.newState === "open") { warm(); prefetch(); }
  }, true);
})();
`);

const INGEST = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const INGEST_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

/**
 * `trigger={false}`: the sheet only — its button lives elsewhere (the Download page's top bar, owner 2026-12-11: "take the
 * studio button upwards where the wallet was"); any `popovertarget` naming STUDIO_SHEET_ID opens it.
 */
export function StudioMore({ links, className, trigger = true }: { links: StudioLink[]; className?: string; trigger?: boolean }) {
  return (
    <>
      {/* the first cube of the hero row (owner, 2026-12-01: "in cubes … all buttons' descriptions shortened to one word") —
          the word under it is just "Studio". Still the browser's own popover. */}
      {trigger ? (
        <button
          type="button"
          popoverTarget={STUDIO_SHEET_ID}
          data-studio-trigger=""
          data-track="studio_more_opened"
          aria-label="Apps Studio"
          className={cn(CUBE_CELL, "[.no-popover_&]:hidden", className)}
        >
          <CubeFace label="Studio" icon={<LayoutGrid {...CUBE_ICON} aria-hidden />} />
        </button>
      ) : null}

      <div
        id={STUDIO_SHEET_ID}
        popover="auto"
        role="dialog"
        aria-labelledby="frenz-studio-title"
        data-origins={JSON.stringify(studioOrigins(links))}
        data-ads-src={STUDIO_ADS_SCRIPT}
        data-ingest={INGEST}
        data-ingest-key={INGEST_KEY}
        className="mb-0 mt-auto max-h-[92dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-[28px] border-0 bg-white p-0 text-frenz-ink shadow-2xl backdrop:bg-black/45 dark:bg-neutral-950 sm:mb-auto sm:rounded-[28px]"
      >
        <div className="sticky top-0 z-10 border-b border-black/5 bg-white/90 px-5 pb-3 pt-2 backdrop-blur-xl dark:border-white/10 dark:bg-neutral-950/90">
          <span aria-hidden className="mx-auto mb-2.5 block h-1 w-9 rounded-full bg-black/15 dark:bg-white/20 sm:hidden" />
          <div className="flex items-center gap-3">
            <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-frenz-violet text-white shadow-sm">
              <LayoutGrid className="h-5 w-5" strokeWidth={2.3} />
            </span>
            <div className="min-w-0 flex-1">
              <p id="frenz-studio-title" className="m-0 text-[18px] font-bold leading-tight tracking-tight">
                Apps Studio
              </p>
              <p className="m-0 mt-0.5 text-[13px] text-frenz-muted">Apps Recommended for you</p>
            </div>
            <button
              type="button"
              popoverTarget={STUDIO_SHEET_ID}
              popoverTargetAction="hide"
              aria-label="Close"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black/5 text-frenz-ink dark:bg-white/10"
            >
              <X aria-hidden className="h-4 w-4" strokeWidth={2.5} />
            </button>
          </div>
        </div>

        <div className="px-4 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-3">
          {/* Apps Studio ads (0337) — filled by public/studio-ads.js when there are any; stays hidden otherwise */}
          <section id={STUDIO_ADS_SECTION_ID} hidden aria-label="Sponsored apps" className="mb-5">
            <ul id={STUDIO_ADS_LIST_ID} className="m-0 flex list-none flex-col gap-3 p-0" />
          </section>

          {links.length > 0 ? (
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
              {links.map((link) => (
                <li key={link.id}>
                  <a
                    href={link.url}
                    data-studio-link=""
                    data-track="studio_link_clicked"
                    className="block overflow-hidden rounded-[22px] bg-white text-frenz-ink no-underline shadow-[0_1px_3px_rgba(0,0,0,0.08)] ring-1 ring-black/[0.06] transition active:scale-[0.99] dark:bg-neutral-900 dark:ring-white/10"
                  >
                    {link.image ? (
                      // eslint-disable-next-line @next/next/no-img-element -- an external/R2 og:image, shown only once the sheet opens; next/image would add a client chunk
                      <img
                        src={link.image}
                        alt=""
                        width={1200}
                        height={630}
                        loading="lazy"
                        decoding="async"
                        className="block aspect-[1.91/1] h-auto w-full bg-black/5 object-cover"
                      />
                    ) : null}
                    <span className="flex items-center gap-3 px-4 py-3.5">
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-bold leading-snug">{link.title}</span>
                        {link.description ? (
                          <span className="mt-1 line-clamp-2 text-[13px] leading-snug text-frenz-muted">{link.description}</span>
                        ) : null}
                        <span className="mt-1.5 block text-[12px] font-medium text-frenz-violet">{link.siteName}</span>
                      </span>
                      <span className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-frenz-violet/10 px-3 text-[13px] font-semibold text-frenz-violet">
                        Open <ArrowUpRight aria-hidden className="h-3.5 w-3.5" strokeWidth={2.5} />
                      </span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <p data-studio-empty="" className="m-0 py-10 text-center text-[14px] text-frenz-muted">
              New apps are on the way.
            </p>
          )}
        </div>
      </div>

      <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />
    </>
  );
}
