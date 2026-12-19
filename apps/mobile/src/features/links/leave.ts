/**
 * Leaving the app (owner, 2026-12-18): nothing opens a website without saying so first, like X/Twitter's
 * "You're leaving" notice. Every website, Safari or other browser the app opens goes through `openExternal`, which asks
 * first and names where the person is going. Sign-in with Google/Apple is not here: iOS shows its own sign-in sheet.
 */
import { Alert, Linking } from "react-native";
import * as WebBrowser from "expo-web-browser";

import { getApi } from "@/lib/api";

/** The site's name as people read it: "frenzsave.com", "checkout.bachs.io". Null for anything that isn't a web link. */
export function siteOf(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.hostname.replace(/^www\./, "") : null;
  } catch {
    return null;
  }
}

export function leaveText(site: string, why?: string): { title: string; body: string } {
  return { title: "You're leaving Frenz", body: `${why ? `${why}\n\n` : ""}This opens ${site} in your browser. Frenz doesn't control other websites.` };
}

/** Ask before leaving. Resolves true only when the person taps Continue. */
export function confirmLeave(site: string, why?: string): Promise<boolean> {
  const t = leaveText(site, why);
  return new Promise((resolve) =>
    Alert.alert(t.title, t.body, [
      { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      { text: "Continue", onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) }),
  );
}

/**
 * Open a website after asking. `system` opens the device's own browser (Safari); otherwise the in-app browser sheet.
 * Resolves false when the person stays, or the link isn't a web address (never opened).
 */
export async function openExternal(url: string, opts: { why?: string; system?: boolean } = {}): Promise<boolean> {
  const site = siteOf(url);
  if (!site) return false;
  if (!(await confirmLeave(site, opts.why))) return false;
  if (opts.system) await Linking.openURL(url).catch(() => undefined);
  else await WebBrowser.openBrowserAsync(url, { presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET });
  return true;
}

/**
 * A place shared in a chat, in the phone's own maps app (Apple Maps, Google Maps) — only apple maps or geo: links,
 * and only after asking, since it leaves Frenz.
 */
export async function openInMaps(url: string): Promise<boolean> {
  if (!/^(http:\/\/maps\.apple\.com\/\?|geo:)/.test(url)) return false;
  const go = await new Promise<boolean>((resolve) =>
    Alert.alert("Open in Maps?", "This leaves Frenz and opens the place in your maps app.", [
      { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      { text: "Open", onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) }),
  );
  if (go) await Linking.openURL(url).catch(() => undefined);
  return go;
}

/**
 * A Frenz website page, opened with the member already signed in (owner 2026-12-19: "it opens exactly the page the user
 * wants, not the sign-in page"). Asks first, like every website link; only then mints the one-time link (it lasts two
 * minutes), so reading the warning never wastes it. The server refuses paying pages for the iPhone app, and the app
 * never asks for one there (features/wallet/coin-buying.ts).
 */
export async function openSignedIn(path: string, opts: { why?: string } = {}): Promise<boolean> {
  if (!(await confirmLeave("frenzsave.com", opts.why))) return false;
  let url: string;
  try {
    url = await getApi().webHandoff(path);
  } catch {
    Alert.alert("Couldn't open the website", "Check your connection and try again.");
    return false;
  }
  if (!siteOf(url)) return false;
  await WebBrowser.openBrowserAsync(url, { presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET });
  return true;
}

/** An email to Frenz support (a report of an AI reply): only a mailto: to support, in the phone's mail app. */
export async function openSupportEmail(url: string): Promise<boolean> {
  if (!/^mailto:support@frenzsave\.com\?/.test(url)) return false;
  return Linking.openURL(url).then(
    () => true,
    () => false,
  );
}

/**
 * The payment partner's checkout (owner 2026-12-18: no "You're leaving" notice here). It opens in the in-app sheet over
 * Frenz, not Safari, and closes back into the app, so the person never leaves.
 */
export async function openCheckout(url: string): Promise<void> {
  await WebBrowser.openBrowserAsync(url, { presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET });
}
