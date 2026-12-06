import type { Metadata } from "next";
import { createElement, type ReactNode } from "react";

import { featureOf } from "@/lib/analytics/features";
import { CRITICAL_CSS } from "@/lib/perf/critical/subsites";

import { escapeHtml, renderToHtml } from "./html";
import { MAIN_LINK_WARM_SCRIPT, SUBSITE_NAV_SCRIPT, pageViewScript } from "./scripts";

/**
 * A whole subdomain page as plain HTML (owner, 2026-12-05: under 1.6 s, under 2 s on slow 4G, under 100 KB). The page's
 * own CSS is inlined (lib/perf/critical/subsites.ts, ~10 kB compressed), the one heading font is preloaded from this
 * host, and the only script is the page view plus whatever the page itself needs (a form). No React runtime, no app
 * shell, no third-party tags.
 */

/** The heading font (Outfit 700, latin — the same file next/font ships to the app), in public/brand (cached a week, like the logos). */
export const SUBSITE_FONT = "/brand/outfit-700-latin-v1.woff2";

const BASE_CSS =
  `@font-face{font-family:Outfit;font-style:normal;font-weight:700;font-display:swap;src:url(${SUBSITE_FONT}) format("woff2")}` +
  // the app's font variables, here without next/font: the system UI face for text (Inter-like on every phone), Outfit for headings
  `:root{--font-sans:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;--font-brand:Outfit,var(--font-sans);--font-heading:var(--font-brand);--font-body:var(--font-sans);--font-display:var(--font-brand);--frenz-safe-top:env(safe-area-inset-top,0px)}` +
  `html{-webkit-text-size-adjust:100%}body{font-family:var(--font-sans)}`;

export interface SubsiteDocument {
  /** "%s · Frenzsave Ads" */
  template: string;
  /** the site's header and footer */
  Header: () => ReactNode;
  Footer: () => ReactNode;
  /** the internal folder (/ads-site) — the page view is recorded under it */
  folder: string;
  /** extra inline script every page of this site carries (the ad site's referral carry) */
  script?: string;
  /** origins this site's pages load content from (the wallpaper images) — connected to while the HTML still streams */
  preconnect?: readonly string[];
}

function titleOf(meta: Metadata, template: string): string {
  const t = meta.title;
  if (!t) return template.replace("%s", "").replace(/^\s*·\s*/, "");
  if (typeof t === "string") return template.replace("%s", t);
  if ("absolute" in t && t.absolute) return t.absolute;
  if ("default" in t && t.default) return t.default;
  return String(t);
}

const urlOf = (u: unknown): string | null => (typeof u === "string" ? u : u instanceof URL ? u.toString() : null);

/** The <head> tags a page's Next metadata asks for — the subset these pages use. */
export function headOf(meta: Metadata, template: string): string {
  const tags: string[] = [`<title>${escapeHtml(titleOf(meta, template))}</title>`];
  const m = (name: string, content: unknown, attr: "name" | "property" = "name") => {
    if (content === null || content === undefined || content === "") return;
    tags.push(`<meta ${attr}="${escapeHtml(name)}" content="${escapeHtml(String(content))}">`);
  };
  m("description", meta.description);
  const canonical = urlOf(meta.alternates?.canonical);
  if (canonical) tags.push(`<link rel="canonical" href="${escapeHtml(canonical)}">`);
  const robots = meta.robots;
  if (robots && typeof robots === "object") m("robots", `${robots.index === false ? "noindex" : "index"},${robots.follow === false ? "nofollow" : "follow"}`);
  const og = meta.openGraph as Record<string, unknown> | undefined;
  if (og) {
    m("og:type", og.type, "property");
    m("og:url", urlOf(og.url), "property");
    m("og:site_name", og.siteName, "property");
    m("og:title", og.title, "property");
    m("og:description", og.description, "property");
    m("og:locale", og.locale, "property");
    if (og.modifiedTime) m("article:modified_time", og.modifiedTime, "property");
    for (const img of (og.images as { url: string; width?: number; height?: number; alt?: string }[] | undefined) ?? []) {
      m("og:image", img.url, "property");
      if (img.width) m("og:image:width", img.width, "property");
      if (img.height) m("og:image:height", img.height, "property");
      if (img.alt) m("og:image:alt", img.alt, "property");
    }
  }
  const tw = meta.twitter as Record<string, unknown> | undefined;
  if (tw) {
    m("twitter:card", tw.card);
    m("twitter:title", tw.title);
    m("twitter:description", tw.description);
    for (const img of (tw.images as string[] | undefined) ?? []) m("twitter:image", img);
  }
  return tags.join("");
}

/** The HTML page, as a Response. `status` 404 for a page that does not exist. */
export function subsiteResponse(site: SubsiteDocument, input: { meta: Metadata; body: ReactNode; path: string; script?: string; status?: number }): Response {
  const body = renderToHtml(
    createElement(
      "div",
      { className: "flex min-h-dvh flex-col bg-background text-foreground" },
      createElement("a", { href: "#main", className: "sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-foreground focus:px-4 focus:py-2 focus:text-background" }, "Skip to content"),
      createElement(site.Header),
      createElement("main", { id: "main", className: "mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6" }, input.body),
      createElement(site.Footer),
    ),
  );
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  /*
    `once`: a site-wide script that binds to the document and must run once per tab — the in-page navigator
    (SUBSITE_NAV_SCRIPT) re-runs only the PAGE's own scripts (its page view, its form) after each swap.
  */
  const scripts: { js: string; once: boolean }[] = [
    { js: input.status && input.status !== 200 ? "" : supabaseUrl && anonKey ? pageViewScript({ supabaseUrl, anonKey, path: `${site.folder}${input.path === "/" ? "" : input.path}`, feature: featureOf("page_view") }) : "", once: false },
    { js: site.script ?? "", once: true },
    { js: input.script ?? "", once: false },
    // frenzsave.com links: warm after load, spinner on tap (lib/subsites/scripts.ts)
    { js: MAIN_LINK_WARM_SCRIPT, once: true },
    // this site's own links: open in place, no full reload (lib/subsites/scripts.ts)
    { js: SUBSITE_NAV_SCRIPT, once: true },
  ].filter((s) => !!s.js);
  const html =
    `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="theme-color" content="#ffffff">` +
    headOf(input.meta, site.template) +
    `<link rel="icon" href="/icon.png" type="image/png"><link rel="apple-touch-icon" href="/apple-icon.png">` +
    (site.preconnect ?? []).map((o) => `<link rel="preconnect" href="${escapeHtml(o)}">`).join("") +
    `<link rel="preload" href="${SUBSITE_FONT}" as="font" type="font/woff2" crossorigin>` +
    `<style>${BASE_CSS}${CRITICAL_CSS}</style></head><body>${body}` +
    scripts.map((s) => `<script${s.once ? " data-fz-once" : ""}>${s.js.replace(/<\/script/gi, "<\\/script")}</script>`).join("") +
    `</body></html>`;
  return new Response(html, { status: input.status ?? 200, headers: { "content-type": "text/html; charset=utf-8" } });
}

/** A page that does not exist (an unknown category or explainer): a real 404, in the site's own frame. */
export function subsiteNotFound(site: SubsiteDocument): Response {
  return subsiteResponse(site, {
    meta: { title: "Page not found", robots: { index: false, follow: true } },
    path: "/404",
    status: 404,
    body: createElement(
      "div",
      { className: "py-24" },
      createElement("h1", { className: "font-brand text-[2.25rem] font-bold tracking-[-0.03em]" }, "This page isn’t here"),
      createElement("p", { className: "mt-3 text-[16px] text-muted-foreground" }, "It may have moved, or the address has a typo."),
      createElement("a", { href: "/", className: "mt-6 inline-flex min-h-[2.75rem] items-center rounded-full bg-foreground px-5 text-[14.5px] font-semibold text-background" }, "Go to the home page"),
    ),
  });
}
