import { describe, expect, it, vi } from "vitest";

import { NATIVE_REDIRECT, oauthRedirectUrl, parseOAuthRedirect } from "./oauth";

// vi.mock is hoisted above the imports by vitest.
vi.mock("react-native", () => ({ Platform: { OS: "ios" } }));
vi.mock("expo-linking", () => ({ createURL: (p: string) => `exp://u.expo.dev/abc?channel-name=preview/--/${p}` }));
vi.mock("expo-web-browser", () => ({ maybeCompleteAuthSession: () => undefined }));
vi.mock("@/lib/supabase", () => ({ getSupabase: () => null }));

describe("Google sign-in return address", () => {
  it("is the fixed frenz:// address on the phone (never Expo Go's long exp:// one)", () => {
    expect(oauthRedirectUrl()).toBe("frenz://auth/callback");
    expect(NATIVE_REDIRECT.startsWith("frenz://")).toBe(true);
  });

  it("reads the code from the query or the fragment, and errors from either", () => {
    expect(parseOAuthRedirect("frenz://auth/callback?code=abc")).toEqual({ code: "abc" });
    expect(parseOAuthRedirect("frenz://auth/callback#code=xyz")).toEqual({ code: "xyz" });
    expect(parseOAuthRedirect("frenz://auth/callback?error=access_denied&error_description=Cancelled")).toEqual({ error: "Cancelled" });
    expect(parseOAuthRedirect("not a url")).toBeNull();
  });
});
