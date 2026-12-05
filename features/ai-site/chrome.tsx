import { BUTTON_PRIMARY, BUTTON_SECONDARY, JsonLd, makeSiteChrome, Section } from "@/features/subsite/chrome";
import { AI_SITE_MENU, AI_SITE_PAGES, MAIN_SITE_URL } from "@/lib/ai-site/site";
import { KLING_MODEL_CHOICE } from "@/lib/ai/kling/features/capabilities";

/* ai.frenzsave.com's chrome: the shared subdomain design (features/subsite/chrome.tsx) with Frenz AI's words. */

export { BUTTON_PRIMARY, BUTTON_SECONDARY, JsonLd, Section };

/** The tools live on frenzsave.com, where the sign-in is (owner, 2026-12-05: the public site only moves). */
export const OPEN_AI = { href: `${MAIN_SITE_URL}/ai`, label: "Open Frenz AI" } as const;

const chrome = makeSiteChrome({
  brand: { lead: "Frenz", accent: "AI" },
  menu: AI_SITE_MENU.map((p) => ({ href: p.path, label: p.label })),
  pages: AI_SITE_PAGES.map((p) => ({ href: p.path, label: p.label })),
  primary: OPEN_AI,
  footer: {
    blurb:
      `The creative studio inside Frenzsave: text to video and image to video with Kling's video models (${KLING_MODEL_CHOICE}), lip sync, natural text to speech and voice cloning — on one credit balance.`,
    pagesTitle: "Frenz AI",
    linksTitle: "Create",
    links: [
      OPEN_AI,
      { href: `${MAIN_SITE_URL}/ai/history`, label: "My creations" },
    ],
    note: "Frenzsave is not affiliated with Kling AI.",
  },
  closing: {
    title: "Make your first creation",
    primary: OPEN_AI,
    secondary: { href: "/pricing", label: "See pricing" },
  },
});

export const AiHeader = chrome.Header;
export const AiFooter = chrome.Footer;
export const PageIntro = chrome.PageIntro;
export const ClosingCta = chrome.ClosingCta;
