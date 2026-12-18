/**
 * The app's API client: the website's own SDK (lib/sdk), not a second one.
 * Every request carries the Supabase access token as `Authorization: Bearer`,
 * which is how /api/v1/app/* authenticates native clients (lib/api/authenticate.ts).
 */
import { FrenzsaveClient, type TokenProvider } from "@frenzsave/sdk";
import { Platform } from "react-native";

import { getDeviceId } from "./device-id";
import { env } from "./env";
import { getAccessToken } from "./supabase";

export function createApi(opts: { baseUrl: string; getToken: TokenProvider; fetch?: typeof fetch; getDeviceId?: () => Promise<string | null> }): FrenzsaveClient {
  return new FrenzsaveClient({
    baseUrl: opts.baseUrl,
    client: Platform.OS === "android" ? "android" : Platform.OS === "ios" ? "ios" : "web",
    getToken: opts.getToken,
    fetch: opts.fetch,
    getDeviceId: opts.getDeviceId,
  });
}

let api: FrenzsaveClient | null = null;

export function getApi(): FrenzsaveClient {
  if (!api) api = createApi({ baseUrl: env.apiBaseUrl, getToken: getAccessToken, getDeviceId });
  return api;
}
