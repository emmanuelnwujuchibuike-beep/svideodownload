import { ArrowRight, ChevronRight, Menu } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { ADS_SITE_PAGES, MAIN_SITE_URL, SELF_SERVE } from "@/lib/ads-site/site";
import { jsonLd } from "@/lib/seo/json-ld";
import { cn } from "@/lib/utils";

/*
  The ad site's chrome — server-rendered, no client JavaScript. The phone menu is a <details> element: it opens and
  closes without a script, so the page hydrates nothing but its one form.
*/

const MENU = ADS_SITE_PAGES.filter((p) => p.path !== "/" && p.path !== "/apply");

export const BUTTON_PRIMARY =
  "inline-flex min-h-[2.75rem] items-center justify-center gap-2 rounded-full bg-foreground px-5 text-[14.5px] font-semibold text-background transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-frenz-violet";
export const BUTTON_SECONDARY =
  "inline-flex min-h-[2.75rem] items-center justify-center gap-2 rounded-full border border-frenz-line bg-background px-5 text-[14.5px] font-semibold text-foreground transition-colors hover:bg-frenz-fill focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-frenz-violet";

function Wordmark() {
  return (
    <Link href="/" className="flex min-h-[2.75rem] items-center gap-2" aria-label="Frenzsave Ads — home">
      {/* the Frenz mark through the image optimiser (a 64 px PNG, not the 160 kB source), with no next/image JavaScript */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/_next/image?url=%2Fbrand%2Ffrenz-logo.png&w=64&q=75" alt="" width={32} height={32} className="h-8 w-8" />
      <span className="font-brand text-[17px] font-bold tracking-[-0.02em]">
        Frenzsave <span className="text-frenz-violet">Ads</span>
      </span>
    </Link>
  );
}

export function AdsHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-frenz-line/70 bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Wordmark />
        <nav aria-label="Main" className="hidden lg:block">
          <ul className="flex items-center gap-1">
            {MENU.map((p) => (
              <li key={p.path}>
                <Link href={p.path} className="rounded-full px-3 py-2 text-[14px] font-medium text-foreground/75 transition-colors hover:bg-frenz-fill hover:text-foreground">
                  {p.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex items-center gap-2">
          <Link href="/apply" className={cn(BUTTON_PRIMARY, "px-4 text-[13.5px] sm:px-5 sm:text-[14.5px]")}>
            Start advertising
          </Link>
          <details className="group relative lg:hidden">
            <summary aria-label="Menu" className="flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-full border border-frenz-line [&::-webkit-details-marker]:hidden">
              <Menu className="h-5 w-5" aria-hidden />
            </summary>
            <nav aria-label="Main" className="absolute right-0 top-[3.25rem] w-64 rounded-2xl border border-frenz-line bg-background p-2 shadow-frenz-float">
              <ul>
                {ADS_SITE_PAGES.map((p) => (
                  <li key={p.path}>
                    <Link href={p.path} className="flex min-h-[2.75rem] items-center rounded-xl px-3 text-[15px] font-medium hover:bg-frenz-fill">
                      {p.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}

export function AdsFooter() {
  const year = new Date().getUTCFullYear();
  return (
    <footer className="mt-24 border-t border-frenz-line">
      <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <Wordmark />
          <p className="mt-3 max-w-sm text-[14px] leading-relaxed text-muted-foreground">
            The advertising platform of Frenzsave — the video saver, creator studio and social app. Self-serve campaigns from a few dollars, and managed campaigns for brands and agencies.
          </p>
        </div>
        <nav aria-label="Advertising">
          <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Advertising</p>
          <ul className="mt-3 space-y-1">
            {ADS_SITE_PAGES.map((p) => (
              <li key={p.path}>
                <Link href={p.path} className="inline-flex min-h-[2.25rem] items-center text-[14px] text-foreground/80 hover:text-foreground">
                  {p.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <nav aria-label="Frenzsave">
          <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Advertisers</p>
          <ul className="mt-3 space-y-1">
            <li>
              <a href={SELF_SERVE.create} className="inline-flex min-h-[2.25rem] items-center text-[14px] text-foreground/80 hover:text-foreground">
                Create a campaign
              </a>
            </li>
            <li>
              <a href={SELF_SERVE.campaigns} className="inline-flex min-h-[2.25rem] items-center text-[14px] text-foreground/80 hover:text-foreground">
                My campaigns
              </a>
            </li>
            <li>
              <a href={MAIN_SITE_URL} className="inline-flex min-h-[2.25rem] items-center text-[14px] text-foreground/80 hover:text-foreground">
                frenzsave.com
              </a>
            </li>
            <li>
              <a href={`${MAIN_SITE_URL}/privacy`} className="inline-flex min-h-[2.25rem] items-center text-[14px] text-foreground/80 hover:text-foreground">
                Privacy
              </a>
            </li>
            <li>
              <a href={`${MAIN_SITE_URL}/terms`} className="inline-flex min-h-[2.25rem] items-center text-[14px] text-foreground/80 hover:text-foreground">
                Terms
              </a>
            </li>
          </ul>
        </nav>
      </div>
      <p className="mx-auto w-full max-w-6xl px-4 pb-10 text-[12.5px] text-muted-foreground sm:px-6">© {year} Frenzsave. All prices in US dollars.</p>
    </footer>
  );
}

/** The visible trail, with its schema in the page graph (lib/ads-site/seo.ts breadcrumbLd). */
export function Breadcrumbs({ label }: { label: string }) {
  return (
    <nav aria-label="Breadcrumb" className="text-[13px] text-muted-foreground">
      <ol className="flex items-center gap-1">
        <li>
          <Link href="/" className="hover:text-foreground">
            Frenzsave Ads
          </Link>
        </li>
        <li aria-hidden>
          <ChevronRight className="h-3.5 w-3.5" />
        </li>
        <li aria-current="page" className="font-medium text-foreground">
          {label}
        </li>
      </ol>
    </nav>
  );
}

/** A page's opening: breadcrumbs, the eyebrow, the H1 and the lead. */
export function PageIntro({ label, eyebrow, title, lead, children }: { label?: string; eyebrow: string; title: string; lead: ReactNode; children?: ReactNode }) {
  return (
    <div className="pb-4 pt-8 sm:pt-12">
      {label ? <Breadcrumbs label={label} /> : null}
      <p className="mt-6 text-[13px] font-semibold uppercase tracking-[0.1em] text-frenz-violet">{eyebrow}</p>
      <h1 className="mt-3 max-w-3xl font-brand text-[2.25rem] font-bold leading-[1.08] tracking-[-0.035em] sm:text-[3.25rem]">{title}</h1>
      <div className="mt-5 max-w-2xl text-[17px] leading-relaxed text-foreground/75">{lead}</div>
      {children}
    </div>
  );
}

export function Section({ id, title, lead, children, className }: { id: string; title: string; lead?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-labelledby={id} className={cn("mt-20", className)}>
      <h2 id={id} className="font-brand text-[1.65rem] font-bold leading-tight tracking-[-0.03em] sm:text-[2rem]">
        {title}
      </h2>
      {lead ? <div className="mt-3 max-w-2xl text-[15.5px] leading-relaxed text-muted-foreground">{lead}</div> : null}
      <div className="mt-7">{children}</div>
    </section>
  );
}

/** The closing call to action every page ends with. */
export function ClosingCta({ title = "Put your brand in front of Frenzsave", body }: { title?: string; body: string }) {
  return (
    <section aria-label="Start advertising" className="mt-24 rounded-[28px] border border-frenz-line bg-frenz-fill/60 px-6 py-10 sm:px-10">
      <h2 className="max-w-xl font-brand text-[1.75rem] font-bold leading-tight tracking-[-0.03em]">{title}</h2>
      <p className="mt-3 max-w-xl text-[15.5px] leading-relaxed text-muted-foreground">{body}</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link href="/apply" className={BUTTON_PRIMARY}>
          Start advertising <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
        <Link href="/pricing" className={BUTTON_SECONDARY}>
          See pricing
        </Link>
      </div>
    </section>
  );
}

export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(data) }} />;
}
