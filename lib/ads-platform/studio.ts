/**
 * Apps Studio (0337) and the WhatsApp greeting — the pure rules, shared by the serving engine (server and browser), the
 * advertiser server and the tests.
 *
 * Owner, 2026-12-03:
 *   · "Make the Frenz studio page to show ads that are set as all slot, including videos — 5 is the limit user can show
 *     there, above 5 shows elsewhere and not there" — the STUDIO format's slot count (5, admin-editable) caps the pool in
 *     `eligibleForPlacement`; a 6th All-slots campaign keeps every other slot.
 *   · "only apps should show there — no WhatsApp link or Telegram link or Facebook or Instagram or Twitter link"
 *     → `isSocialDestination`. The SQL twin is `ad_is_social_destination` (0337): the same hosts.
 *   · "Make WhatsApp link to show an automated introduction message like hello business name, Am from Frenzsave I would like
 *     to know more about your business name" → `withWhatsAppIntro`, applied to every ad's link when the pool is built.
 */

export const STUDIO_PLACEMENT = "studio_page";
export const STUDIO_FORMAT = "STUDIO";
/** The ad_promotions row 0337 keeps in step with the Studio: on while every spot is taken and the admin set a percent. */
export const STUDIO_FULL_PROMOTION_ID = "5d0d1000-0337-4000-8000-000000000337";

/** Hosts that are a chat or a social profile, not an app or a website. Kept equal to 0337's `ad_is_social_destination`. */
const SOCIAL_HOST =
  /^([a-z0-9-]+\.)*(whatsapp\.(com|net)|wa\.me|t\.me|telegram\.(me|org|dog)|facebook\.com|fb\.(com|me|watch)|m\.me|instagram\.com|instagr\.am|twitter\.com|x\.com|t\.co)$/;

function hostOf(url: string | null | undefined): string | null {
  if (typeof url !== "string") return null;
  try {
    return new URL(url.trim()).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** A WhatsApp, Telegram, Facebook, Instagram or Twitter/X link — never shown in Apps Studio. */
export function isSocialDestination(url: string | null | undefined): boolean {
  const host = hostOf(url);
  return !!host && SOCIAL_HOST.test(host);
}

/** May an ad aimed at these pages join the Studio as an All-slots ad? Only one aimed at every page ("global"). */
export function allSlotsReachesStudio(targetPages: readonly string[] | null | undefined): boolean {
  return !targetPages || targetPages.length === 0 || targetPages.includes("all_pages");
}

/** The greeting a visitor sends when they tap a WhatsApp ad. */
export function whatsAppIntro(businessName: string): string {
  const name = businessName.replace(/\s+/g, " ").trim() || "there";
  return `Hello ${name}, I'm from Frenzsave. I would like to know more about ${name}.`;
}

/**
 * A WhatsApp chat link with the greeting filled in — wa.me/<number>, api.whatsapp.com/send and whatsapp.com/send. A link
 * that already carries its own message keeps it, and a link that cannot take one (a group invite, a wa.me/message/… short
 * link, a catalogue) is returned unchanged. Any other link is returned unchanged.
 */
export function withWhatsAppIntro(url: string, businessName: string): string {
  const host = hostOf(url);
  if (!host) return url;
  let u: URL;
  try {
    u = new URL(url.trim());
  } catch {
    return url;
  }
  const path = u.pathname.replace(/\/+$/, "");
  const chat =
    (host === "wa.me" || host === "www.wa.me") ? /^\/\+?\d{6,15}$/.test(path) :
    (host === "api.whatsapp.com" || host === "whatsapp.com" || host === "www.whatsapp.com") ? path === "/send" :
    false;
  if (!chat) return url;
  if ((u.searchParams.get("text") ?? "").trim()) return url;
  u.searchParams.set("text", whatsAppIntro(businessName));
  return u.toString();
}
