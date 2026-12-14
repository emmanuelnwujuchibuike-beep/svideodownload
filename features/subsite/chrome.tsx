import { ArrowRight, ChevronRight, Menu } from "lucide-react";
import Link from "@/features/subsite/link";
import type { ComponentType, ReactNode } from "react";

import { jsonLd } from "@/lib/seo/json-ld";
import { cn } from "@/lib/utils";

import { ArtHero, type HeroArt } from "./hero";

/*
  The chrome every product subdomain shares (ad.frenzsave.com, ai.frenzsave.com, …) — one design, each site its own
  name, menu and calls to action. Server-rendered with no client JavaScript: the phone menu is a <details> element that
  opens and closes without a script, so a page hydrates nothing but its own forms.

  `makeSiteChrome(config)` returns the site's bound components; each site's chrome file is that one call
  (features/ads-site/chrome.tsx, features/ai-site/chrome.tsx).
*/

export const BUTTON_PRIMARY =
  "inline-flex min-h-[2.75rem] items-center justify-center gap-2 rounded-full bg-foreground px-5 text-[14.5px] font-semibold text-background transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-frenz-violet";
export const BUTTON_SECONDARY =
  "inline-flex min-h-[2.75rem] items-center justify-center gap-2 rounded-full border border-frenz-line bg-background px-5 text-[14.5px] font-semibold text-foreground transition-colors hover:bg-frenz-fill focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-frenz-violet";

const MAIN = "https://www.frenzsave.com";

/**
 * Every Frenzsave site, linked from every subdomain's footer — so a search engine that finds one finds them all, and a
 * visitor can always reach the others (owner, 2026-12-05: "all separated subdomains well packaged for SEO").
 */
export const FRENZSAVE_SITES: readonly SiteLink[] = [
  { href: MAIN, label: "Frenzsave" },
  { href: "https://download.frenzsave.com", label: "Video downloader" },
  { href: "https://ai.frenzsave.com", label: "Frenz AI" },
  { href: "https://wallpapers.frenzsave.com", label: "Wallpapers" },
  { href: "https://me.frenzsave.com", label: "Frenz Social" },
  { href: "https://exclusive.frenzsave.com", label: "Frenz Exclusive" },
  { href: "https://ad.frenzsave.com", label: "Advertise" },
];

/** The legal and company pages — one copy of each, on frenzsave.com. */
export const LEGAL_LINKS: readonly SiteLink[] = [
  { href: `${MAIN}/terms`, label: "Terms of Service" },
  { href: `${MAIN}/privacy`, label: "Privacy Policy" },
  { href: `${MAIN}/dmca`, label: "Copyright (DMCA)" },
  { href: `${MAIN}/about`, label: "About" },
  { href: `${MAIN}/contact`, label: "Contact" },
];

export interface SiteLink {
  href: string;
  label: string;
  /** a shorter label for a phone, where the header has little room beside the name */
  short?: string;
}

export interface SiteChromeConfig {
  /** "Frenzsave" + the accent word ("Ads", "AI") */
  brand: { lead: string; accent: string };
  /** the desktop menu (the phone menu lists `pages`) */
  menu: readonly SiteLink[];
  /** every page, for the phone menu and the footer */
  pages: readonly SiteLink[];
  /** the header's one button */
  primary: SiteLink;
  footer: {
    blurb: string;
    pagesTitle: string;
    linksTitle: string;
    links: readonly SiteLink[];
    note: string;
    /** more link columns, before the standard ones (download.frenzsave.com: every downloader page and guide) */
    columns?: readonly { title: string; links: readonly SiteLink[] }[];
  };
  closing: { title: string; primary: SiteLink; secondary: SiteLink };
  /**
   * The link for this site's own pages. The plain-HTML sites have no router, so a plain anchor (the default);
   * download.frenzsave.com is an app page and passes next/link, so its pages open instantly, prefetched (owner,
   * 2026-12-05: "instant tap and open navigation like the frenzsave.com").
   */
  link?: LinkC;
}

type LinkC = ComponentType<{ href: string; className?: string; children?: ReactNode; "aria-label"?: string }>;

/** A same-site path is a Link; an address on another host is a plain anchor (no prefetch of a site it cannot help). */
function SiteAnchor({ href, className, children, as: L = Link }: { href: string; className?: string; children: ReactNode; as?: LinkC }) {
  return /^https?:\/\//.test(href) ? (
    <a href={href} className={className}>
      {children}
    </a>
  ) : (
    <L href={href} className={className}>
      {children}
    </L>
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

export function JsonLd({ data }: { data: unknown }) {
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(data) }} />;
}

/** One footer column: a heading and its links. */
function FooterList({ title, links, as }: { title: string; links: readonly SiteLink[]; as?: LinkC }) {
  return (
    <nav aria-label={title}>
      <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{title}</p>
      <ul className="mt-3 space-y-1">
        {links.map((l) => (
          <li key={l.href}>
            <SiteAnchor as={as} href={l.href} className="inline-flex min-h-[2.25rem] items-center text-[14px] text-foreground/80 hover:text-foreground">
              {l.label}
            </SiteAnchor>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function makeSiteChrome(c: SiteChromeConfig) {
  const L = c.link ?? Link;
  const home = `${c.brand.lead} ${c.brand.accent}`;

  function Wordmark() {
    return (
      <L href="/" className="flex min-h-[2.75rem] items-center gap-2" aria-label={`${home} — home`}>
        {/* the Frenz mark through the image optimiser (a 64 px PNG, not the 160 kB source), with no next/image JavaScript */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/_next/image?url=%2Fbrand%2Ffrenz-logo.png&w=64&q=75" alt="" width={32} height={32} className="h-8 w-8" />
        <span className="font-brand text-[17px] font-bold tracking-[-0.02em]">
          {c.brand.lead} <span className="text-frenz-violet">{c.brand.accent}</span>
        </span>
      </L>
    );
  }

  /**
   * `overHero`: the page opens on a rendered hero that runs up behind the header (download.frenzsave.com,
   * features/download-site/studio-css.ts) — the bar starts clear and fills in as the page scrolls (`dls-header`).
   */
  function Header({ overHero = false }: { overHero?: boolean } = {}) {
    return (
      <header className={cn("sticky top-0 z-30 border-b border-frenz-line/70 bg-background/95 pt-[env(safe-area-inset-top)] backdrop-blur supports-[backdrop-filter]:bg-background/80", overHero && "dls-header")}>
        <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          <Wordmark />
          <nav aria-label="Main" className="hidden lg:block">
            <ul className="flex items-center gap-1">
              {c.menu.map((p) => (
                <li key={p.href}>
                  <SiteAnchor as={L} href={p.href} className="rounded-full px-3 py-2 text-[14px] font-medium text-foreground/75 transition-colors hover:bg-frenz-fill hover:text-foreground">
                    {p.label}
                  </SiteAnchor>
                </li>
              ))}
            </ul>
          </nav>
          <div className="flex items-center gap-2">
            <SiteAnchor as={L} href={c.primary.href} className={cn(BUTTON_PRIMARY, "whitespace-nowrap px-4 text-[13.5px] sm:px-5 sm:text-[14.5px]")}>
              {c.primary.short ? (
                <>
                  <span className="sm:hidden">{c.primary.short}</span>
                  <span className="hidden sm:inline">{c.primary.label}</span>
                </>
              ) : (
                c.primary.label
              )}
            </SiteAnchor>
            <details className="group relative lg:hidden">
              <summary aria-label="Menu" className="flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded-full border border-frenz-line [&::-webkit-details-marker]:hidden">
                <Menu className="h-5 w-5" aria-hidden />
              </summary>
              <nav aria-label="Main" className="absolute right-0 top-[3.25rem] w-64 rounded-2xl border border-frenz-line bg-background p-2 shadow-frenz-float">
                <ul>
                  {c.pages.map((p) => (
                    <li key={p.href}>
                      <SiteAnchor as={L} href={p.href} className="flex min-h-[2.75rem] items-center rounded-xl px-3 text-[15px] font-medium hover:bg-frenz-fill">
                        {p.label}
                      </SiteAnchor>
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

  function Footer() {
    const year = new Date().getUTCFullYear();
    return (
      <footer className="mt-24 border-t border-frenz-line">
        <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-2 lg:grid-cols-4">
          <div className="md:col-span-2 lg:col-span-4">
            <Wordmark />
            <p className="mt-3 max-w-xl text-[14px] leading-relaxed text-muted-foreground">{c.footer.blurb}</p>
          </div>
          {(c.footer.columns ?? []).map((col) => (
            <FooterList as={L} key={col.title} title={col.title} links={col.links} />
          ))}
          <FooterList as={L} title={c.footer.pagesTitle} links={c.pages} />
          <FooterList as={L} title={c.footer.linksTitle} links={c.footer.links} />
          <FooterList as={L} title="Frenzsave sites" links={FRENZSAVE_SITES} />
        </div>
        <nav aria-label="Legal" className="mx-auto w-full max-w-6xl border-t border-frenz-line px-4 py-6 sm:px-6">
          <ul className="flex flex-wrap gap-x-5 gap-y-1">
            {LEGAL_LINKS.map((l) => (
              <li key={l.href}>
                <SiteAnchor as={L} href={l.href} className="inline-flex min-h-[2.25rem] items-center text-[13.5px] text-foreground/75 hover:text-foreground">
                  {l.label}
                </SiteAnchor>
              </li>
            ))}
          </ul>
        </nav>
        <p className="mx-auto w-full max-w-6xl px-4 pb-10 text-[12.5px] text-muted-foreground sm:px-6">
          © {year} Frenzsave. {c.footer.note}
        </p>
      </footer>
    );
  }

  /** The visible trail, with its schema in the page graph (the site's seo.ts breadcrumbLd). */
  function Breadcrumbs({ label }: { label: string }) {
    return (
      <nav aria-label="Breadcrumb" className="text-[13px] text-muted-foreground">
        <ol className="flex items-center gap-1">
          <li>
            <L href="/" className="hover:text-foreground">
              {home}
            </L>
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

  /** A page's opening: breadcrumbs, the eyebrow, the H1 and the lead — over the page's picture when it has one (./hero.tsx). */
  function PageIntro({ label, eyebrow, title, lead, children, art = null, scene }: { label?: string; eyebrow: string; title: string; lead: ReactNode; children?: ReactNode; art?: HeroArt | null; scene?: string }) {
    return (
      <ArtHero art={art} scene={scene} className={art ? "pb-4 pt-[4.5rem] sm:pt-12" : "pb-4 pt-8 sm:pt-12"}>
        {label ? <Breadcrumbs label={label} /> : null}
        <p className="mt-6 text-[13px] font-semibold uppercase tracking-[0.1em] text-frenz-violet">{eyebrow}</p>
        <h1 className="mt-3 max-w-3xl font-brand text-[2.25rem] font-bold leading-[1.08] tracking-[-0.035em] sm:text-[3.25rem]">{title}</h1>
        <div className="mt-5 max-w-2xl text-[17px] leading-relaxed text-foreground/75">{lead}</div>
        {children}
      </ArtHero>
    );
  }

  /** The closing call to action every page ends with. */
  function ClosingCta({ title = c.closing.title, body, primary = c.closing.primary }: { title?: string; body: string; primary?: SiteLink }) {
    return (
      <section aria-label={primary.label} className="mt-24 rounded-[28px] border border-frenz-line bg-frenz-fill/60 px-6 py-10 sm:px-10">
        <h2 className="max-w-xl font-brand text-[1.75rem] font-bold leading-tight tracking-[-0.03em]">{title}</h2>
        <p className="mt-3 max-w-xl text-[15.5px] leading-relaxed text-muted-foreground">{body}</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <SiteAnchor as={L} href={primary.href} className={BUTTON_PRIMARY}>
            {primary.label} <ArrowRight className="h-4 w-4" aria-hidden />
          </SiteAnchor>
          <SiteAnchor as={L} href={c.closing.secondary.href} className={BUTTON_SECONDARY}>
            {c.closing.secondary.label}
          </SiteAnchor>
        </div>
      </section>
    );
  }

  return { Header, Footer, Breadcrumbs, PageIntro, ClosingCta };
}
