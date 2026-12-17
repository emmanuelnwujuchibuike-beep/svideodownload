/**
 * Google and Apple sign-in, through the SAME Supabase project as the website.
 *
 * Google: Supabase's hosted OAuth page in an in-app browser session, PKCE, then
 *   the returned code is exchanged for a session here. Needs `frenz://auth/callback`
 *   in Supabase → Authentication → URL Configuration → Redirect URLs.
 * Apple (iOS): the native Apple sheet returns an identity token, handed to
 *   Supabase with signInWithIdToken. Needs the Apple provider enabled in Supabase
 *   with `com.frenzsave.app` as an authorized client ID — the website has no Apple
 *   sign-in yet, so this is pending owner setup (see apps/mobile/README.md).
 *
 * Both buttons are shown only when switched on in the env (EXPO_PUBLIC_AUTH_*),
 * so a button that can only fail never appears (the repo's truth rule).
 */
import * as Linking from "expo-linking";
import * as WebBrowser from "expo-web-browser";
import { Platform } from "react-native";

import { getSupabase } from "@/lib/supabase";

WebBrowser.maybeCompleteAuthSession();

export type AuthResult = { ok: true } | { ok: false; cancelled?: boolean; message: string };

/**
 * Where Supabase sends the browser after Google. A FIXED address on iOS/Android:
 * iOS's sign-in sheet (ASWebAuthenticationSession) catches any address with this
 * scheme itself, so it also works inside Expo Go, whose own `exp://…` addresses are
 * long and carry query strings that Supabase's allow-list doesn't match reliably.
 * Supabase → Authentication → URL Configuration → Redirect URLs needs `frenz://**`.
 */
export const NATIVE_REDIRECT = "frenz://auth/callback";

export function oauthRedirectUrl(): string {
  return Platform.OS === "web" ? Linking.createURL("auth/callback") : NATIVE_REDIRECT;
}

/** Pull `code` (or an error description) out of the redirect URL. */
export function parseOAuthRedirect(url: string): { code: string } | { error: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const params = new URLSearchParams(parsed.search);
  if (parsed.hash.length > 1) new URLSearchParams(parsed.hash.slice(1)).forEach((v, k) => params.set(k, v));
  const code = params.get("code");
  if (code) return { code };
  const error = params.get("error_description") ?? params.get("error");
  return error ? { error } : null;
}

export async function signInWithGoogle(): Promise<AuthResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: "Sign-in isn't configured in this build." };

  const redirectTo = oauthRedirectUrl();
  const { data, error } = await sb.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo, skipBrowserRedirect: true },
  });
  if (error || !data.url) return { ok: false, message: error?.message ?? "Couldn't start Google sign-in." };

  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
  if (result.type !== "success") return { ok: false, cancelled: true, message: "Sign-in was cancelled." };

  const parsed = parseOAuthRedirect(result.url);
  if (!parsed) return { ok: false, message: "Google didn't return a sign-in code." };
  if ("error" in parsed) return { ok: false, message: parsed.error };

  const exchanged = await sb.auth.exchangeCodeForSession(parsed.code);
  if (exchanged.error) return { ok: false, message: exchanged.error.message };
  return { ok: true };
}

export async function appleSignInAvailable(): Promise<boolean> {
  if (Platform.OS !== "ios") return false;
  const Apple = await import("expo-apple-authentication");
  return Apple.isAvailableAsync();
}

export async function signInWithApple(): Promise<AuthResult> {
  const sb = getSupabase();
  if (!sb) return { ok: false, message: "Sign-in isn't configured in this build." };
  if (Platform.OS !== "ios") return { ok: false, message: "Sign in with Apple is available on iPhone." };

  const Apple = await import("expo-apple-authentication");
  try {
    const credential = await Apple.signInAsync({
      requestedScopes: [Apple.AppleAuthenticationScope.FULL_NAME, Apple.AppleAuthenticationScope.EMAIL],
    });
    if (!credential.identityToken) return { ok: false, message: "Apple didn't return an identity token." };
    const { error } = await sb.auth.signInWithIdToken({ provider: "apple", token: credential.identityToken });
    if (error) return { ok: false, message: error.message };
    return { ok: true };
  } catch (e) {
    const code = (e as { code?: string }).code;
    if (code === "ERR_REQUEST_CANCELED") return { ok: false, cancelled: true, message: "Sign-in was cancelled." };
    return { ok: false, message: "Sign in with Apple failed. Try again." };
  }
}
