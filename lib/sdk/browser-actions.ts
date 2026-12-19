"use client";

import { getClient } from "@/lib/supabase/client-lazy";

import { FrenzsaveTransport, type FrenzsaveClientOptions } from "./transport";

/**
 * The web's options for the SDK: base URL is the current origin, and the Supabase access token rides as a Bearer
 * (Supabase itself, ~61 kB gz, arrives on the first call). Shared by both browser doors.
 */
export function browserOptions(): FrenzsaveClientOptions {
  return {
    baseUrl: typeof window !== "undefined" ? window.location.origin : "",
    client: "web",
    getToken: async () => {
      const { data } = await (await getClient()).auth.getSession();
      return data.session?.access_token ?? null;
    },
  };
}

let instance: FrenzsaveTransport | null = null;

/**
 * The SDK's transport alone, for pages that only call `action()` (the home feed and its rails). Same auth, retries
 * and errors as getApi() (./browser.ts), without the full client's endpoints in the first load (budget.test.ts).
 */
export function getActions(): FrenzsaveTransport {
  return (instance ??= new FrenzsaveTransport(browserOptions()));
}
