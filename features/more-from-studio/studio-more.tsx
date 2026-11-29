import { ArrowUpRight, LayoutGrid, X } from "lucide-react";

import { minifyInline } from "@/lib/perf/inline-min";
import { studioOrigins, type StudioLink } from "@/lib/more-from-studio/links-model";
import { cn } from "@/lib/utils";

/**
 * "More from Frenz Studio" — a button under the paste card that opens a sheet of the owner's other projects, each shown
 * with its site's og:image, title and description (owner, 2026-11-05). Links come from Admin → Landing → "More from
 * Frenz Studio" (lib/more-from-studio/links.ts).
 *
 * 🔴 ZERO JAVASCRIPT BUNDLE (owner, same day: "it shouldn't touch the landing/download page budget"). This is a SERVER
 * component and the sheet is the browser's own `popover`: the button opens it with `popovertarget`, a tap outside or
 * Esc closes it — no React state, no client component, nothing added to the route's first-load JS. Its images sit in
 * the closed popover (display:none) with loading="lazy", so they are not requested at page load either: LCP/FCP are
 * untouched.
 *
 * The "handshake" is a ~1 kB inline script that does nothing until the visitor reaches for the button:
 *   • pointer over / focus on the button → preconnect (DNS + TCP + TLS) to every linked site, and warm the card images;
 *   • the sheet opens → prefetch each linked page (Speculation Rules where supported, else a rel=prefetch hint), so the
 *     tap on a card navigates into an already-fetched document.
 * Links open in the SAME tab on purpose: a browser only uses a prefetched page for a same-tab navigation.
 * Browsers without `popover` (iOS < 17) get no button rather than a dead one.
 *
 * Renders nothing when no link is enabled, so a fresh site shows no empty button.
 */

export const STUDIO_SHEET_ID = "frenz-studio";

const SCRIPT = minifyInline(`
(function () {
  if (window.__frenzStudio) return;
  window.__frenzStudio = 1;
  var d = document;
  if (!HTMLElement.prototype.hasOwnProperty("popover")) {
    d.documentElement.classList.add("no-popover");
    return;
  }
  var warmed = 0, fetched = 0;
  function sheet() { return d.getElementById("${STUDIO_SHEET_ID}"); }
  function add(rel, href) {
    var l = d.createElement("link");
    l.rel = rel;
    l.href = href;
    d.head.appendChild(l);
  }
  function warm() {
    var s = sheet();
    if (warmed || !s) return;
    warmed = 1;
    JSON.parse(s.getAttribute("data-origins") || "[]").forEach(function (o) { add("preconnect", o); });
    s.querySelectorAll("img").forEach(function (i) { i.loading = "eager"; });
  }
  function prefetch() {
    var s = sheet();
    if (fetched || !s) return;
    fetched = 1;
    var urls = [];
    s.querySelectorAll("a[data-studio-link]").forEach(function (a) { urls.push(a.href); });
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
  d.addEventListener("focusin", nearTrigger, true);
  d.addEventListener("beforetoggle", function (e) {
    if (e.target && e.target.id === "${STUDIO_SHEET_ID}" && e.newState === "open") { warm(); prefetch(); }
  }, true);
})();
`);

export function StudioMore({ links, className }: { links: StudioLink[]; className?: string }) {
  if (links.length === 0) return null;
  return (
    <>
      {/* left of "Advertise on Frenz", the same pill size it always had (owner, 2026-11-29: "it should be the size the Frenz
          studio button was"). Solid black, not glass ("coloured or black or both … very visible and not cause visual
          noise"); the ad pill beside it is the violet */}
      <div className={cn("flex w-full", className)}>
        <button
          type="button"
          popoverTarget={STUDIO_SHEET_ID}
          data-studio-trigger=""
          data-track="studio_more_opened"
          className="inline-flex min-h-[40px] w-full min-w-0 items-center justify-center gap-[5px] whitespace-nowrap rounded-full px-2 py-2 text-[12px] font-semibold leading-none max-[380px]:text-[11.5px] max-[365px]:px-1.5 max-[365px]:text-[11px] bg-[#16161d] text-white shadow-[0_10px_24px_-14px_rgba(10,10,20,0.7)] transition active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-frenz-violet focus-visible:ring-offset-2 dark:ring-1 dark:ring-inset dark:ring-white/15 [.no-popover_&]:hidden"
        >
          <LayoutGrid aria-hidden className="h-3.5 w-3.5 shrink-0 text-[#c9b2ff]" strokeWidth={2.4} />
          More from Frenz Studio
        </button>
      </div>

      <div
        id={STUDIO_SHEET_ID}
        popover="auto"
        role="dialog"
        aria-label="More from Frenz Studio"
        data-origins={JSON.stringify(studioOrigins(links))}
        className="mb-0 mt-auto max-h-[85dvh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-[26px] border-0 bg-white p-0 text-frenz-ink shadow-2xl backdrop:bg-black/40 dark:bg-neutral-900 sm:mb-auto sm:rounded-[26px]"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-white/95 px-5 pb-3 pt-4 dark:bg-neutral-900/95">
          <div className="min-w-0">
            <p className="m-0 text-[17px] font-bold">More from Frenz Studio</p>
            <p className="m-0 mt-0.5 text-[13px] text-frenz-muted">Other apps from the team behind Frenz</p>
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

        <ul className="m-0 flex list-none flex-col gap-3 px-4 pb-[calc(env(safe-area-inset-bottom)+1.25rem)] pt-1">
          {links.map((link) => (
            <li key={link.id}>
              <a
                href={link.url}
                data-studio-link=""
                data-track="studio_link_clicked"
                className="block overflow-hidden rounded-[20px] border border-black/5 bg-white text-frenz-ink no-underline shadow-sm transition active:scale-[0.99] dark:border-white/10 dark:bg-neutral-800"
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
                <span className="flex items-start gap-3 px-4 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-bold leading-snug">{link.title}</span>
                    {link.description ? (
                      <span className="mt-1 line-clamp-2 text-[13px] leading-snug text-frenz-muted">{link.description}</span>
                    ) : null}
                    <span className="mt-1.5 block text-[12px] font-medium text-frenz-violet">{link.siteName}</span>
                  </span>
                  <ArrowUpRight aria-hidden className="mt-0.5 h-5 w-5 shrink-0 text-frenz-muted" strokeWidth={2.3} />
                </span>
              </a>
            </li>
          ))}
        </ul>
      </div>

      <script dangerouslySetInnerHTML={{ __html: SCRIPT }} />
    </>
  );
}
